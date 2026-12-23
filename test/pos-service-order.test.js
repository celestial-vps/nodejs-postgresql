import test from 'node:test';
import assert from 'node:assert/strict';
import { createPosServiceOrderService } from '../src/services/pos-service-order-service.js';
import { posServiceOrderSchemas } from '../src/dto/pos-service-order-schemas.js';
import { Customer, InventoryBalance, InventoryLocation, PosRental, Product } from '../src/config/models.js';

const customerId = '00000000-0000-4000-8000-000000000001';
const productId = '00000000-0000-4000-8000-000000000002';
const locationId = '00000000-0000-4000-8000-000000000003';
const userId = '00000000-0000-4000-8000-000000000004';
const actor = { id: userId, role: 'kasir' };

test('service-order schemas require a delay reason with rescheduled due dates', () => {
  const ticketId = '00000000-0000-4000-8000-000000000005';
  assert.ok(posServiceOrderSchemas.ticketUpdate.validate({ scheduledDueAt: '2027-01-15T10:00:00Z' }).error);
  assert.equal(posServiceOrderSchemas.ticketUpdate.validate({
    scheduledDueAt: '2027-01-15T10:00:00Z', delayReason: 'Waiting for a component'
  }).error, undefined);
  assert.ok(posServiceOrderSchemas.stepUpdate.validate({ scheduledDueAt: '2027-01-15T10:00:00Z' }).error);
  assert.equal(posServiceOrderSchemas.ticketCreate.validate({
    ticketNumber: 'SRV-1', customerId, title: 'Repair', configurationApprovalRequired: true,
    customerConfiguration: { language: 'id' }
  }).error, undefined);
  assert.ok(posServiceOrderSchemas.rentalCreate.validate({
    customerId, productId, locationId, quantity: 1, depositAmount: 100,
    dueAt: '2027-01-15T10:00:00Z', conditionBefore: { state: 'good' }
  }).error === undefined);
  assert.ok(posServiceOrderSchemas.ticketCreate.validate({ ticketNumber: 'SRV-2', title: 'Repair', steps: [ticketId] }).error);
});

test('instruction template and ticket report schemas enforce supported filters and ordered steps', () => {
  const templateId = '00000000-0000-4000-8000-000000000006';
  assert.equal(posServiceOrderSchemas.instructionTemplateCreate.validate({
    code: 'BASIC-REPAIR',
    name: 'Basic repair',
    steps: [{ componentName: 'Screen', workDescription: 'Inspect the screen', dueOffsetHours: 4 }]
  }).error, undefined);
  assert.ok(posServiceOrderSchemas.instructionTemplateCreate.validate({
    code: 'EMPTY',
    name: 'Empty template',
    steps: []
  }).error);
  assert.ok(posServiceOrderSchemas.ticketCreate.validate({
    ticketNumber: 'SRV-3', title: 'Repair', instructionTemplateId: templateId,
    steps: [{ componentName: 'Screen', workDescription: 'Inspect' }]
  }).error);
  assert.equal(posServiceOrderSchemas.instructionTemplateUpdate.validate({ active: false }).error, undefined);
  assert.equal(posServiceOrderSchemas.ticketReportQuery.validate({ view: 'overdue' }).error, undefined);
  assert.ok(posServiceOrderSchemas.ticketReportQuery.validate({ view: 'waiting' }).error);
  assert.ok(posServiceOrderSchemas.ticketCreate.validate({
    ticketNumber: 'SRV-COST', title: 'Repair', estimatedCost: -0.01
  }).error);
  assert.ok(posServiceOrderSchemas.ticketUpdate.validate({ actualCost: -1 }).error);
  assert.equal(posServiceOrderSchemas.ticketUpdate.validate({ estimatedCost: 0, actualCost: 12.5 }).error, undefined);
});

test('service ticket creation requires a customer for customer configuration approval', async () => {
  const service = createPosServiceOrderService({ db: { async query() { throw new Error('Should not query'); } } });
  await assert.rejects(service.createTicket({
    ticketNumber: 'SRV-1',
    title: 'Repair',
    configurationApprovalRequired: true,
    customerConfiguration: { preference: 'quiet mode' }
  }, actor), { code: 'CUSTOMER_REQUIRED_FOR_APPROVAL', status: 400 });
});

test('ticket creation copies reusable template steps into the service ticket', async () => {
  const templateId = '00000000-0000-4000-8000-000000000006';
  const ticketId = '00000000-0000-4000-8000-000000000007';
  const insertedSteps = [];
  const db = {
    async query(sql, options = {}) {
      if (sql.includes('FROM pos_service_instruction_templates')) return [{ id: templateId }];
      if (sql.includes('FROM pos_service_instruction_template_steps')) {
        return [
          { componentName: 'Screen', workDescription: 'Inspect display', dueOffsetHours: 6 },
          { componentName: 'Battery', workDescription: 'Run battery test', dueOffsetHours: null }
        ];
      }
      if (sql.includes('INSERT INTO pos_service_tickets')) {
        return [{ id: ticketId, instructionTemplateId: templateId, status: 'open' }];
      }
      if (sql.includes('INSERT INTO pos_service_ticket_steps')) insertedSteps.push(options.replacements);
      return [];
    },
    async transaction(callback) { return callback({}); }
  };
  const service = createPosServiceOrderService({ db });
  const ticket = await service.createTicket({
    ticketNumber: 'SRV-TEMPLATE',
    instructionTemplateId: templateId,
    title: 'Display repair',
    scheduledDueAt: new Date('2027-01-15T10:00:00.000Z'),
    customerConfiguration: {},
    configurationApprovalRequired: false,
    steps: []
  }, actor);

  assert.equal(ticket.instructionTemplateId, templateId);
  assert.equal(insertedSteps.length, 2);
  assert.equal(insertedSteps[0].componentName, 'Screen');
  assert.equal(insertedSteps[0].scheduledDueAt.toISOString(), '2027-01-15T16:00:00.000Z');
  assert.equal(insertedSteps[1].componentName, 'Battery');
  assert.equal(insertedSteps[1].scheduledDueAt, null);
});

