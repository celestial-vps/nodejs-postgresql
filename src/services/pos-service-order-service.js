import { randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { PosServiceOrderRepository } from '../repositories/pos-service-order-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';

export function createPosServiceOrderService({ db } = {}) {
  const transactionManager = new TransactionManager(db);
  const sqlRepository = new PosServiceOrderRepository(db);

  function assertBranchAccess(branchId, branchIds) {
    if (Array.isArray(branchIds) && !branchIds.some((id) => String(id).toLowerCase() === String(branchId).toLowerCase())) {
      throw new AppError(404, 'POS_RECORD_NOT_FOUND', 'Data cabang tidak ditemukan');
    }
  }

  async function resolveTicketBranchId(requestedBranchId, branchIds, transaction) {
    const branchId = requestedBranchId ?? (Array.isArray(branchIds) && branchIds.length === 1 ? branchIds[0] : null);
    if (!branchId) throw new AppError(400, 'SERVICE_TICKET_BRANCH_REQUIRED', 'Pilih cabang untuk tiket servis');
    assertBranchAccess(branchId, branchIds);
    const [branch] = await sqlRepository.resolveTicketBranchId({ branchId }, transaction);
    if (!branch) throw new AppError(400, 'INVALID_BRANCH', 'Cabang tiket servis tidak aktif atau tidak ditemukan');
    return branch.id;
  }

  async function assertLocationBranchAccess(locationId, branchIds, transaction) {
    const [location] = await sqlRepository.assertLocationBranchAccess({ locationId }, transaction);
    if (!location) throw new AppError(404, 'POS_RECORD_NOT_FOUND', 'Lokasi cabang tidak ditemukan');
    assertBranchAccess(location.branchId, branchIds);
    return location.branchId;
  }

  async function assertTicketAccess(ticketId, branchIds, transaction) {
    const [ticket] = await sqlRepository.assertTicketAccess([transaction ? ' FOR UPDATE' : ''], { ticketId }, transaction);
    if (!ticket) throw new AppError(404, 'SERVICE_TICKET_NOT_FOUND', 'Tiket servis tidak ditemukan');
    assertBranchAccess(ticket.branchId, branchIds);
    return ticket;
  }

  async function assertTicketStepAccess(stepId, branchIds, transaction) {
    const [step] = await sqlRepository.assertTicketStepAccess([transaction ? ' FOR UPDATE' : ''], { stepId }, transaction);
    if (!step) throw new AppError(404, 'SERVICE_STEP_NOT_FOUND', 'Langkah pekerjaan tidak ditemukan');
    await assertTicketAccess(step.ticketId, branchIds, transaction);
    return step;
  }

  async function assertActive(table, id, label, transaction) {
    const [row] = await sqlRepository.assertActive([table], { id }, transaction);
    if (!row) throw new AppError(400, `INVALID_${label.toUpperCase()}`, `${label} tidak ditemukan atau tidak aktif`);
  }

  async function reserveStock({ productId, locationId, quantity }, transaction) {
    const [balance] = await sqlRepository.reserveStock2({ productId, locationId },
      transaction);
    if (!balance || Number(balance.on_hand) - Number(balance.reserved) < Number(quantity)) {
      throw new AppError(409, 'INSUFFICIENT_AVAILABLE_STOCK', 'Stok tersedia tidak mencukupi untuk reservasi');
    }
    await sqlRepository.reserveStock({ balanceId: balance.id, quantity }, transaction);
  }

  async function releaseStock({ productId, locationId, quantity, consume = false }, transaction) {
    const [balance] = await sqlRepository.releaseStock2({ productId, locationId },
      transaction);
    if (!balance || Number(balance.reserved) < Number(quantity) ||
        (consume && Number(balance.on_hand) < Number(quantity))) {
      throw new AppError(409, 'STOCK_RESERVATION_MISMATCH', 'Reservasi stok tidak lagi konsisten');
    }
    await sqlRepository.releaseStock({ balanceId: balance.id, quantity, consume }, transaction);
  }

  async function getLayaway(layawayId, transaction, lock = false) {
    const [row] = await sqlRepository.getLayaway([lock ? ' FOR UPDATE' : ''], { layawayId },
      transaction);
    if (!row) throw new AppError(404, 'LAYAWAY_NOT_FOUND', 'Layaway tidak ditemukan');
    return row;
  }

  return {
    async listTickets(branchIds = null) {
      const scopedBranchIds = branchIds === null ? null : (Array.isArray(branchIds) ? branchIds : [branchIds]);
      return sqlRepository.nullPosServiceTickets({ branchIds: scopedBranchIds });
    },

    async getTicketReport(view = 'all', branchIds = null) {
      const scopedBranchIds = branchIds === null ? null : (Array.isArray(branchIds) ? branchIds : [branchIds]);
      const [summary] = await sqlRepository.nullPosServiceTickets2({ branchIds: scopedBranchIds });
      const costSummaryByCategory = await sqlRepository.nullPosServiceTickets3({ branchIds: scopedBranchIds });
      const tickets = await sqlRepository.nullPosServiceTickets4({ view, branchIds: scopedBranchIds });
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
      return sqlRepository.listInstructionTemplates();
    },

    async createInstructionTemplate(input, actor) {
      return transactionManager.run(async (transaction) => {
        const templateId = randomUUID();
        const [template] = await sqlRepository.createInstructionTemplate2({
            id: templateId, code: input.code, name: input.name,
            description: input.description || null, actorId: actor.id
          },
          transaction);
        for (const [index, step] of input.steps.entries()) {
          await sqlRepository.createInstructionTemplate({
                id: randomUUID(), templateId, position: index + 1,
                componentName: step.componentName, workDescription: step.workDescription,
                dueOffsetHours: step.dueOffsetHours ?? null
              }, transaction);
        }
        return { ...template, steps: input.steps };
      });
    },

    async updateInstructionTemplate(templateId, input, actor) {
      return transactionManager.run(async (transaction) => {
        const [current] = await sqlRepository.updateInstructionTemplatePosServiceInstructionTemplates({ templateId },
          transaction);
        if (!current) throw new AppError(404, 'INSTRUCTION_TEMPLATE_NOT_FOUND', 'Template instruksi servis tidak ditemukan');
        const [template] = await sqlRepository.updateInstructionTemplateUpdatePosServiceInstructionTemplates({
            templateId, actorId: actor.id,
            code: input.code ?? null, name: input.name ?? null,
            hasDescription: Object.hasOwn(input, 'description'),
            description: input.description ?? null, active: input.active ?? null
          },
          transaction);
        if (Object.hasOwn(input, 'steps')) {
          await sqlRepository.updateInstructionTemplateDeletePosServiceInstructionTemplateSteps({ templateId }, transaction);
          for (const [index, step] of input.steps.entries()) {
            await sqlRepository.updateInstructionTemplateInsertPosServiceInstructionTemplateSteps({
                  id: randomUUID(), templateId, position: index + 1,
                  componentName: step.componentName, workDescription: step.workDescription,
                  dueOffsetHours: step.dueOffsetHours ?? null
                }, transaction);
          }
        }
        return template;
      });
    },

    async createTicket(input, actor, branchIds = null) {
      if (input.customerId) await assertActive('customers', input.customerId, 'customer');
      if (input.productId) await assertActive('products', input.productId, 'product');
      if (input.configurationApprovalRequired && !input.customerId) {
        throw new AppError(400, 'CUSTOMER_REQUIRED_FOR_APPROVAL', 'Persetujuan konfigurasi memerlukan pelanggan');
      }
      return transactionManager.run(async (transaction) => {
        const branchId = await resolveTicketBranchId(input.branchId, branchIds, transaction);
        const ticketId = randomUUID();
        const approvalStatus = input.configurationApprovalRequired ? 'pending' : 'not_required';
        let templateSteps = [];
        if (input.instructionTemplateId) {
          const [template] = await sqlRepository.statementPosServiceInstructionTemplates({ templateId: input.instructionTemplateId },
            transaction);
          if (!template) {
            throw new AppError(400, 'INVALID_INSTRUCTION_TEMPLATE', 'Template instruksi tidak ditemukan atau tidak aktif');
          }
          templateSteps = await sqlRepository.statementPosServiceInstructionTemplateSteps({ templateId: input.instructionTemplateId },
            transaction);
          if (!templateSteps.length) {
            throw new AppError(409, 'EMPTY_INSTRUCTION_TEMPLATE', 'Template instruksi tidak memiliki langkah kerja');
          }
        }
        const [ticket] = await sqlRepository.statementInsertPosServiceTickets({
            id: ticketId,
            ...input,
            branchId,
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
          transaction);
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
          await sqlRepository.statementInsertPosServiceTicketSteps({
                id: randomUUID(), ticketId, ...step, scheduledDueAt: step.scheduledDueAt || null
              }, transaction);
        }
        return ticket;
      });
    },

    async updateTicket(ticketId, input, branchIds = null) {
      await assertTicketAccess(ticketId, branchIds);
      const [ticket] = await sqlRepository.updateTicket({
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
        });
      return ticket;
    },

    async decideTicketConfiguration(ticketId, { decision, note }, actor, branchIds = null) {
      await assertTicketAccess(ticketId, branchIds);
      const [ticket] = await sqlRepository.decideTicketConfigurationUpdatePosServiceTickets({ ticketId, decision, note: note || null, actorId: actor.id });
      if (ticket) return ticket;
      const [exists] = await sqlRepository.decideTicketConfigurationPosServiceTickets({ ticketId });
      if (!exists) throw new AppError(404, 'SERVICE_TICKET_NOT_FOUND', 'Tiket servis tidak ditemukan');
      throw new AppError(409, 'CONFIGURATION_DECISION_NOT_PENDING', 'Persetujuan konfigurasi tidak sedang menunggu keputusan');
    },

    async listTicketSteps(ticketId, branchIds = null) {
      await assertTicketAccess(ticketId, branchIds);
      return sqlRepository.listTicketSteps({ ticketId });
    },

    async addTicketStep(ticketId, input, branchIds = null) {
      await assertTicketAccess(ticketId, branchIds);
      const [step] = await sqlRepository.addTicketStep({ id: randomUUID(), ticketId, ...input, scheduledDueAt: input.scheduledDueAt || null });
      if (!step) throw new AppError(404, 'SERVICE_TICKET_NOT_FOUND', 'Tiket servis tidak ditemukan');
      return step;
    },

    async updateTicketStep(stepId, input, branchIds = null) {
      await assertTicketStepAccess(stepId, branchIds);
      const [step] = await sqlRepository.updateTicketStep({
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
        });
      if (!step) throw new AppError(404, 'SERVICE_STEP_NOT_FOUND', 'Langkah pekerjaan tidak ditemukan');
      return step;
    },

    async listRentals(branchIds = null) {
      const scopedBranchIds = branchIds === null ? null : (Array.isArray(branchIds) ? branchIds : [branchIds]);
      return sqlRepository.nullPosRentals({ branchIds: scopedBranchIds });
    },

    async createRental(input, actor, branchIds = null) {
      await assertActive('customers', input.customerId, 'customer');
      await assertActive('products', input.productId, 'product');
      const [location] = await sqlRepository.createRentalInventoryLocations({ locationId: input.locationId });
      if (!location) throw new AppError(400, 'INVALID_LOCATION', 'Lokasi stok tidak ditemukan atau tidak aktif');
      assertBranchAccess(location.branchId, branchIds);
      return transactionManager.run(async (transaction) => {
        await reserveStock(input, transaction);
        const [rental] = await sqlRepository.createRentalInsertPosRentals({
            id: randomUUID(), ...input, conditionBefore: JSON.stringify(input.conditionBefore), actorId: actor.id
          },
          transaction);
        return rental;
      });
    },

    async returnRental(rentalId, input, actor, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const [rental] = await sqlRepository.returnRentalPosRentals({ rentalId },
          transaction);
        if (!rental) throw new AppError(404, 'RENTAL_NOT_FOUND', 'Transaksi rental tidak ditemukan');
        await assertLocationBranchAccess(rental.locationId, branchIds, transaction);
        if (rental.status !== 'rented') throw new AppError(409, 'RENTAL_NOT_ACTIVE', 'Rental sudah ditutup atau dibatalkan');
        await releaseStock({
          productId: rental.productId,
          locationId: rental.locationId,
          quantity: rental.quantity,
          consume: input.returnStatus !== 'returned'
        }, transaction);
        const [updated] = await sqlRepository.returnRentalUpdatePosRentals({
            rentalId, ...input, conditionAfter: JSON.stringify(input.conditionAfter),
            returnNote: input.returnNote || null, actorId: actor.id
          },
          transaction);
        return updated;
      });
    },

    async listLayaways(branchIds = null) {
      const scopedBranchIds = branchIds === null ? null : (Array.isArray(branchIds) ? branchIds : [branchIds]);
      return sqlRepository.nullPosLayawaySchedules({ branchIds: scopedBranchIds });
    },

    async createLayaway(input, actor, branchIds = null) {
      await assertActive('customers', input.customerId, 'customer');
      const [location] = await sqlRepository.createLayaway({ locationId: input.locationId });
      if (!location) throw new AppError(400, 'INVALID_LOCATION', 'Lokasi stok tidak ditemukan atau tidak aktif');
      assertBranchAccess(location.branchId, branchIds);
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
      return transactionManager.run(async (transaction) => {
        const layawayId = randomUUID();
        for (const line of input.lines) {
          await reserveStock({ ...line, locationId: input.locationId }, transaction);
        }
        const [layaway] = await sqlRepository.statementInsertPosLayaways({
            id: layawayId, customerId: input.customerId, locationId: input.locationId,
            totalAmount: (totalCents / 100).toFixed(2), actorId: actor.id
          },
          transaction);
        for (const line of input.lines) {
          const lineTotalCents = Math.round(Number(line.quantity) * Math.round(Number(line.unitPrice) * 100));
          await sqlRepository.statementInsertPosLayawayLines({
                id: randomUUID(), layawayId, ...line,
                lineTotal: (lineTotalCents / 100).toFixed(2)
              }, transaction);
        }
        for (const item of input.schedule) {
          await sqlRepository.statementInsertPosLayawaySchedules({ id: randomUUID(), layawayId, ...item }, transaction);
        }
        return layaway;
      });
    },

    async recordLayawayPayment(layawayId, input, actor, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const layaway = await getLayaway(layawayId, transaction, true);
        await assertLocationBranchAccess(layaway.locationId, branchIds, transaction);
        if (['collected', 'cancelled'].includes(layaway.status)) {
          throw new AppError(409, 'LAYAWAY_NOT_PAYABLE', 'Layaway ini tidak lagi menerima pembayaran');
        }
        const currentPaidCents = Math.round(Number(layaway.paidAmount) * 100);
        const amountCents = Math.round(Number(input.amount) * 100);
        const totalCents = Math.round(Number(layaway.totalAmount) * 100);
        if (currentPaidCents + amountCents > totalCents) {
          throw new AppError(400, 'PAYMENT_EXCEEDS_BALANCE', 'Pembayaran melebihi sisa saldo layaway');
        }
        await sqlRepository.statementInsertPosLayawayPayments({
              id: randomUUID(), layawayId, amount: (amountCents / 100).toFixed(2),
              paymentMethod: input.paymentMethod, reference: input.reference || null, actorId: actor.id
            }, transaction);
        let remainingCents = amountCents;
        const schedules = await sqlRepository.amount({ layawayId },
          transaction);
        for (const item of schedules) {
          if (remainingCents <= 0) break;
          const dueCents = Math.round((Number(item.amount) - Number(item.paidAmount)) * 100);
          const appliedCents = Math.min(dueCents, remainingCents);
          if (appliedCents <= 0) continue;
          const paidCents = Math.round(Number(item.paidAmount) * 100) + appliedCents;
          const scheduleCents = Math.round(Number(item.amount) * 100);
          await sqlRepository.statementUpdatePosLayawaySchedules({
                scheduleId: item.id,
                paidAmount: (paidCents / 100).toFixed(2),
                status: paidCents === scheduleCents ? 'paid' : 'partial'
              }, transaction);
          remainingCents -= appliedCents;
        }
        const paidAmount = ((currentPaidCents + amountCents) / 100).toFixed(2);
        const status = currentPaidCents + amountCents === totalCents ? 'ready_for_pickup' : 'active';
        const [updated] = await sqlRepository.paidAmount({ layawayId, paidAmount, status },
          transaction);
        return updated;
      });
    },

    async updateLayawayStatus(layawayId, status, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const layaway = await getLayaway(layawayId, transaction, true);
        await assertLocationBranchAccess(layaway.locationId, branchIds, transaction);
        if (!['active', 'ready_for_pickup'].includes(layaway.status)) {
          throw new AppError(409, 'LAYAWAY_NOT_ACTIVE', 'Layaway sudah ditutup atau dibatalkan');
        }
        if (status === 'collected' && Number(layaway.paidAmount) !== Number(layaway.totalAmount)) {
          throw new AppError(409, 'LAYAWAY_BALANCE_DUE', 'Pelunasan diperlukan sebelum barang diambil');
        }
        const lines = await sqlRepository.updateLayawayStatus({ layawayId },
          transaction);
        for (const line of lines) {
          await releaseStock({
            productId: line.productId,
            locationId: layaway.locationId,
            quantity: line.quantity,
            consume: status === 'collected'
          }, transaction);
        }
        const [updated] = await sqlRepository.statementUpdatePosLayaways({ layawayId, status },
          transaction);
        return updated;
      });
    },

    async listSpecialOrders() {
      return sqlRepository.listSpecialOrders();
    },

    async createSpecialOrder(input, actor) {
      if (input.customerId) await assertActive('customers', input.customerId, 'customer');
      await assertActive('products', input.productId, 'product');
      await assertActive('vendors', input.vendorId, 'vendor');
      const [order] = await sqlRepository.createSpecialOrder({
          id: randomUUID(), ...input, customerId: input.customerId || null,
          quotedPrice: input.quotedPrice ?? null, expectedAt: input.expectedAt || null,
          notes: input.notes || null, actorId: actor.id
        });
      return order;
    },

    async updateSpecialOrder(orderId, input, actor) {
      const [order] = await sqlRepository.updateSpecialOrder({
          orderId, actorId: actor.id, status: input.status ?? null,
          hasQuotedPrice: Object.hasOwn(input, 'quotedPrice'),
          quotedPrice: input.quotedPrice ?? null,
          hasExpectedAt: Object.hasOwn(input, 'expectedAt'),
          expectedAt: input.expectedAt ?? null,
          hasNotes: Object.hasOwn(input, 'notes'),
          notes: input.notes ?? null
        });
      if (!order) throw new AppError(404, 'SPECIAL_ORDER_NOT_FOUND', 'Pesanan khusus tidak ditemukan');
      return order;
    }
  };
}

export const posServiceOrderService = createPosServiceOrderService();
