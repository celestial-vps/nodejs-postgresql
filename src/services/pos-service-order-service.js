import { randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';

export function createPosServiceOrderService({ db = sequelize } = {}) {
  const select = (sql, replacements = {}, transaction) => db.query(sql, {
    replacements,
    transaction,
    type: QueryTypes.SELECT
  });

  async function assertActive(table, id, label, transaction) {
    const [row] = await select(`SELECT id FROM ${table} WHERE id = :id AND active = true`, { id }, transaction);
    if (!row) throw new AppError(400, `INVALID_${label.toUpperCase()}`, `${label} tidak ditemukan atau tidak aktif`);
  }

  async function reserveStock({ productId, locationId, quantity }, transaction) {
    const [balance] = await select(
      `SELECT id, on_hand, reserved FROM inventory_balances
       WHERE item_type = 'product' AND product_id = :productId AND location_id = :locationId
       FOR UPDATE`,
      { productId, locationId },
      transaction
    );
    if (!balance || Number(balance.on_hand) - Number(balance.reserved) < Number(quantity)) {
      throw new AppError(409, 'INSUFFICIENT_AVAILABLE_STOCK', 'Stok tersedia tidak mencukupi untuk reservasi');
    }
    await db.query(
      `UPDATE inventory_balances SET reserved = reserved + :quantity, updated_at = now()
       WHERE id = :balanceId`,
      { replacements: { balanceId: balance.id, quantity }, transaction }
    );
  }

  async function releaseStock({ productId, locationId, quantity, consume = false }, transaction) {
    const [balance] = await select(
      `SELECT id, on_hand, reserved FROM inventory_balances
       WHERE item_type = 'product' AND product_id = :productId AND location_id = :locationId
       FOR UPDATE`,
      { productId, locationId },
      transaction
    );
    if (!balance || Number(balance.reserved) < Number(quantity) ||
        (consume && Number(balance.on_hand) < Number(quantity))) {
      throw new AppError(409, 'STOCK_RESERVATION_MISMATCH', 'Reservasi stok tidak lagi konsisten');
    }
    await db.query(
      `UPDATE inventory_balances
       SET reserved = reserved - :quantity,
           on_hand = on_hand - CASE WHEN :consume THEN :quantity ELSE 0 END,
           updated_at = now()
       WHERE id = :balanceId`,
      { replacements: { balanceId: balance.id, quantity, consume }, transaction }
    );
  }

  async function getLayaway(layawayId, transaction, lock = false) {
    const [row] = await select(
      `SELECT id, customer_id AS "customerId", location_id AS "locationId",
              total_amount AS "totalAmount", paid_amount AS "paidAmount", status
       FROM pos_layaways WHERE id = :layawayId${lock ? ' FOR UPDATE' : ''}`,
      { layawayId },
      transaction
    );
    if (!row) throw new AppError(404, 'LAYAWAY_NOT_FOUND', 'Layaway tidak ditemukan');
    return row;
  }

  return {
    async listTickets() {
      return select(
        `SELECT id, ticket_number AS "ticketNumber", customer_id AS "customerId",
                product_id AS "productId", instruction_template_id AS "instructionTemplateId",
                serial_number AS "serialNumber", title, description,
                status, scheduled_due_at AS "scheduledDueAt", delay_reason AS "delayReason",
                estimated_cost AS "estimatedCost", actual_cost AS "actualCost",
                customer_configuration AS "customerConfiguration",
                configuration_approval_required AS "configurationApprovalRequired",
                configuration_approval_status AS "configurationApprovalStatus",
                configuration_decision_note AS "configurationDecisionNote",
                configuration_approved_at AS "configurationApprovedAt",
                created_at AS "createdAt", updated_at AS "updatedAt"
         FROM pos_service_tickets ORDER BY
           CASE WHEN status IN ('completed','cancelled') THEN 1 ELSE 0 END,
           scheduled_due_at NULLS LAST, created_at DESC LIMIT 300`
      );
    },

    async getTicketReport(view = 'all') {
      const [summary] = await select(
        `SELECT
           COUNT(*) FILTER (WHERE status NOT IN ('completed','cancelled'))::integer AS "openCount",
           COUNT(*) FILTER (
             WHERE status NOT IN ('completed','cancelled') AND scheduled_due_at < now()
           )::integer AS "overdueCount"
         FROM pos_service_tickets`
      );
      const costSummaryByCategory = await select(
        `SELECT COALESCE(p.category, 'Uncategorized') AS "productCategory",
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
         GROUP BY COALESCE(p.category, 'Uncategorized')
         ORDER BY "productCategory"`
      );
      const tickets = await select(
        `SELECT id, ticket_number AS "ticketNumber", customer_id AS "customerId",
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
         WHERE (:view = 'all')
           OR (:view = 'open' AND status NOT IN ('completed','cancelled'))
           OR (:view = 'overdue' AND status NOT IN ('completed','cancelled')
               AND scheduled_due_at < now())
         ORDER BY CASE WHEN scheduled_due_at < now()
                       AND status NOT IN ('completed','cancelled') THEN 0 ELSE 1 END,
           scheduled_due_at NULLS LAST, created_at DESC LIMIT 300`,
        { view }
      );
      return {
        view,
        summary: {
          openCount: Number(summary?.openCount ?? 0),
          overdueCount: Number(summary?.overdueCount ?? 0)
        },
        costSummaryByCategory,
        tickets
      };
    },

    async listInstructionTemplates() {
      return select(
        `SELECT t.id, t.code, t.name, t.description, t.active,
                t.created_at AS "createdAt", t.updated_at AS "updatedAt",
                COALESCE((
                  SELECT jsonb_agg(jsonb_build_object(
                    'id', s.id, 'position', s.position, 'componentName', s.component_name,
                    'workDescription', s.work_description, 'dueOffsetHours', s.due_offset_hours
                  ) ORDER BY s.position)
                  FROM pos_service_instruction_template_steps s WHERE s.template_id = t.id
                ), '[]'::jsonb) AS steps
         FROM pos_service_instruction_templates t
         ORDER BY t.active DESC, t.name, t.code`
      );
    },

    async createInstructionTemplate(input, actor) {
      return db.transaction(async (transaction) => {
        const templateId = randomUUID();
        const [template] = await select(
          `INSERT INTO pos_service_instruction_templates (id, code, name, description, created_by, updated_by)
           VALUES (:id, :code, :name, :description, :actorId, :actorId)
           RETURNING id, code, name, description, active, created_at AS "createdAt"`,
          {
            id: templateId, code: input.code, name: input.name,
            description: input.description || null, actorId: actor.id
          },
          transaction
        );
        for (const [index, step] of input.steps.entries()) {
          await db.query(
            `INSERT INTO pos_service_instruction_template_steps
               (id, template_id, position, component_name, work_description, due_offset_hours)
             VALUES (:id, :templateId, :position, :componentName, :workDescription, :dueOffsetHours)`,
            {
              replacements: {
                id: randomUUID(), templateId, position: index + 1,
                componentName: step.componentName, workDescription: step.workDescription,
                dueOffsetHours: step.dueOffsetHours ?? null
              },
              transaction
            }
          );
        }
        return { ...template, steps: input.steps };
      });
    },

    async updateInstructionTemplate(templateId, input, actor) {
      return db.transaction(async (transaction) => {
        const [current] = await select(
          'SELECT id FROM pos_service_instruction_templates WHERE id = :templateId FOR UPDATE',
          { templateId },
          transaction
        );
        if (!current) throw new AppError(404, 'INSTRUCTION_TEMPLATE_NOT_FOUND', 'Template instruksi servis tidak ditemukan');
        const [template] = await select(
          `UPDATE pos_service_instruction_templates SET
             code = COALESCE(:code, code), name = COALESCE(:name, name),
             description = CASE WHEN :hasDescription THEN :description ELSE description END,
             active = COALESCE(:active, active), updated_by = :actorId, updated_at = now()
           WHERE id = :templateId
           RETURNING id, code, name, description, active, updated_at AS "updatedAt"`,
          {
            templateId, actorId: actor.id,
            code: input.code ?? null, name: input.name ?? null,
            hasDescription: Object.hasOwn(input, 'description'),
            description: input.description ?? null, active: input.active ?? null
          },
          transaction
        );
        if (Object.hasOwn(input, 'steps')) {
          await db.query(
            'DELETE FROM pos_service_instruction_template_steps WHERE template_id = :templateId',
            { replacements: { templateId }, transaction }
          );
          for (const [index, step] of input.steps.entries()) {
            await db.query(
              `INSERT INTO pos_service_instruction_template_steps
                 (id, template_id, position, component_name, work_description, due_offset_hours)
               VALUES (:id, :templateId, :position, :componentName, :workDescription, :dueOffsetHours)`,
              {
                replacements: {
                  id: randomUUID(), templateId, position: index + 1,
                  componentName: step.componentName, workDescription: step.workDescription,
                  dueOffsetHours: step.dueOffsetHours ?? null
                },
                transaction
              }
            );
          }
        }
        return template;
      });
    },

    async createTicket(input, actor) {
      if (input.customerId) await assertActive('customers', input.customerId, 'customer');
      if (input.productId) await assertActive('products', input.productId, 'product');
      if (input.configurationApprovalRequired && !input.customerId) {
        throw new AppError(400, 'CUSTOMER_REQUIRED_FOR_APPROVAL', 'Persetujuan konfigurasi memerlukan pelanggan');
      }
      return db.transaction(async (transaction) => {
        const ticketId = randomUUID();
        const approvalStatus = input.configurationApprovalRequired ? 'pending' : 'not_required';
        let templateSteps = [];
        if (input.instructionTemplateId) {
          const [template] = await select(
            `SELECT id FROM pos_service_instruction_templates
             WHERE id = :templateId AND active = true FOR SHARE`,
            { templateId: input.instructionTemplateId },
            transaction
          );
          if (!template) {
            throw new AppError(400, 'INVALID_INSTRUCTION_TEMPLATE', 'Template instruksi tidak ditemukan atau tidak aktif');
          }
          templateSteps = await select(
            `SELECT component_name AS "componentName", work_description AS "workDescription",
                    due_offset_hours AS "dueOffsetHours"
             FROM pos_service_instruction_template_steps
             WHERE template_id = :templateId ORDER BY position`,
            { templateId: input.instructionTemplateId },
            transaction
          );
          if (!templateSteps.length) {
            throw new AppError(409, 'EMPTY_INSTRUCTION_TEMPLATE', 'Template instruksi tidak memiliki langkah kerja');
          }
        }
        const [ticket] = await select(
          `INSERT INTO pos_service_tickets (
             id, ticket_number, customer_id, product_id, instruction_template_id, serial_number, title, description,
             scheduled_due_at, estimated_cost, actual_cost, customer_configuration, configuration_approval_required,
             configuration_approval_status, created_by
           ) VALUES (
             :id, :ticketNumber, :customerId, :productId, :instructionTemplateId, :serialNumber, :title, :description,
             :scheduledDueAt, :estimatedCost, :actualCost, CAST(:customerConfiguration AS jsonb), :configurationApprovalRequired,
             :approvalStatus, :actorId
           )
           RETURNING id, ticket_number AS "ticketNumber", customer_id AS "customerId",
             product_id AS "productId", instruction_template_id AS "instructionTemplateId",
             title, status, scheduled_due_at AS "scheduledDueAt",
             estimated_cost AS "estimatedCost", actual_cost AS "actualCost",
             configuration_approval_status AS "configurationApprovalStatus"`,
          {
            id: ticketId,
            ...input,
            instructionTemplateId: input.instructionTemplateId || null,
            serialNumber: input.serialNumber || null,
            description: input.description || null,
            scheduledDueAt: input.scheduledDueAt || null,
            estimatedCost: input.estimatedCost ?? 0,
            actualCost: input.actualCost ?? 0,
            customerConfiguration: JSON.stringify(input.customerConfiguration ?? {}),
            approvalStatus,
            actorId: actor.id
          },
          transaction
        );
        const steps = input.instructionTemplateId
          ? templateSteps.map((step) => ({
              ...step,
              scheduledDueAt: step.dueOffsetHours === null
                ? null
                : new Date(
                    (input.scheduledDueAt ? new Date(input.scheduledDueAt).getTime() : Date.now()) +
                    Number(step.dueOffsetHours) * 60 * 60 * 1000
                  )
            }))
          : input.steps ?? [];
        for (const step of steps) {
          await db.query(
            `INSERT INTO pos_service_ticket_steps
               (id, ticket_id, component_name, work_description, scheduled_due_at)
             VALUES (:id, :ticketId, :componentName, :workDescription, :scheduledDueAt)`,
            {
              replacements: {
                id: randomUUID(), ticketId, ...step, scheduledDueAt: step.scheduledDueAt || null
              },
              transaction
            }
          );
        }
        return ticket;
      });
    },

    async updateTicket(ticketId, input) {
      const [current] = await select('SELECT id FROM pos_service_tickets WHERE id = :ticketId', { ticketId });
      if (!current) throw new AppError(404, 'SERVICE_TICKET_NOT_FOUND', 'Tiket servis tidak ditemukan');
      const [ticket] = await select(
        `UPDATE pos_service_tickets SET
           status = COALESCE(:status, status),
           scheduled_due_at = CASE WHEN :hasDueDate THEN :scheduledDueAt ELSE scheduled_due_at END,
           delay_reason = CASE WHEN :hasDelayReason THEN :delayReason ELSE delay_reason END,
           estimated_cost = CASE WHEN :hasEstimatedCost THEN :estimatedCost ELSE estimated_cost END,
           actual_cost = CASE WHEN :hasActualCost THEN :actualCost ELSE actual_cost END,
           updated_at = now()
         WHERE id = :ticketId
         RETURNING id, ticket_number AS "ticketNumber", status,
                   scheduled_due_at AS "scheduledDueAt", delay_reason AS "delayReason",
                   estimated_cost AS "estimatedCost", actual_cost AS "actualCost",
                   updated_at AS "updatedAt"`,
        {
          ticketId,
          status: input.status ?? null,
          hasDueDate: Object.hasOwn(input, 'scheduledDueAt'),
          scheduledDueAt: input.scheduledDueAt ?? null,
          hasDelayReason: Object.hasOwn(input, 'delayReason'),
          delayReason: input.delayReason ?? null,
          hasEstimatedCost: Object.hasOwn(input, 'estimatedCost'),
          estimatedCost: input.estimatedCost ?? null,
          hasActualCost: Object.hasOwn(input, 'actualCost'),
          actualCost: input.actualCost ?? null
        }
      );
      return ticket;
    },

    async decideTicketConfiguration(ticketId, { decision, note }, actor) {
      const [ticket] = await select(
        `UPDATE pos_service_tickets SET configuration_approval_status = :decision,
           configuration_approved_by = :actorId, configuration_approved_at = now(),
           configuration_decision_note = :note, updated_at = now()
         WHERE id = :ticketId AND configuration_approval_required = true
           AND configuration_approval_status = 'pending'
         RETURNING id, ticket_number AS "ticketNumber",
           configuration_approval_status AS "configurationApprovalStatus",
           configuration_approved_at AS "configurationApprovedAt",
           configuration_decision_note AS "configurationDecisionNote"`,
        { ticketId, decision, note: note || null, actorId: actor.id }
      );
      if (ticket) return ticket;
      const [exists] = await select('SELECT id FROM pos_service_tickets WHERE id = :ticketId', { ticketId });
      if (!exists) throw new AppError(404, 'SERVICE_TICKET_NOT_FOUND', 'Tiket servis tidak ditemukan');
      throw new AppError(409, 'CONFIGURATION_DECISION_NOT_PENDING', 'Persetujuan konfigurasi tidak sedang menunggu keputusan');
    },

    async listTicketSteps(ticketId) {
      const [ticket] = await select('SELECT id FROM pos_service_tickets WHERE id = :ticketId', { ticketId });
      if (!ticket) throw new AppError(404, 'SERVICE_TICKET_NOT_FOUND', 'Tiket servis tidak ditemukan');
      return select(
        `SELECT id, ticket_id AS "ticketId", component_name AS "componentName",
                work_description AS "workDescription", status,
                scheduled_due_at AS "scheduledDueAt", delay_reason AS "delayReason",
                assigned_to AS "assignedTo", notes, completed_at AS "completedAt"
         FROM pos_service_ticket_steps WHERE ticket_id = :ticketId ORDER BY created_at, id`,
        { ticketId }
      );
    },

    async addTicketStep(ticketId, input) {
      const [step] = await select(
        `INSERT INTO pos_service_ticket_steps
           (id, ticket_id, component_name, work_description, scheduled_due_at)
         SELECT :id, id, :componentName, :workDescription, :scheduledDueAt
         FROM pos_service_tickets WHERE id = :ticketId
         RETURNING id, ticket_id AS "ticketId", component_name AS "componentName",
           work_description AS "workDescription", status, scheduled_due_at AS "scheduledDueAt"`,
        { id: randomUUID(), ticketId, ...input, scheduledDueAt: input.scheduledDueAt || null }
      );
      if (!step) throw new AppError(404, 'SERVICE_TICKET_NOT_FOUND', 'Tiket servis tidak ditemukan');
      return step;
    },

    async updateTicketStep(stepId, input) {
      const [step] = await select(
        `UPDATE pos_service_ticket_steps SET
           status = COALESCE(:status, status),
           scheduled_due_at = CASE WHEN :hasDueDate THEN :scheduledDueAt ELSE scheduled_due_at END,
           delay_reason = CASE WHEN :hasDelayReason THEN :delayReason ELSE delay_reason END,
           assigned_to = CASE WHEN :hasAssignee THEN :assignedTo ELSE assigned_to END,
           notes = CASE WHEN :hasNotes THEN :notes ELSE notes END,
           completed_at = CASE WHEN :status = 'completed' THEN now()
                               WHEN :status IS NOT NULL AND :status <> 'completed' THEN NULL
                               ELSE completed_at END,
           updated_at = now()
         WHERE id = :stepId
         RETURNING id, ticket_id AS "ticketId", component_name AS "componentName",
           work_description AS "workDescription", status, scheduled_due_at AS "scheduledDueAt",
           delay_reason AS "delayReason", assigned_to AS "assignedTo", notes,
           completed_at AS "completedAt"`,
        {
          stepId,
          status: input.status ?? null,
          hasDueDate: Object.hasOwn(input, 'scheduledDueAt'),
          scheduledDueAt: input.scheduledDueAt ?? null,
          hasDelayReason: Object.hasOwn(input, 'delayReason'),
          delayReason: input.delayReason ?? null,
          hasAssignee: Object.hasOwn(input, 'assignedTo'),
          assignedTo: input.assignedTo ?? null,
          hasNotes: Object.hasOwn(input, 'notes'),
          notes: input.notes ?? null
        }
      );
      if (!step) throw new AppError(404, 'SERVICE_STEP_NOT_FOUND', 'Langkah pekerjaan tidak ditemukan');
      return step;
    },

    async listRentals() {
      return select(
        `SELECT r.id, r.customer_id AS "customerId", c.name AS "customerName",
                r.product_id AS "productId", p.name AS "productName", p.sku,
                r.location_id AS "locationId", r.quantity, r.deposit_amount AS "depositAmount",
                r.due_at AS "dueAt", r.condition_before AS "conditionBefore",
                r.condition_after AS "conditionAfter", r.status, r.return_note AS "returnNote",
                r.checked_out_at AS "checkedOutAt", r.returned_at AS "returnedAt"
         FROM pos_rentals r JOIN customers c ON c.id = r.customer_id
         JOIN products p ON p.id = r.product_id
         ORDER BY CASE WHEN r.status IN ('returned','damaged','lost','cancelled') THEN 1 ELSE 0 END,
           r.due_at LIMIT 300`
      );
    },

    async createRental(input, actor) {
      await assertActive('customers', input.customerId, 'customer');
      await assertActive('products', input.productId, 'product');
      const [location] = await select(
        'SELECT id FROM inventory_locations WHERE id = :locationId AND active = true',
        { locationId: input.locationId }
      );
      if (!location) throw new AppError(400, 'INVALID_LOCATION', 'Lokasi stok tidak ditemukan atau tidak aktif');
      return db.transaction(async (transaction) => {
        await reserveStock(input, transaction);
        const [rental] = await select(
          `INSERT INTO pos_rentals
             (id, customer_id, product_id, location_id, quantity, deposit_amount, due_at, condition_before, checked_out_by)
           VALUES (:id, :customerId, :productId, :locationId, :quantity, :depositAmount, :dueAt,
             CAST(:conditionBefore AS jsonb), :actorId)
           RETURNING id, customer_id AS "customerId", product_id AS "productId",
             location_id AS "locationId", quantity, deposit_amount AS "depositAmount",
             due_at AS "dueAt", condition_before AS "conditionBefore", status, checked_out_at AS "checkedOutAt"`,
          {
            id: randomUUID(), ...input, conditionBefore: JSON.stringify(input.conditionBefore), actorId: actor.id
          },
          transaction
        );
        return rental;
      });
    },

    async returnRental(rentalId, input, actor) {
      return db.transaction(async (transaction) => {
        const [rental] = await select(
          `SELECT id, product_id AS "productId", location_id AS "locationId", quantity, status
           FROM pos_rentals WHERE id = :rentalId FOR UPDATE`,
          { rentalId },
          transaction
        );
        if (!rental) throw new AppError(404, 'RENTAL_NOT_FOUND', 'Transaksi rental tidak ditemukan');
        if (rental.status !== 'rented') throw new AppError(409, 'RENTAL_NOT_ACTIVE', 'Rental sudah ditutup atau dibatalkan');
        await releaseStock({
          productId: rental.productId,
          locationId: rental.locationId,
          quantity: rental.quantity,
          consume: input.returnStatus !== 'returned'
        }, transaction);
        const [updated] = await select(
          `UPDATE pos_rentals SET status = :returnStatus, condition_after = CAST(:conditionAfter AS jsonb),
             return_note = :returnNote, returned_by = :actorId, returned_at = now()
           WHERE id = :rentalId
           RETURNING id, status, condition_after AS "conditionAfter",
             return_note AS "returnNote", returned_at AS "returnedAt"`,
          {
            rentalId, ...input, conditionAfter: JSON.stringify(input.conditionAfter),
            returnNote: input.returnNote || null, actorId: actor.id
          },
          transaction
        );
        return updated;
      });
    },

    async listLayaways() {
      return select(
        `SELECT l.id, l.customer_id AS "customerId", c.name AS "customerName",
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
         ORDER BY CASE WHEN l.status IN ('collected','cancelled') THEN 1 ELSE 0 END,
           l.created_at DESC LIMIT 300`
      );
    },

    async createLayaway(input, actor) {
      await assertActive('customers', input.customerId, 'customer');
      const [location] = await select(
        'SELECT id FROM inventory_locations WHERE id = :locationId AND active = true',
        { locationId: input.locationId }
      );
      if (!location) throw new AppError(400, 'INVALID_LOCATION', 'Lokasi stok tidak ditemukan atau tidak aktif');
      const productIds = input.lines.map((line) => line.productId);
      if (new Set(productIds).size !== productIds.length) {
        throw new AppError(400, 'DUPLICATE_LAYAWAY_PRODUCT', 'Produk pada layaway tidak boleh berulang');
      }
      for (const productId of productIds) await assertActive('products', productId, 'product');
      const totalCents = input.lines.reduce((sum, line) =>
        sum + Math.round(Number(line.quantity) * Math.round(Number(line.unitPrice) * 100)), 0);
      const scheduleCents = input.schedule.reduce((sum, item) => sum + Math.round(Number(item.amount) * 100), 0);
      if (totalCents <= 0 || totalCents !== scheduleCents) {
        throw new AppError(400, 'LAYAWAY_SCHEDULE_TOTAL_MISMATCH', 'Total jadwal pembayaran harus sama dengan total produk');
      }
      return db.transaction(async (transaction) => {
        const layawayId = randomUUID();
        for (const line of input.lines) {
          await reserveStock({ ...line, locationId: input.locationId }, transaction);
        }
        const [layaway] = await select(
          `INSERT INTO pos_layaways (id, customer_id, location_id, total_amount, created_by)
           VALUES (:id, :customerId, :locationId, :totalAmount, :actorId)
           RETURNING id, customer_id AS "customerId", location_id AS "locationId",
             total_amount AS "totalAmount", paid_amount AS "paidAmount", status, created_at AS "createdAt"`,
          {
            id: layawayId, customerId: input.customerId, locationId: input.locationId,
            totalAmount: (totalCents / 100).toFixed(2), actorId: actor.id
          },
          transaction
        );
        for (const line of input.lines) {
          const lineTotalCents = Math.round(Number(line.quantity) * Math.round(Number(line.unitPrice) * 100));
          await db.query(
            `INSERT INTO pos_layaway_lines (id, layaway_id, product_id, quantity, unit_price, line_total)
             VALUES (:id, :layawayId, :productId, :quantity, :unitPrice, :lineTotal)`,
            {
              replacements: {
                id: randomUUID(), layawayId, ...line,
                lineTotal: (lineTotalCents / 100).toFixed(2)
              },
              transaction
            }
          );
        }
        for (const item of input.schedule) {
          await db.query(
            `INSERT INTO pos_layaway_schedules (id, layaway_id, due_on, amount)
             VALUES (:id, :layawayId, :dueOn, :amount)`,
            { replacements: { id: randomUUID(), layawayId, ...item }, transaction }
          );
        }
        return layaway;
      });
    },

    async recordLayawayPayment(layawayId, input, actor) {
      return db.transaction(async (transaction) => {
        const layaway = await getLayaway(layawayId, transaction, true);
        if (['collected', 'cancelled'].includes(layaway.status)) {
          throw new AppError(409, 'LAYAWAY_NOT_PAYABLE', 'Layaway ini tidak lagi menerima pembayaran');
        }
        const currentPaidCents = Math.round(Number(layaway.paidAmount) * 100);
        const amountCents = Math.round(Number(input.amount) * 100);
        const totalCents = Math.round(Number(layaway.totalAmount) * 100);
        if (currentPaidCents + amountCents > totalCents) {
          throw new AppError(400, 'PAYMENT_EXCEEDS_BALANCE', 'Pembayaran melebihi sisa saldo layaway');
        }
        await db.query(
          `INSERT INTO pos_layaway_payments (id, layaway_id, amount, payment_method, reference, received_by)
           VALUES (:id, :layawayId, :amount, :paymentMethod, :reference, :actorId)`,
          {
            replacements: {
              id: randomUUID(), layawayId, amount: (amountCents / 100).toFixed(2),
              paymentMethod: input.paymentMethod, reference: input.reference || null, actorId: actor.id
            },
            transaction
          }
        );
        let remainingCents = amountCents;
        const schedules = await select(
          `SELECT id, amount, paid_amount AS "paidAmount" FROM pos_layaway_schedules
           WHERE layaway_id = :layawayId ORDER BY due_on, id FOR UPDATE`,
          { layawayId },
          transaction
        );
        for (const item of schedules) {
          if (remainingCents <= 0) break;
          const dueCents = Math.round((Number(item.amount) - Number(item.paidAmount)) * 100);
          const appliedCents = Math.min(dueCents, remainingCents);
          if (appliedCents <= 0) continue;
          const paidCents = Math.round(Number(item.paidAmount) * 100) + appliedCents;
          const scheduleCents = Math.round(Number(item.amount) * 100);
          await db.query(
            `UPDATE pos_layaway_schedules SET paid_amount = :paidAmount, status = :status
             WHERE id = :scheduleId`,
            {
              replacements: {
                scheduleId: item.id,
                paidAmount: (paidCents / 100).toFixed(2),
                status: paidCents === scheduleCents ? 'paid' : 'partial'
              },
              transaction
            }
          );
          remainingCents -= appliedCents;
        }
        const paidAmount = ((currentPaidCents + amountCents) / 100).toFixed(2);
        const status = currentPaidCents + amountCents === totalCents ? 'ready_for_pickup' : 'active';
        const [updated] = await select(
          `UPDATE pos_layaways SET paid_amount = :paidAmount, status = :status, updated_at = now()
           WHERE id = :layawayId
           RETURNING id, total_amount AS "totalAmount", paid_amount AS "paidAmount", status`,
          { layawayId, paidAmount, status },
          transaction
        );
        return updated;
      });
    },

    async updateLayawayStatus(layawayId, status) {
      return db.transaction(async (transaction) => {
        const layaway = await getLayaway(layawayId, transaction, true);
        if (!['active', 'ready_for_pickup'].includes(layaway.status)) {
          throw new AppError(409, 'LAYAWAY_NOT_ACTIVE', 'Layaway sudah ditutup atau dibatalkan');
        }
        if (status === 'collected' && Number(layaway.paidAmount) !== Number(layaway.totalAmount)) {
          throw new AppError(409, 'LAYAWAY_BALANCE_DUE', 'Pelunasan diperlukan sebelum barang diambil');
        }
        const lines = await select(
          `SELECT product_id AS "productId", quantity FROM pos_layaway_lines WHERE layaway_id = :layawayId`,
          { layawayId },
          transaction
        );
        for (const line of lines) {
          await releaseStock({
            productId: line.productId,
            locationId: layaway.locationId,
            quantity: line.quantity,
            consume: status === 'collected'
          }, transaction);
        }
        const [updated] = await select(
          `UPDATE pos_layaways SET status = :status, updated_at = now()
           WHERE id = :layawayId
           RETURNING id, status, paid_amount AS "paidAmount", total_amount AS "totalAmount"`,
          { layawayId, status },
          transaction
        );
        return updated;
      });
    },

    async listSpecialOrders() {
      return select(
        `SELECT o.id, o.customer_id AS "customerId", c.name AS "customerName",
                o.product_id AS "productId", p.name AS "productName", p.sku,
                o.vendor_id AS "vendorId", v.name AS "vendorName", o.quantity,
                o.quoted_price AS "quotedPrice", o.expected_at AS "expectedAt",
                o.status, o.notes, o.created_at AS "createdAt", o.updated_at AS "updatedAt"
         FROM pos_special_orders o JOIN products p ON p.id = o.product_id
         JOIN vendors v ON v.id = o.vendor_id LEFT JOIN customers c ON c.id = o.customer_id
         ORDER BY CASE WHEN o.status IN ('fulfilled','cancelled') THEN 1 ELSE 0 END,
           o.expected_at NULLS LAST, o.created_at DESC LIMIT 300`
      );
    },

    async createSpecialOrder(input, actor) {
      if (input.customerId) await assertActive('customers', input.customerId, 'customer');
      await assertActive('products', input.productId, 'product');
      await assertActive('vendors', input.vendorId, 'vendor');
      const [order] = await select(
        `INSERT INTO pos_special_orders
           (id, customer_id, product_id, vendor_id, quantity, quoted_price, expected_at, notes, created_by, updated_by)
         VALUES (:id, :customerId, :productId, :vendorId, :quantity, :quotedPrice, :expectedAt, :notes, :actorId, :actorId)
         RETURNING id, customer_id AS "customerId", product_id AS "productId",
           vendor_id AS "vendorId", quantity, quoted_price AS "quotedPrice",
           expected_at AS "expectedAt", status, notes, created_at AS "createdAt"`,
        {
          id: randomUUID(), ...input, customerId: input.customerId || null,
          quotedPrice: input.quotedPrice ?? null, expectedAt: input.expectedAt || null,
          notes: input.notes || null, actorId: actor.id
        }
      );
      return order;
    },

    async updateSpecialOrder(orderId, input, actor) {
      const [order] = await select(
        `UPDATE pos_special_orders SET
           status = COALESCE(:status, status),
           quoted_price = CASE WHEN :hasQuotedPrice THEN :quotedPrice ELSE quoted_price END,
           expected_at = CASE WHEN :hasExpectedAt THEN :expectedAt ELSE expected_at END,
           notes = CASE WHEN :hasNotes THEN :notes ELSE notes END,
           updated_by = :actorId, updated_at = now()
         WHERE id = :orderId
         RETURNING id, product_id AS "productId", vendor_id AS "vendorId",
           status, quoted_price AS "quotedPrice", expected_at AS "expectedAt",
           notes, updated_at AS "updatedAt"`,
        {
          orderId, actorId: actor.id, status: input.status ?? null,
          hasQuotedPrice: Object.hasOwn(input, 'quotedPrice'),
          quotedPrice: input.quotedPrice ?? null,
          hasExpectedAt: Object.hasOwn(input, 'expectedAt'),
          expectedAt: input.expectedAt ?? null,
          hasNotes: Object.hasOwn(input, 'notes'),
          notes: input.notes ?? null
        }
      );
      if (!order) throw new AppError(404, 'SPECIAL_ORDER_NOT_FOUND', 'Pesanan khusus tidak ditemukan');
      return order;
    }
  };
}

export const posServiceOrderService = createPosServiceOrderService();
