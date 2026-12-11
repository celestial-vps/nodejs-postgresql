import { Router } from 'express';
import Joi from 'joi';
import { randomUUID, createHash } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery } from '../middleware/validate.js';
import { asyncHandler } from '../utils/async-handler.js';
import { AppError } from '../utils/errors.js';

const router = Router();
router.use(authenticate);
const ok = (res, data, status = 200) => res.status(status).json({ message: 'Success', data });

router.get('/access-reviews', authorize('admin'), asyncHandler(async (_req, res) => {
  const rows = await sequelize.query(`SELECT c.id,c.name,c.status,c.due_at AS "dueAt",c.created_at AS "createdAt",
    count(i.id)::int AS "itemCount",count(i.id) FILTER (WHERE i.decision IS NOT NULL)::int AS "reviewedCount"
    FROM access_review_campaigns c LEFT JOIN access_review_items i ON i.campaign_id=c.id
    GROUP BY c.id ORDER BY c.created_at DESC LIMIT 100`, { type: QueryTypes.SELECT });
  ok(res, rows);
}));
router.post('/access-reviews', authorize('admin'), validate(Joi.object({ name: Joi.string().trim().min(3).max(160).required(), dueAt: Joi.date().iso().allow(null).default(null) })), asyncHandler(async (req, res) => {
  const id = randomUUID();
  await sequelize.transaction(async (transaction) => {
    await sequelize.query('INSERT INTO access_review_campaigns(id,name,due_at,created_by) VALUES(:id,:name,:dueAt,:actor)', { replacements: { id, name: req.body.name, dueAt: req.body.dueAt, actor: req.user.id }, transaction });
    await sequelize.query(`INSERT INTO access_review_items(id,campaign_id,user_id,role_code,branch_ids)
      SELECT gen_random_uuid(),:campaign,u.id,r.code,'[]'::jsonb FROM users u JOIN user_roles r ON r.id=u.role_id WHERE u.active=true`, { replacements: { campaign: id }, transaction });
  });
  ok(res, { id }, 201);
}));
router.get('/access-reviews/:id/items', authorize('admin'), asyncHandler(async (req, res) => {
  const rows = await sequelize.query(`SELECT i.id,i.user_id AS "userId",u.name,u.email,i.role_code AS "roleCode",i.branch_ids AS "branchIds",i.decision,i.decision_note AS "decisionNote",i.reviewed_at AS "reviewedAt"
    FROM access_review_items i JOIN users u ON u.id=i.user_id WHERE i.campaign_id=:id ORDER BY u.email`, { replacements: { id: req.params.id }, type: QueryTypes.SELECT }); ok(res, rows);
}));
router.post('/access-reviews/items/:itemId/decision', authorize('admin'), validate(Joi.object({ decision: Joi.string().valid('retain','revoke','change').required(), note: Joi.string().trim().max(500).allow('').default('') })), asyncHandler(async (req, res) => {
  const [rows] = await sequelize.query(`UPDATE access_review_items SET decision=:decision,decision_note=:note,reviewed_by=:actor,reviewed_at=now() WHERE id=:id AND EXISTS(SELECT 1 FROM access_review_campaigns c WHERE c.id=campaign_id AND c.status='open') RETURNING id`, { replacements: { ...req.body, actor: req.user.id, id: req.params.itemId } });
  if (!rows.length) throw new AppError(404, 'ACCESS_REVIEW_ITEM_NOT_FOUND', 'Item tinjauan akses tidak ditemukan atau sudah ditutup'); ok(res, rows[0]);
}));
router.post('/access-reviews/:id/complete', authorize('admin'), asyncHandler(async (req, res) => {
  const [rows] = await sequelize.query(`UPDATE access_review_campaigns SET status='completed',completed_at=now() WHERE id=:id AND status='open' AND NOT EXISTS(SELECT 1 FROM access_review_items WHERE campaign_id=:id AND decision IS NULL) RETURNING id`, { replacements: { id: req.params.id } });
  if (!rows.length) throw new AppError(409, 'ACCESS_REVIEW_INCOMPLETE', 'Selesaikan semua keputusan sebelum menutup tinjauan'); ok(res, rows[0]);
}));

