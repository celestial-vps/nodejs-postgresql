import { AppError } from '../utils/errors.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { AccountingCloseChecklistDataRepository } from '../repositories/accounting-close-checklist-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new AccountingCloseChecklistDataRepository();

const DEFAULT_TASKS = [
  ['cash-bank', 'Rekonsiliasi kas dan bank'],
  ['receivables-payables', 'Rekonsiliasi piutang dan utang'],
  ['inventory-cogs', 'Tinjau persediaan dan HPP'],
  ['depreciation', 'Posting penyusutan aset tetap'],
  ['journal-review', 'Tinjau jurnal dan transaksi belum diposting'],
  ['tax-accounts', 'Rekonsiliasi akun pajak'],
  ['financial-statements', 'Tinjau laporan keuangan periode']
];

const taskIncludes = dataRepository.moduleCondition();

function mapTask(task) {
  const row = task.get({ plain: true });
  return {
    id: row.id,
    taskCode: row.taskCode,
    title: row.title,
    position: row.position,
    status: row.status,
    ownerId: row.ownerId,
    ownerName: row.owner?.name ?? null,
    completedBy: row.completedBy,
    completedByName: row.completedByUser?.name ?? null,
    completedAt: row.completedAt,
    completionNote: row.completionNote,
    reviewedBy: row.reviewedBy,
    reviewedByName: row.reviewedByUser?.name ?? null,
    reviewedAt: row.reviewedAt,
    reviewNote: row.reviewNote
  };
}

export function createAccountingCloseChecklistService({
  db,
  checklistModel = AccountingCloseChecklistDataRepository.models.AccountingCloseChecklist,
  taskModel = AccountingCloseChecklistDataRepository.models.AccountingCloseChecklistTask
} = {}) {
  const transactionManager = new TransactionManager(db);
  async function getChecklist(checklistId, transaction) {
    const checklist = await dataRepository.getChecklistAccountingCloseChecklistFindByPk(checklistModel, checklistId, transaction);
    if (!checklist) throw new AppError(404, 'ACCOUNTING_CLOSE_CHECKLIST_NOT_FOUND', 'Checklist tutup buku tidak ditemukan');
    const tasks = await dataRepository.getChecklistAccountingCloseChecklistTaskFindAll(taskModel, checklistId, taskIncludes, transaction);
    const row = checklist.get({ plain: true });
    return {
      id: row.id,
      startDate: row.startDate,
      endDate: row.endDate,
      status: row.status,
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      tasks: tasks.map(mapTask)
    };
  }

  async function refreshChecklistStatus(checklistId, transaction) {
    const checklist = await dataRepository.refreshChecklistStatusAccountingCloseChecklistFindByPk(checklistModel, checklistId, transaction);
    if (!checklist) throw new AppError(404, 'ACCOUNTING_CLOSE_CHECKLIST_NOT_FOUND', 'Checklist tutup buku tidak ditemukan');
    const tasks = await dataRepository.refreshChecklistStatusAccountingCloseChecklistTaskFindAll(taskModel, checklistId, transaction);
    const status = tasks.length > 0 && tasks.every((task) => task.status === 'approved')
      ? 'ready'
      : 'open';
    await records.update(checklist, { status }, { transaction });
  }

  return {
    async getByRange({ startDate, endDate }) {
      const checklist = await dataRepository.getByRangeAccountingCloseChecklistFindOne(checklistModel, startDate, endDate);
      return checklist ? getChecklist(checklist.id) : null;
    },

    async create({ startDate, endDate }, userId) {
      try {
        const checklistId = await transactionManager.run(async (transaction) => {
          const existing = await dataRepository.createAccountingCloseChecklistFindOne2(checklistModel, startDate, endDate, transaction);
          if (existing) return existing.id;
          const checklist = await dataRepository.createAccountingCloseChecklistCreate(checklistModel, startDate, endDate, userId, transaction);
          await dataRepository.createAccountingCloseChecklistTaskBulkCreate(taskModel, DEFAULT_TASKS, checklist, transaction);
          return checklist.id;
        });
        return getChecklist(checklistId);
      } catch (error) {
        if (dataRepository.createCondition(error)) {
          const existing = await dataRepository.createAccountingCloseChecklistFindOne(checklistModel, startDate, endDate);
          if (existing) return getChecklist(existing.id);
        }
        throw error;
      }
    },

    async completeTask(checklistId, taskId, { note }, userId) {
      await transactionManager.run(async (transaction) => {
        const task = await dataRepository.completeTaskAccountingCloseChecklistTaskFindOne(taskModel, taskId, checklistId, transaction);
        if (!task) throw new AppError(404, 'ACCOUNTING_CLOSE_TASK_NOT_FOUND', 'Tugas checklist tidak ditemukan');
        if (!['pending', 'rejected'].includes(task.status)) {
          throw new AppError(409, 'ACCOUNTING_CLOSE_TASK_NOT_COMPLETABLE', 'Tugas hanya dapat diselesaikan saat menunggu atau setelah ditolak');
        }
        await records.update(task, {
          status: 'completed',
          ownerId: userId,
          completedBy: userId,
          completedAt: new Date(),
          completionNote: note?.trim() || null,
          reviewedBy: null,
          reviewedAt: null,
          reviewNote: null
        }, { transaction });
        await refreshChecklistStatus(checklistId, transaction);
      });
      return getChecklist(checklistId);
    },

    async reviewTask(checklistId, taskId, { decision, note }, reviewerId) {
      await transactionManager.run(async (transaction) => {
        const task = await dataRepository.reviewTaskAccountingCloseChecklistTaskFindOne2(taskModel, taskId, checklistId, transaction);
        if (!task) throw new AppError(404, 'ACCOUNTING_CLOSE_TASK_NOT_FOUND', 'Tugas checklist tidak ditemukan');
        if (task.status !== 'completed') {
          throw new AppError(409, 'ACCOUNTING_CLOSE_TASK_NOT_REVIEWABLE', 'Tugas harus diselesaikan sebelum ditinjau');
        }
        if (task.completedBy === reviewerId) {
          throw new AppError(409, 'ACCOUNTING_CLOSE_SELF_REVIEW', 'Pengguna yang menyelesaikan tugas tidak dapat meninjau tugas yang sama');
        }
        await records.update(task, {
          status: decision === 'approve' ? 'approved' : 'rejected',
          reviewedBy: reviewerId,
          reviewedAt: new Date(),
          reviewNote: note?.trim() || null
        }, { transaction });
        await refreshChecklistStatus(checklistId, transaction);
      });
      return getChecklist(checklistId);
    }
  };
}

export const accountingCloseChecklistService = createAccountingCloseChecklistService();
