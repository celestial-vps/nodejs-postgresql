import { Router } from 'express';
import {
  calculateCommission, checkTrainingPermission, createCoaching, createCommissionRule, createLogbookEntry,
  createProcedureTemplate, createReviewTask, decideReviewTask, listCheckoutAudits, listCommissionCredits,
  listCommissionRules, listLogbook, listPrivateCoaching, listProcedureTemplates, listReviewSchedules,
  listReviewTasks, listShiftChecklistTemplates, listTargets, listTrainingCompletions, listTrainingGates,
  recordTrainingCompletion, reviewCheckoutAudit, sampleCheckoutAudits, saveReviewSchedule, saveTargets,
  saveShiftChecklistTemplate, saveTrainingGate, updateProcedureTemplate,
  completeShiftChecklist, deactivateShiftChecklistTemplate, getShiftChecklistCompliance
} from '../controllers/pos-productivity-controller.js';
import { posProductivitySchemas } from '../dto/pos-productivity-schemas.js';
import { authenticate, attachBranchScope, authorize, authorizePermission } from '../middleware/auth.js';
import { posProductivityAudit } from '../middleware/pos-productivity-audit.js';
import { requirePosTraining } from '../middleware/pos-training-gate.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';

const router = Router();
router.use(authenticate, attachBranchScope, posProductivityAudit);

router.get('/targets', validateQuery(posProductivitySchemas.targetList), listTargets);
router.put('/targets', authorizePermission('pos.productivity.manage'), validate(posProductivitySchemas.targets), saveTargets);

router.get('/commissions/rules', validateQuery(posProductivitySchemas.branchList), listCommissionRules);
router.post('/commissions/rules', authorizePermission('pos.productivity.manage'), validate(posProductivitySchemas.commissionRule), createCommissionRule);
router.get('/commissions/credits', validateQuery(posProductivitySchemas.dateList), listCommissionCredits);
router.post('/commissions/calculate', authorizePermission('pos.commissions.calculate'),
  requirePosTraining('pos.commissions.calculate'), validate(posProductivitySchemas.commissionCalculate), calculateCommission);

router.get('/logbook', validateQuery(posProductivitySchemas.branchList), listLogbook);
router.post('/logbook', authorize('admin', 'cashier', 'kasir', 'salesman'),
  requirePosTraining('pos.logbook.write'), validate(posProductivitySchemas.logbookCreate), createLogbookEntry);

router.get('/review-tasks', authorizePermission('pos.productivity.review'),
  validateQuery(posProductivitySchemas.reviewTaskList), listReviewTasks);
router.post('/review-tasks', authorizePermission('pos.productivity.review'),
  requirePosTraining('pos.review_tasks.create'), validate(posProductivitySchemas.reviewTaskCreate), createReviewTask);
router.patch('/review-tasks/:id/decision', authorizePermission('pos.productivity.review'), validateUuidParam,
  validate(posProductivitySchemas.decision), decideReviewTask);

router.get('/coaching', authorize('admin', 'cashier', 'kasir', 'salesman', 'supervisor', 'manager'),
  validateQuery(posProductivitySchemas.coachingList), listPrivateCoaching);
router.post('/coaching', authorizePermission('pos.productivity.coach'),
  validate(posProductivitySchemas.coachingCreate), createCoaching);

router.get('/procedure-templates', validateQuery(posProductivitySchemas.branchList), listProcedureTemplates);
router.post('/procedure-templates', authorizePermission('pos.productivity.manage'),
  validate(posProductivitySchemas.procedureTemplate), createProcedureTemplate);
router.put('/procedure-templates/:id', authorizePermission('pos.productivity.manage'), validateUuidParam,
  validate(posProductivitySchemas.procedureTemplate), updateProcedureTemplate);

router.get('/checkout-audits', authorizePermission('pos.productivity.audit'),
  validateQuery(posProductivitySchemas.auditList), listCheckoutAudits);
router.post('/checkout-audits/sample', authorizePermission('pos.productivity.audit'),
  requirePosTraining('pos.checkout_audits.sample'), validate(posProductivitySchemas.checkoutAuditSample), sampleCheckoutAudits);
router.patch('/checkout-audits/:id/review', authorizePermission('pos.productivity.audit'),
  requirePosTraining('pos.checkout_audits.review'), validateUuidParam,
  validate(posProductivitySchemas.checkoutAuditReview), reviewCheckoutAudit);

router.get('/review-schedules', authorizePermission('pos.productivity.review'),
  validateQuery(posProductivitySchemas.dateList), listReviewSchedules);
router.post('/review-schedules', authorizePermission('pos.productivity.review'),
  validate(posProductivitySchemas.reviewSchedule), saveReviewSchedule);

router.get('/shift-checklists/templates', validateQuery(posProductivitySchemas.shiftChecklistTemplateList),
  listShiftChecklistTemplates);
router.post('/shift-checklists/templates', authorizePermission('pos.productivity.manage'),
  validate(posProductivitySchemas.shiftChecklistTemplate), saveShiftChecklistTemplate);
router.put('/shift-checklists/templates/:id', authorizePermission('pos.productivity.manage'), validateUuidParam,
  validate(posProductivitySchemas.shiftChecklistTemplate), saveShiftChecklistTemplate);
router.patch('/shift-checklists/templates/:id/deactivate', authorizePermission('pos.productivity.manage'),
  validateUuidParam, deactivateShiftChecklistTemplate);
router.post('/cashier-shifts/:id/checklists', authorizePermission('pos.shift_checklist.complete'),
  requirePosTraining('pos.shift_checklist.complete'), validateUuidParam,
  validate(posProductivitySchemas.shiftChecklistCompletion), completeShiftChecklist);
router.get('/shift-checklists/compliance', authorizePermission('pos.productivity.manage'),
  validateQuery(posProductivitySchemas.shiftChecklistComplianceList), getShiftChecklistCompliance);

router.get('/training/gates', authorizePermission('pos.productivity.manage'), listTrainingGates);
router.put('/training/gates', authorizePermission('pos.productivity.manage'),
  validate(posProductivitySchemas.trainingGate), saveTrainingGate);
router.get('/training/completions', authorizePermission('pos.productivity.manage'),
  validateQuery(posProductivitySchemas.trainingList), listTrainingCompletions);
router.post('/training/completions', authorizePermission('pos.productivity.manage'),
  validate(posProductivitySchemas.trainingCompletion), recordTrainingCompletion);
router.get('/training/permissions/:permissionKey/check', validate(posProductivitySchemas.permissionKey, 'params'), checkTrainingPermission);

export default router;