router.get('/sensitive-exports', authorize('admin'), asyncHandler(async (_req, res) => {
  const rows = await sequelize.query(`SELECT id,requester_id AS "requesterId",export_type AS "exportType",filters,reason,status,approver_id AS "approverId",decision_note AS "decisionNote",approved_at AS "approvedAt",expires_at AS "expiresAt",created_at AS "createdAt" FROM sensitive_export_requests ORDER BY created_at DESC LIMIT 200`, { type: QueryTypes.SELECT }); ok(res, rows);
}));
router.post('/sensitive-exports', validate(Joi.object({ exportType: Joi.string().trim().pattern(/^[a-z0-9_.-]{2,80}$/i).required(), filters: Joi.object().unknown(true).default({}), reason: Joi.string().trim().min(8).max(500).required() })), asyncHandler(async (req, res) => {
  const id = randomUUID(); await sequelize.query(`INSERT INTO sensitive_export_requests(id,requester_id,export_type,filters,reason) VALUES(:id,:actor,:type,CAST(:filters AS jsonb),:reason)`, { replacements: { id, actor: req.user.id, type: req.body.exportType, filters: JSON.stringify(req.body.filters), reason: req.body.reason } }); ok(res, { id, status: 'pending' }, 201);
}));
router.post('/sensitive-exports/:id/decision', authorize('admin'), validate(Joi.object({ decision: Joi.string().valid('approved','rejected').required(), note: Joi.string().trim().max(500).allow('').default('') })), asyncHandler(async (req, res) => {
  const [rows] = await sequelize.query(`UPDATE sensitive_export_requests SET status=:decision,approver_id=:actor,decision_note=:note,approved_at=CASE WHEN :decision='approved' THEN now() ELSE NULL END WHERE id=:id AND status='pending' AND requester_id<>:actor RETURNING id,status,expires_at AS "expiresAt"`, { replacements: { ...req.body, actor: req.user.id, id: req.params.id } });
  if (!rows.length) throw new AppError(409, 'EXPORT_APPROVAL_DENIED', 'Permintaan tidak ada, sudah diputuskan, atau pemohon tidak boleh menyetujui permintaannya sendiri'); ok(res, rows[0]);
}));
router.post('/sensitive-exports/:id/consume', authorize('admin'), asyncHandler(async (req, res) => {
  const [rows] = await sequelize.query(`UPDATE sensitive_export_requests SET status='completed',completed_at=now() WHERE id=:id AND status='approved' AND expires_at>now() AND approver_id<>:actor RETURNING export_type AS "exportType",filters,requester_id AS "requesterId"`, { replacements: { id: req.params.id, actor: req.user.id } });
  if (!rows.length) throw new AppError(403, 'EXPORT_NOT_APPROVED', 'Persetujuan belum ada, kedaluwarsa, atau pelaksana harus berbeda dari penyetuju'); ok(res, rows[0]);
}));

router.get('/kpis', authorize('admin'), asyncHandler(async (_req,res)=>ok(res,await sequelize.query('SELECT id,code,label,metric,active,display_order AS "displayOrder" FROM report_kpi_definitions ORDER BY display_order,label',{type:QueryTypes.SELECT}))));
router.post('/kpis', authorize('admin'), validate(Joi.object({ code:Joi.string().trim().lowercase().pattern(/^[a-z0-9_-]{2,60}$/).required(),label:Joi.string().trim().min(2).max(120).required(),metric:Joi.string().valid('sales_net','sales_count','average_order_value','units_sold','gross_margin','return_rate').required(),displayOrder:Joi.number().integer().min(0).default(0) })), asyncHandler(async(req,res)=>{const id=randomUUID();const [rows]=await sequelize.query(`INSERT INTO report_kpi_definitions(id,code,label,metric,display_order,created_by) VALUES(:id,:code,:label,:metric,:displayOrder,:actor) RETURNING id,code,label,metric,active`,{replacements:{...req.body,id,actor:req.user.id}});ok(res,rows[0],201);}));
router.get('/kpis/summary', authorize('admin'), validateQuery(Joi.object({ from:Joi.date().iso().required(),to:Joi.date().iso().min(Joi.ref('from')).required() })), asyncHandler(async(req,res)=>{
 const rows=await sequelize.query(`WITH sale_data AS (SELECT s.id,s.total,COALESCE(i.units,0) AS units,COALESCE(i.margin,0) AS margin,EXISTS(SELECT 1 FROM sale_returns r WHERE r.sale_id=s.id) AS returned
   FROM sales s LEFT JOIN LATERAL (SELECT sum(si.quantity) AS units,sum(si.line_total-si.quantity*COALESCE(p.cost_price,0)) AS margin FROM sale_items si LEFT JOIN products p ON p.id=si.product_id WHERE si.sale_id=s.id) i ON true
   WHERE s.status='done' AND s.created_at>=:from AND s.created_at<CAST(:to AS date)+interval '1 day')
   SELECT d.code,d.label,d.metric,CASE d.metric WHEN 'sales_net' THEN COALESCE(SUM(s.total),0) WHEN 'sales_count' THEN COUNT(s.id)
   WHEN 'average_order_value' THEN COALESCE(AVG(s.total),0) WHEN 'units_sold' THEN COALESCE(SUM(s.units),0) WHEN 'gross_margin' THEN COALESCE(SUM(s.margin),0)
   WHEN 'return_rate' THEN COALESCE(100.0*COUNT(*) FILTER(WHERE s.returned)/NULLIF(COUNT(s.id),0),0) ELSE 0 END AS value
   FROM report_kpi_definitions d LEFT JOIN sale_data s ON true WHERE d.active=true GROUP BY d.id ORDER BY d.display_order,d.label`,{replacements:req.validatedQuery,type:QueryTypes.SELECT});ok(res,rows);
}));
router.get('/sales-anomalies', authorize('admin'), asyncHandler(async(_req,res)=>ok(res,await sequelize.query(`WITH daily AS (SELECT date_trunc('day',created_at)::date AS day,sum(total)::numeric AS sales,count(*)::int AS count FROM sales WHERE status='done' AND created_at>=now()-interval '35 days' GROUP BY 1), baseline AS (SELECT avg(sales) AS mean,stddev_pop(sales) AS deviation FROM daily WHERE day<current_date-interval '1 day') SELECT d.day,d.sales,d.count,b.mean AS "baselineMean",CASE WHEN b.deviation>0 THEN (d.sales-b.mean)/b.deviation ELSE 0 END AS "zScore" FROM daily d CROSS JOIN baseline b WHERE d.day>=current_date-interval '7 days' AND b.mean>0 AND abs(CASE WHEN b.deviation>0 THEN (d.sales-b.mean)/b.deviation ELSE 0 END)>=2 ORDER BY d.day DESC`,{type:QueryTypes.SELECT}))));

