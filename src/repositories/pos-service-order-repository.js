import { QueryTypes, fn, Transaction, col, literal } from 'sequelize';
import { sequelize } from '../config/database.js';
import { PosServiceInstructionTemplateStep, PosServiceTicketStep, PosLayawayLine, PosLayawaySchedule, PosLayawayPayment, StoreBranch, InventoryBalance, PosServiceInstructionTemplate, PosServiceTicket, PosRental, PosLayaway, PosSpecialOrder, InventoryLocation, InventoryWarehouse } from '../config/models.js';
import { insertReturning, fromJsonText, updateReturning } from './model-rows.js';
/**
 * SQL of pos-service-order-service.js, moved here unchanged. Each method runs one statement through the same helper
 * the service used before; methods are named after the service method that uses them.
 */
export class PosServiceOrderRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  select(sql, replacements = {}, transaction) {
    return this.db.query(sql, { replacements, transaction, type: QueryTypes.SELECT });
  }
  selectBound(sql, bind = {}, transaction) {
    return this.db.query(sql, { bind, transaction, type: QueryTypes.SELECT });
  }
  reserveStock(params = {}, transaction = undefined) {
    return InventoryBalance.update(
      { reserved: this.shifted('reserved', '+', params.quantity), updatedAt: fn('now') },
      { where: { id: params.balanceId }, transaction }
    ).then(([count]) => [[], { rowCount: count }]);
  }
  releaseStock(params = {}, transaction = undefined) {
    return InventoryBalance.update({
      reserved: this.shifted('reserved', '-', params.quantity),
      onHand: this.shifted('on_hand', '-', params.consume ? params.quantity : 0),
      updatedAt: fn('now')
    }, { where: { id: params.balanceId }, transaction }).then(([count]) => [[], { rowCount: count }]);
  }
  createInstructionTemplate(params = {}, transaction = undefined) {
    return PosServiceInstructionTemplateStep.create({ id: params.id, templateId: params.templateId, position: params.position, componentName: params.componentName, workDescription: params.workDescription, dueOffsetHours: params.dueOffsetHours }, { transaction }).then(() => [[], { rowCount: 1 }]);
  }
  updateInstructionTemplateDeletePosServiceInstructionTemplateSteps(params = {}, transaction = undefined) {
    return PosServiceInstructionTemplateStep.destroy({ where: { templateId: params.templateId }, transaction });
  }
  updateInstructionTemplateInsertPosServiceInstructionTemplateSteps(params = {}, transaction = undefined) {
    return PosServiceInstructionTemplateStep.create({ id: params.id, templateId: params.templateId, position: params.position, componentName: params.componentName, workDescription: params.workDescription, dueOffsetHours: params.dueOffsetHours }, { transaction });
  }
  statementInsertPosServiceTicketSteps(params = {}, transaction = undefined) {
    return PosServiceTicketStep.create({ id: params.id, ticketId: params.ticketId, componentName: params.componentName, workDescription: params.workDescription, scheduledDueAt: params.scheduledDueAt }, { transaction });
  }
  statementInsertPosLayawayLines(params = {}, transaction = undefined) {
    return PosLayawayLine.create({ id: params.id, layawayId: params.layawayId, productId: params.productId, quantity: params.quantity, unitPrice: params.unitPrice, lineTotal: params.lineTotal }, { transaction });
  }
  statementInsertPosLayawaySchedules(params = {}, transaction = undefined) {
    return PosLayawaySchedule.create({ id: params.id, layawayId: params.layawayId, dueOn: params.dueOn, amount: params.amount }, { transaction });
  }
  statementInsertPosLayawayPayments(params = {}, transaction = undefined) {
    return PosLayawayPayment.create({ id: params.id, layawayId: params.layawayId, amount: params.amount, paymentMethod: params.paymentMethod, reference: params.reference, receivedBy: params.actorId }, { transaction });
  }
  statementUpdatePosLayawaySchedules(params = {}, transaction = undefined) {
    return PosLayawaySchedule.update({ paidAmount: params.paidAmount, status: params.status }, { where: { id: params.scheduleId }, transaction });
  }
  resolveTicketBranchId(...args) {
    const [params = {}, transaction = undefined] = args;
    return StoreBranch.findAll({ attributes: ['id'], where: { id: params.branchId, active: true }, raw: true, transaction });
  }
  assertLocationBranchAccess(...args) {
    const [params = {}, transaction = undefined] = args;
    return this.activeLocation(params, transaction);
  }
  reserveStock2(...args) {
    const [params = {}, transaction = undefined] = args;
    return InventoryBalance.findAll({ attributes: ['id', ['on_hand', 'on_hand'], 'reserved'], where: { itemType: 'product', productId: params.productId, locationId: params.locationId }, lock: true, raw: true, transaction });
  }
  releaseStock2(...args) {
    const [params = {}, transaction = undefined] = args;
    return InventoryBalance.findAll({ attributes: ['id', ['on_hand', 'on_hand'], 'reserved'], where: { itemType: 'product', productId: params.productId, locationId: params.locationId }, lock: true, raw: true, transaction });
  }
  /** Templates with their steps (ordered by position; [] when none), active first, then by name and code. */
  async listInstructionTemplates(...args) {
    const [, transaction = undefined] = args;
    const templates = await PosServiceInstructionTemplate.findAll({
      attributes: ['id', 'code', 'name', 'description', 'active', 'createdAt', 'updatedAt'],
      order: [['active', 'DESC'], ['name', 'ASC'], ['code', 'ASC']],
      raw: true,
      transaction
    });
    const steps = templates.length ? await PosServiceInstructionTemplateStep.findAll({
      attributes: ['id', 'templateId', 'position', 'componentName', 'workDescription', 'dueOffsetHours'],
      where: { templateId: templates.map((template) => template.id) },
      order: [['position', 'ASC']],
      raw: true,
      transaction
    }) : [];
    const byTemplate = new Map();
    for (const { templateId, ...step } of steps) {
      if (!byTemplate.has(templateId)) byTemplate.set(templateId, []);
      byTemplate.get(templateId).push(step);
    }
    return templates.map((template) => ({ ...template, steps: byTemplate.get(template.id) ?? [] }));
  }
  createInstructionTemplate2(...args) {
    const [params = {}, transaction = undefined] = args;
    return insertReturning(PosServiceInstructionTemplate, { id: params.id, code: params.code, name: params.name, description: params.description, createdBy: params.actorId, updatedBy: params.actorId }, { transaction }, ['id', 'code', 'name', 'description', 'active', 'createdAt']);
  }
  updateInstructionTemplatePosServiceInstructionTemplates(...args) {
    const [params = {}, transaction = undefined] = args;
    return PosServiceInstructionTemplate.findAll({ attributes: ['id'], where: { id: params.templateId }, lock: true, raw: true, transaction });
  }
  /** Partial update: null code/name/active keep the stored value; description changes only when hasDescription. */
  updateInstructionTemplateUpdatePosServiceInstructionTemplates(...args) {
    const [params = {}, transaction = undefined] = args;
    return updateReturning(PosServiceInstructionTemplate, {
      ...(params.code != null ? { code: params.code } : {}),
      ...(params.name != null ? { name: params.name } : {}),
      ...(params.hasDescription ? { description: params.description } : {}),
      ...(params.active != null ? { active: params.active } : {}),
      updatedBy: params.actorId
    }, { where: { id: params.templateId }, transaction }, ['id', 'code', 'name', 'description', 'active', 'updatedAt']);
  }
  statementPosServiceInstructionTemplates(...args) {
    const [params = {}, transaction = undefined] = args;
    return PosServiceInstructionTemplate.findAll({
      attributes: ['id'], where: { id: params.templateId, active: true }, lock: Transaction.LOCK.SHARE, raw: true, transaction
    });
  }
  statementPosServiceInstructionTemplateSteps(...args) {
    const [params = {}, transaction = undefined] = args;
    return PosServiceInstructionTemplateStep.findAll({ attributes: ['componentName', 'workDescription', 'dueOffsetHours'], where: { templateId: params.templateId }, order: [['position', 'ASC']], raw: true, transaction });
  }
  statementInsertPosServiceTickets(...args) {
    const [params = {}, transaction = undefined] = args;
    return insertReturning(PosServiceTicket, { id: params.id, branchId: params.branchId, ticketNumber: params.ticketNumber, customerId: params.customerId, productId: params.productId, instructionTemplateId: params.instructionTemplateId, serialNumber: params.serialNumber, title: params.title, description: params.description, scheduledDueAt: params.scheduledDueAt, estimatedCost: params.estimatedCost, actualCost: params.actualCost, customerConfiguration: fromJsonText(params.customerConfiguration), configurationApprovalRequired: params.configurationApprovalRequired, configurationApprovalStatus: params.approvalStatus, createdBy: params.actorId }, { transaction }, ['id', 'ticketNumber', 'customerId', 'branchId', 'productId', 'instructionTemplateId', 'title', 'status', 'scheduledDueAt', 'estimatedCost', 'actualCost', 'configurationApprovalStatus']);
  }
  updateTicket(...args) {
    const [params = {}, transaction = undefined] = args;
    return updateReturning(PosServiceTicket, {
      ...(params.status != null ? { status: params.status } : {}),
      ...(params.hasDueDate ? { scheduledDueAt: params.scheduledDueAt } : {}),
      ...(params.hasDelayReason ? { delayReason: params.delayReason } : {}),
      ...(params.hasEstimatedCost ? { estimatedCost: params.estimatedCost } : {}),
      ...(params.hasActualCost ? { actualCost: params.actualCost } : {})
    }, { where: { id: params.ticketId }, transaction },
    ['id', 'ticketNumber', 'status', 'scheduledDueAt', 'delayReason', 'estimatedCost', 'actualCost', 'updatedAt']);
  }
  decideTicketConfigurationUpdatePosServiceTickets(...args) {
    const [params = {}, transaction = undefined] = args;
    return updateReturning(PosServiceTicket, { configurationApprovalStatus: params.decision, configurationApprovedBy: params.actorId, configurationApprovedAt: fn('now'), configurationDecisionNote: params.note }, { where: { id: params.ticketId, configurationApprovalRequired: true, configurationApprovalStatus: 'pending' }, transaction }, ['id', 'ticketNumber', 'configurationApprovalStatus', 'configurationApprovedAt', 'configurationDecisionNote']);
  }
  decideTicketConfigurationPosServiceTickets(...args) {
    const [params = {}, transaction = undefined] = args;
    return PosServiceTicket.findAll({ attributes: ['id'], where: { id: params.ticketId }, raw: true, transaction });
  }
  listTicketSteps(...args) {
    const [params = {}, transaction = undefined] = args;
    return PosServiceTicketStep.findAll({ attributes: ['id', 'ticketId', 'componentName', 'workDescription', 'status', 'scheduledDueAt', 'delayReason', 'assignedTo', 'notes', 'completedAt'], where: { ticketId: params.ticketId }, order: [['createdAt', 'ASC'], ['id', 'ASC']], raw: true, transaction });
  }
  /** Adds a step to an existing ticket; `[]` when the ticket does not exist. */
  async addTicketStep(...args) {
    const [params = {}, transaction = undefined] = args;
    const ticket = await PosServiceTicket.findOne({ attributes: ['id'], where: { id: params.ticketId }, raw: true, transaction });
    if (!ticket) return [];
    return insertReturning(PosServiceTicketStep, {
      id: params.id, ticketId: ticket.id, componentName: params.componentName,
      workDescription: params.workDescription, scheduledDueAt: params.scheduledDueAt
    }, { transaction }, ['id', 'ticketId', 'componentName', 'workDescription', 'status', 'scheduledDueAt']);
  }
  /** Partial step update; completing sets completedAt now, any other new status clears it. */
  updateTicketStep(...args) {
    const [params = {}, transaction = undefined] = args;
    let completedAt = {};
    if (params.status === 'completed') completedAt = { completedAt: fn('now') };
    else if (params.status != null) completedAt = { completedAt: null };
    return updateReturning(PosServiceTicketStep, {
      ...(params.status != null ? { status: params.status } : {}),
      ...(params.hasDueDate ? { scheduledDueAt: params.scheduledDueAt } : {}),
      ...(params.hasDelayReason ? { delayReason: params.delayReason } : {}),
      ...(params.hasAssignee ? { assignedTo: params.assignedTo } : {}),
      ...(params.hasNotes ? { notes: params.notes } : {}),
      ...completedAt
    }, { where: { id: params.stepId }, transaction },
    ['id', 'ticketId', 'componentName', 'workDescription', 'status', 'scheduledDueAt', 'delayReason', 'assignedTo', 'notes', 'completedAt']);
  }
  createRentalInventoryLocations(...args) {
    const [params = {}, transaction = undefined] = args;
    return this.activeLocation(params, transaction);
  }
  createRentalInsertPosRentals(...args) {
    const [params = {}, transaction = undefined] = args;
    return insertReturning(PosRental, { id: params.id, customerId: params.customerId, productId: params.productId, locationId: params.locationId, quantity: params.quantity, depositAmount: params.depositAmount, dueAt: params.dueAt, conditionBefore: fromJsonText(params.conditionBefore), checkedOutBy: params.actorId }, { transaction }, ['id', 'customerId', 'productId', 'locationId', 'quantity', 'depositAmount', 'dueAt', 'conditionBefore', 'status', 'checkedOutAt']);
  }
  returnRentalPosRentals(...args) {
    const [params = {}, transaction = undefined] = args;
    return PosRental.findAll({ attributes: ['id', 'productId', 'locationId', 'quantity', 'status'], where: { id: params.rentalId }, lock: true, raw: true, transaction });
  }
  returnRentalUpdatePosRentals(...args) {
    const [params = {}, transaction = undefined] = args;
    return updateReturning(PosRental, { status: params.returnStatus, conditionAfter: fromJsonText(params.conditionAfter), returnNote: params.returnNote, returnedBy: params.actorId, returnedAt: fn('now') }, { where: { id: params.rentalId }, transaction }, ['id', 'status', 'conditionAfter', 'returnNote', 'returnedAt']);
  }
  createLayaway(...args) {
    const [params = {}, transaction = undefined] = args;
    return this.activeLocation(params, transaction);
  }
  statementInsertPosLayaways(...args) {
    const [params = {}, transaction = undefined] = args;
    return insertReturning(PosLayaway, { id: params.id, customerId: params.customerId, locationId: params.locationId, totalAmount: params.totalAmount, createdBy: params.actorId }, { transaction }, ['id', 'customerId', 'locationId', 'totalAmount', 'paidAmount', 'status', 'createdAt']);
  }
  amount(...args) {
    const [params = {}, transaction = undefined] = args;
    return PosLayawaySchedule.findAll({ attributes: ['id', 'amount', 'paidAmount'], where: { layawayId: params.layawayId }, order: [['dueOn', 'ASC'], ['id', 'ASC']], lock: true, raw: true, transaction });
  }
  paidAmount(...args) {
    const [params = {}, transaction = undefined] = args;
    return updateReturning(PosLayaway, { paidAmount: params.paidAmount, status: params.status }, { where: { id: params.layawayId }, transaction }, ['id', 'totalAmount', 'paidAmount', 'status']);
  }
  updateLayawayStatus(...args) {
    const [params = {}, transaction = undefined] = args;
    return PosLayawayLine.findAll({ attributes: ['productId', 'quantity'], where: { layawayId: params.layawayId }, raw: true, transaction });
  }
  statementUpdatePosLayaways(...args) {
    const [params = {}, transaction = undefined] = args;
    return updateReturning(PosLayaway, { status: params.status }, { where: { id: params.layawayId }, transaction }, ['id', 'status', 'paidAmount', 'totalAmount']);
  }
  listSpecialOrders(...args) {
    return this.select(`SELECT o.id, o.customer_id AS "customerId", c.name AS "customerName",
                o.product_id AS "productId", p.name AS "productName", p.sku,
                o.vendor_id AS "vendorId", v.name AS "vendorName", o.quantity,
                o.quoted_price AS "quotedPrice", o.expected_at AS "expectedAt",
                o.status, o.notes, o.created_at AS "createdAt", o.updated_at AS "updatedAt"
         FROM pos_special_orders o JOIN products p ON p.id = o.product_id
         JOIN vendors v ON v.id = o.vendor_id LEFT JOIN customers c ON c.id = o.customer_id
         ORDER BY CASE WHEN o.status IN ('fulfilled','cancelled') THEN 1 ELSE 0 END,
           o.expected_at NULLS LAST, o.created_at DESC LIMIT 300`, ...args);
  }
  createSpecialOrder(...args) {
    const [params = {}, transaction = undefined] = args;
    return insertReturning(PosSpecialOrder, { id: params.id, customerId: params.customerId, productId: params.productId, vendorId: params.vendorId, quantity: params.quantity, quotedPrice: params.quotedPrice, expectedAt: params.expectedAt, notes: params.notes, createdBy: params.actorId, updatedBy: params.actorId }, { transaction }, ['id', 'customerId', 'productId', 'vendorId', 'quantity', 'quotedPrice', 'expectedAt', 'status', 'notes', 'createdAt']);
  }
  updateSpecialOrder(...args) {
    const [params = {}, transaction = undefined] = args;
    return updateReturning(PosSpecialOrder, {
      ...(params.status != null ? { status: params.status } : {}),
      ...(params.hasQuotedPrice ? { quotedPrice: params.quotedPrice } : {}),
      ...(params.hasExpectedAt ? { expectedAt: params.expectedAt } : {}),
      ...(params.hasNotes ? { notes: params.notes } : {}),
      updatedBy: params.actorId
    }, { where: { id: params.orderId }, transaction },
    ['id', 'productId', 'vendorId', 'status', 'quotedPrice', 'expectedAt', 'notes', 'updatedAt']);
  }
  nullPosServiceTickets(...args) {
    return this.selectBound(`SELECT id, branch_id AS "branchId", ticket_number AS "ticketNumber", customer_id AS "customerId",
                product_id AS "productId", instruction_template_id AS "instructionTemplateId",
                serial_number AS "serialNumber", title, description,
                status, scheduled_due_at AS "scheduledDueAt", delay_reason AS "delayReason",
                estimated_cost AS "estimatedCost", actual_cost AS "actualCost",
                customer_configuration AS "customerConfiguration",
                configuration_approval_required AS "configurationApprovalRequired",
                configuration_approval_status AS "configurationApprovalStatus",
                configuration_decision_note AS "configurationDecisionNote",
                configuration_approved_at AS "configurationApprovedAt",
                branch_id AS "branchId",
                created_at AS "createdAt", updated_at AS "updatedAt"
         FROM pos_service_tickets
         WHERE (CAST($branchIds AS uuid[]) IS NULL OR branch_id = ANY(CAST($branchIds AS uuid[]))) ORDER BY
           CASE WHEN status IN ('completed','cancelled') THEN 1 ELSE 0 END,
           scheduled_due_at NULLS LAST, created_at DESC LIMIT 300`, ...args);
  }
  nullPosServiceTickets2(...args) {
    return this.selectBound(`SELECT
           COUNT(*) FILTER (WHERE status NOT IN ('completed','cancelled'))::integer AS "openCount",
           COUNT(*) FILTER (
             WHERE status NOT IN ('completed','cancelled') AND scheduled_due_at < now()
           )::integer AS "overdueCount"
         FROM pos_service_tickets
         WHERE (CAST($branchIds AS uuid[]) IS NULL OR branch_id = ANY(CAST($branchIds AS uuid[])))`, ...args);
  }
  nullPosServiceTickets3(...args) {
    return this.selectBound(`SELECT COALESCE(p.category, 'Uncategorized') AS "productCategory",
                COUNT(*) FILTER (
                  WHERE t.status NOT IN ('completed','cancelled')
                )::integer AS "openTicketCount",
                COUNT(*) FILTER (
                  WHERE t.status NOT IN ('completed','cancelled')
                    AND t.scheduled_due_at < now()
                )::integer AS "overdueTicketCount",
                COALESCE(SUM(t.estimated_cost) FILTER (
                  WHERE t.status NOT IN ('completed','cancelled')
                ), 0) AS "openEstimatedCost",
                COALESCE(SUM(t.actual_cost) FILTER (
                  WHERE t.status NOT IN ('completed','cancelled')
                ), 0) AS "openActualCost",
                COALESCE(SUM(t.estimated_cost) FILTER (
                  WHERE t.status NOT IN ('completed','cancelled')
                    AND t.scheduled_due_at < now()
                ), 0) AS "overdueEstimatedCost",
                COALESCE(SUM(t.actual_cost) FILTER (
                  WHERE t.status NOT IN ('completed','cancelled')
                    AND t.scheduled_due_at < now()
                ), 0) AS "overdueActualCost"
         FROM pos_service_tickets t
         LEFT JOIN products p ON p.id = t.product_id
         WHERE t.status NOT IN ('completed','cancelled')
           AND (CAST($branchIds AS uuid[]) IS NULL OR t.branch_id = ANY(CAST($branchIds AS uuid[])))
         GROUP BY COALESCE(p.category, 'Uncategorized')
         ORDER BY "productCategory"`, ...args);
  }
  nullPosServiceTickets4(...args) {
    return this.selectBound(`SELECT id, branch_id AS "branchId", ticket_number AS "ticketNumber", customer_id AS "customerId",
                product_id AS "productId", instruction_template_id AS "instructionTemplateId",
                serial_number AS "serialNumber", title, description, status,
                scheduled_due_at AS "scheduledDueAt", delay_reason AS "delayReason",
                estimated_cost AS "estimatedCost", actual_cost AS "actualCost",
                customer_configuration AS "customerConfiguration",
                configuration_approval_required AS "configurationApprovalRequired",
                configuration_approval_status AS "configurationApprovalStatus",
                configuration_decision_note AS "configurationDecisionNote",
                configuration_approved_at AS "configurationApprovedAt",
                created_at AS "createdAt", updated_at AS "updatedAt"
         FROM pos_service_tickets
         WHERE (CAST($branchIds AS uuid[]) IS NULL OR branch_id = ANY(CAST($branchIds AS uuid[])))
           AND (($view = 'all')
           OR ($view = 'open' AND status NOT IN ('completed','cancelled'))
           OR ($view = 'overdue' AND status NOT IN ('completed','cancelled')
               AND scheduled_due_at < now()))
         ORDER BY CASE WHEN scheduled_due_at < now()
                       AND status NOT IN ('completed','cancelled') THEN 0 ELSE 1 END,
           scheduled_due_at NULLS LAST, created_at DESC LIMIT 300`, ...args);
  }
  nullPosRentals(...args) {
    return this.selectBound(`SELECT r.id, r.customer_id AS "customerId", c.name AS "customerName",
                r.product_id AS "productId", p.name AS "productName", p.sku,
                r.location_id AS "locationId", r.quantity, r.deposit_amount AS "depositAmount",
                r.due_at AS "dueAt", r.condition_before AS "conditionBefore",
                r.condition_after AS "conditionAfter", r.status, r.return_note AS "returnNote",
                r.checked_out_at AS "checkedOutAt", r.returned_at AS "returnedAt"
         FROM pos_rentals r JOIN customers c ON c.id = r.customer_id
         JOIN products p ON p.id = r.product_id
         JOIN inventory_locations l ON l.id = r.location_id
         JOIN inventory_warehouses w ON w.id = l.warehouse_id
         WHERE (CAST($branchIds AS uuid[]) IS NULL OR w.branch_id = ANY(CAST($branchIds AS uuid[])))
         ORDER BY CASE WHEN r.status IN ('returned','damaged','lost','cancelled') THEN 1 ELSE 0 END,
           r.due_at LIMIT 300`, ...args);
  }
  nullPosLayawaySchedules(...args) {
    return this.selectBound(`SELECT l.id, l.customer_id AS "customerId", c.name AS "customerName",
                l.location_id AS "locationId", l.total_amount AS "totalAmount",
                l.paid_amount AS "paidAmount", l.status, l.created_at AS "createdAt",
                COALESCE((SELECT jsonb_agg(jsonb_build_object(
                  'id', s.id, 'dueOn', s.due_on, 'amount', s.amount,
                  'paidAmount', s.paid_amount, 'status', s.status) ORDER BY s.due_on, s.id)
                  FROM pos_layaway_schedules s WHERE s.layaway_id = l.id), '[]'::jsonb) AS schedule,
                COALESCE((SELECT jsonb_agg(jsonb_build_object(
                  'productId', li.product_id, 'productName', p.name, 'quantity', li.quantity,
                  'unitPrice', li.unit_price, 'lineTotal', li.line_total) ORDER BY p.name)
                  FROM pos_layaway_lines li JOIN products p ON p.id = li.product_id
                  WHERE li.layaway_id = l.id), '[]'::jsonb) AS lines
         FROM pos_layaways l JOIN customers c ON c.id = l.customer_id
         JOIN inventory_locations loc ON loc.id = l.location_id
         JOIN inventory_warehouses w ON w.id = loc.warehouse_id
         WHERE (CAST($branchIds AS uuid[]) IS NULL OR w.branch_id = ANY(CAST($branchIds AS uuid[])))
         ORDER BY CASE WHEN l.status IN ('collected','cancelled') THEN 1 ELSE 0 END,
           l.created_at DESC LIMIT 300`, ...args);
  }
  assertTicketAccess(fragments, ...args) {
    return this.select(`SELECT id, branch_id AS "branchId" FROM pos_service_tickets WHERE id = :ticketId${fragments[0]}`, ...args);
  }
  assertTicketStepAccess(fragments, ...args) {
    return this.select(`SELECT id, ticket_id AS "ticketId" FROM pos_service_ticket_steps WHERE id = :stepId${fragments[0]}`, ...args);
  }
  /** `id` of an active row in the table chosen by the service (products, customers, vendors...). */
  assertActive(fragments, ...args) {
    const [params = {}, transaction = undefined] = args;
    const model = Object.values(sequelize.models).find((candidate) => candidate.getTableName() === fragments[0]);
    if (!model) throw new Error(`No model for table ${fragments[0]}`);
    return model.findAll({ attributes: ['id'], where: { id: params.id, active: true }, raw: true, transaction });
  }
  getLayaway(fragments, ...args) {
    return this.select(`SELECT id, customer_id AS "customerId", location_id AS "locationId",
              total_amount AS "totalAmount", paid_amount AS "paidAmount", status
       FROM pos_layaways WHERE id = :layawayId${fragments[0]}`, ...args);
  }
  /** `column + amount` / `column - amount` with the amount escaped as a literal. */
  shifted(column, operator, amount) {
    return literal(`"${column}" ${operator} ${sequelize.escape(String(amount))}`);
  }
  /** Active location of an active warehouse whose branch is active, with that branch id. */
  activeLocation(params = {}, transaction = undefined) {
    return InventoryLocation.findAll({
      attributes: ['id', [col('warehouse.branch_id'), 'branchId']],
      include: [{
        model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true, where: { active: true },
        include: [{ model: StoreBranch, as: 'branch', attributes: [], required: true, where: { active: true } }]
      }],
      where: { id: params.locationId, active: true },
      raw: true,
      transaction
    });
  }
}