test('ticket report returns open and overdue summaries with the requested list filter', async () => {
  const calls = [];
  const db = {
    async query(sql, options = {}) {
      calls.push({ sql, replacements: options.replacements });
      if (sql.includes('GROUP BY COALESCE')) {
        return [{
          productCategory: 'Audio',
          openTicketCount: 2,
          overdueTicketCount: 1,
          openEstimatedCost: '120.00',
          openActualCost: '80.00',
          overdueEstimatedCost: '50.00',
          overdueActualCost: '40.00'
        }];
      }
      if (sql.includes('COUNT(*) FILTER')) return [{ openCount: 3, overdueCount: 1 }];
      return [{ id: 'overdue-ticket', status: 'in_progress' }];
    }
  };
  const service = createPosServiceOrderService({ db });
  const report = await service.getTicketReport('overdue');

  assert.deepEqual(report.summary, { openCount: 3, overdueCount: 1 });
  assert.equal(report.view, 'overdue');
  assert.equal(report.tickets[0].id, 'overdue-ticket');
  assert.equal(report.costSummaryByCategory[0].productCategory, 'Audio');
  assert.equal(report.costSummaryByCategory[0].overdueActualCost, '40.00');
  assert.equal(calls[2].replacements.view, 'overdue');
  assert.match(calls[1].sql, /GROUP BY COALESCE\(p\.category/);
  assert.match(calls[1].sql, /estimated_cost/);
  assert.match(calls[2].sql, /scheduled_due_at < now\(\)/);
});

test('service-ticket cost updates persist zero values rather than treating them as omitted', async () => {
  let updateOptions;
  const db = {
    async query(sql, options = {}) {
      if (sql.includes('SELECT id FROM pos_service_tickets')) return [{ id: 'ticket' }];
      if (sql.includes('UPDATE pos_service_tickets')) {
        updateOptions = options;
        return [{ id: 'ticket', estimatedCost: '0.00', actualCost: '0.00' }];
      }
      return [];
    }
  };
  const service = createPosServiceOrderService({ db });
  const updated = await service.updateTicket('ticket', { estimatedCost: 0, actualCost: 0 });

  assert.equal(updated.estimatedCost, '0.00');
  assert.equal(updateOptions.replacements.hasEstimatedCost, true);
  assert.equal(updateOptions.replacements.hasActualCost, true);
  assert.equal(updateOptions.replacements.estimatedCost, 0);
  assert.equal(updateOptions.replacements.actualCost, 0);
});

/** Active customer, product and location lookups are model calls. */
function stubActiveReferences(t) {
  t.mock.method(Customer, 'findAll', async () => [{ id: customerId }]);
  t.mock.method(Product, 'findAll', async () => [{ id: productId }]);
  t.mock.method(InventoryLocation, 'findAll', async () => [{ id: locationId }]);
}

test('rental checkout fails without stock and does not create a rental record', async (t) => {
  const executed = [];
  stubActiveReferences(t);
  t.mock.method(InventoryBalance, 'findAll', async () => [{ id: 'balance', on_hand: '2', reserved: '2' }]);
  const rentals = t.mock.method(PosRental, 'create', async (values) => values);
  const db = {
    async query(sql) {
      if (sql.includes('FROM inventory_balances')) return [{ id: 'balance', on_hand: '2', reserved: '2' }];
      executed.push(sql);
      return [];
    },
    async transaction(callback) { return callback({}); }
  };
  const service = createPosServiceOrderService({ db });
  await assert.rejects(service.createRental({
    customerId, productId, locationId, quantity: 1, depositAmount: 25,
    dueAt: '2027-01-15T10:00:00Z', conditionBefore: { state: 'good' }
  }, actor), { code: 'INSUFFICIENT_AVAILABLE_STOCK', status: 409 });
  assert.equal(executed.some((sql) => sql.includes('INSERT INTO pos_rentals')), false);
  assert.equal(rentals.mock.callCount(), 0);
});

test('layaway requires schedule total to match reserved product total', async (t) => {
  let transactionCount = 0;
  stubActiveReferences(t);
  const db = {
    async query(sql) {
      throw new Error(`Unexpected query: ${sql}`);
    },
    async transaction(callback) {
      transactionCount += 1;
      return callback({});
    }
  };
  const service = createPosServiceOrderService({ db });
  await assert.rejects(service.createLayaway({
    customerId, locationId,
    lines: [{ productId, quantity: 2, unitPrice: 15 }],
    schedule: [{ dueOn: '2027-01-15', amount: 20 }]
  }, actor), { code: 'LAYAWAY_SCHEDULE_TOTAL_MISMATCH', status: 400 });
  assert.equal(transactionCount, 0);
});