router.post('/storefront/events', validate(Joi.object({ sessionId:Joi.string().trim().min(8).max(200).required(),eventId:Joi.string().trim().min(8).max(120).required(),eventName:Joi.string().valid('visit','product_view','add_to_cart','checkout_started','purchase').required(),productId:Joi.string().guid().allow(null).default(null),saleId:Joi.string().guid().allow(null).default(null),branchId:Joi.string().guid().allow(null).default(null) })), asyncHandler(async(req,res)=>{const sessionHash=createHash('sha256').update(req.body.sessionId).digest('hex');await sequelize.query(`INSERT INTO storefront_analytics_events(id,session_hash,event_id,event_name,product_id,sale_id,branch_id) VALUES(:id,:session,:event,:name,:product,:sale,:branch) ON CONFLICT(session_hash,event_id) DO NOTHING`,{replacements:{id:randomUUID(),session:sessionHash,event:req.body.eventId,name:req.body.eventName,product:req.body.productId,sale:req.body.saleId,branch:req.body.branchId}});ok(res,{accepted:true});}));
router.get('/storefront/funnel', authorize('admin'), validateQuery(Joi.object({ from:Joi.date().iso().required(),to:Joi.date().iso().min(Joi.ref('from')).required() })), asyncHandler(async(req,res)=>ok(res,await sequelize.query(`SELECT event_name AS "eventName",count(DISTINCT session_hash)::int AS sessions FROM storefront_analytics_events WHERE occurred_at>=:from AND occurred_at<CAST(:to AS date)+interval '1 day' GROUP BY event_name ORDER BY CASE event_name WHEN 'visit' THEN 1 WHEN 'product_view' THEN 2 WHEN 'add_to_cart' THEN 3 WHEN 'checkout_started' THEN 4 ELSE 5 END`,{replacements:req.validatedQuery,type:QueryTypes.SELECT}))));
router.get('/storefront/affinity', authorize('admin'), asyncHandler(async(_req,res)=>ok(res,await sequelize.query(`SELECT a.product_id AS "productA",b.product_id AS "productB",count(DISTINCT a.sale_id)::int AS "sharedOrders" FROM sale_items a JOIN sale_items b ON a.sale_id=b.sale_id AND a.product_id<b.product_id WHERE a.created_at>=now()-interval '90 days' GROUP BY a.product_id,b.product_id ORDER BY "sharedOrders" DESC LIMIT 100`,{type:QueryTypes.SELECT}))));

router.get('/vendors/price-comparison', authorize('admin'), validateQuery(Joi.object({ itemType:Joi.string().valid('product','raw-material').required() })), asyncHandler(async(req,res)=>{
 const table=req.validatedQuery.itemType==='product'?'products':'raw_materials'; const itemCol=req.validatedQuery.itemType==='product'?'product_id':'raw_material_id';
 const rows=await sequelize.query(`SELECT l.${itemCol} AS "itemId",COALESCE(p.name,r.name) AS "itemName",v.id AS "vendorId",v.name AS "vendorName",l.unit_cost AS "unitCost",c.start_date AS "startDate",c.end_date AS "endDate",c.payment_term_days AS "paymentTermDays" FROM supplier_contract_lines l JOIN supplier_contracts c ON c.id=l.contract_id AND c.status='active' AND current_date BETWEEN c.start_date AND c.end_date JOIN vendors v ON v.id=c.vendor_id LEFT JOIN products p ON l.product_id=p.id LEFT JOIN raw_materials r ON l.raw_material_id=r.id WHERE l.${itemCol} IS NOT NULL ORDER BY l.${itemCol},l.unit_cost`,{type:QueryTypes.SELECT});
 ok(res,rows);
}));
export default router;
