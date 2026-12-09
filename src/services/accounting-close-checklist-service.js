import { randomUUID } from 'node:crypto';
import { UniqueConstraintError } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  AccountingCloseChecklist,
  AccountingCloseChecklistTask,
  User
} from '../config/models.js';
import { AppError } from '../utils/errors.js';

const DEFAULT_TASKS = [
  ['cash-bank', 'Rekonsiliasi kas dan bank'],
  ['receivables-payables', 'Rekonsiliasi piutang dan utang'],
  ['inventory-cogs', 'Tinjau persediaan dan HPP'],
  ['depreciation', 'Posting penyusutan aset tetap'],
  ['journal-review', 'Tinjau jurnal dan transaksi belum diposting'],
  ['tax-accounts', 'Rekonsiliasi akun pajak'],
  ['financial-statements', 'Tinjau laporan keuangan periode']
];

const taskIncludes = [
  { model: User, as: 'owner', attributes: ['id', 'name'] },
  { model: User, as: 'completedByUser', attributes: ['id', 'name'] },
  { model: User, as: 'reviewedByUser', attributes: ['id', 'name'] }
];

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
  db = sequelize,
  checklistModel = AccountingCloseChecklist,
  taskModel = AccountingCloseChecklistTask
} = {}) {
  async function getChecklist(checklistId, transaction) {
    const checklist = await checklistModel.findByPk(checklistId, { transaction });
    if (!checklist) throw new AppError(404, 'ACCOUNTING_CLOSE_CHECKLIST_NOT_FOUND', 'Checklist tutup buku tidak ditemukan');
    const tasks = await taskModel.findAll({
      where: { checklistId },
      include: taskIncludes,
      order: [['position', 'ASC']],
      transaction
    });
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
    const checklist = await checklistModel.findByPk(checklistId, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!checklist) throw new AppError(404, 'ACCOUNTING_CLOSE_CHECKLIST_NOT_FOUND', 'Checklist tutup buku tidak ditemukan');
    const tasks = await taskModel.findAll({
      where: { checklistId },
      attributes: ['status'],
      raw: true,
      transaction
    });
    const status = tasks.length > 0 && tasks.every((task) => task.status === 'approved')
      ? 'ready'
      : 'open';
    await checklist.update({ status }, { transaction });
  }

  return {
    async getByRange({ startDate, endDate }) {
      const checklist = await checklistModel.findOne({ where: { startDate, endDate } });
      return checklist ? getChecklist(checklist.id) : null;
    },

    async create({ startDate, endDate }, userId) {
      try {
        const checklistId = await db.transaction(async (transaction) => {
          const existing = await checklistModel.findOne({
            where: { startDate, endDate },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (existing) return existing.id;
          const checklist = await checklistModel.create({
            id: randomUUID(),
            startDate,
            endDate,
            createdBy: userId
          }, { transaction });
          await taskModel.bulkCreate(DEFAULT_TASKS.map(([taskCode, title], index) => ({
            id: randomUUID(),
            checklistId: checklist.id,
            taskCode,
            title,
            position: index + 1,
            status: 'pending'
          })), { transaction });
          return checklist.id;
        });
        return getChecklist(checklistId);
      } catch (error) {
        if (error instanceof UniqueConstraintError) {
          const existing = await checklistModel.findOne({ where: { startDate, endDate } });
          if (existing) return getChecklist(existing.id);
        }
        throw error;
      }
    },

    async completeTask(checklistId, taskId, { note }, userId) {
      await db.transaction(async (transaction) => {
        const task = await taskModel.findOne({
          where: { id: taskId, checklistId },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!task) throw new AppError(404, 'ACCOUNTING_CLOSE_TASK_NOT_FOUND', 'Tugas checklist tidak ditemukan');
        if (!['pending', 'rejected'].includes(task.status)) {
          throw new AppError(409, 'ACCOUNTING_CLOSE_TASK_NOT_COMPLETABLE', 'Tugas hanya dapat diselesaikan saat menunggu atau setelah ditolak');
        }
        await task.update({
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
      await db.transaction(async (transaction) => {
        const task = await taskModel.findOne({
          where: { id: taskId, checklistId },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!task) throw new AppError(404, 'ACCOUNTING_CLOSE_TASK_NOT_FOUND', 'Tugas checklist tidak ditemukan');
        if (task.status !== 'completed') {
          throw new AppError(409, 'ACCOUNTING_CLOSE_TASK_NOT_REVIEWABLE', 'Tugas harus diselesaikan sebelum ditinjau');
        }
        if (task.completedBy === reviewerId) {
          throw new AppError(409, 'ACCOUNTING_CLOSE_SELF_REVIEW', 'Pengguna yang menyelesaikan tugas tidak dapat meninjau tugas yang sama');
        }
        await task.update({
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
