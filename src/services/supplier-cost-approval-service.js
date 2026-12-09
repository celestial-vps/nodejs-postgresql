import { randomUUID } from 'node:crypto';
import { sequelize } from '../config/database.js';
import {
  RawMaterial,
  SupplierCostChangeRequest,
  Vendor
} from '../config/models.js';
import { AppError } from '../utils/errors.js';

const significantChangePercent = 10;

function costChangePercent(current, proposed) {
  if (current === 0) return proposed === 0 ? 0 : Infinity;
  return Math.abs((proposed - current) / current) * 100;
}

export function createSupplierCostApprovalService({
  db = sequelize,
  rawMaterialModel = RawMaterial,
  requestModel = SupplierCostChangeRequest,
  vendorModel = Vendor
} = {}) {
  return {
    async list(status) {
      return requestModel.findAll({
        where: status ? { status } : undefined,
        include: [
          { model: rawMaterialModel, as: 'rawMaterial', attributes: ['id', 'sku', 'name', 'unitCost'] },
          { model: vendorModel, as: 'vendor', attributes: ['id', 'name'] }
        ],
        order: [['createdAt', 'DESC']]
      });
    },

    async request(rawMaterialId, input, actorId) {
      return db.transaction(async (transaction) => {
        const material = await rawMaterialModel.findByPk(rawMaterialId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!material) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Bahan baku tidak ditemukan');
        if (!material.preferredVendorId) {
          throw new AppError(422, 'PREFERRED_VENDOR_REQUIRED', 'Pilih supplier utama sebelum mengajukan perubahan harga');
        }

        const currentUnitCost = Number(material.unitCost);
        const proposedUnitCost = Number(input.proposedUnitCost);
        const changePercent = costChangePercent(currentUnitCost, proposedUnitCost);
        if (changePercent < significantChangePercent) {
          throw new AppError(422, 'COST_CHANGE_NOT_SIGNIFICANT', 'Perubahan di bawah 10% dapat disimpan langsung');
        }

        const existing = await requestModel.findOne({
          where: { rawMaterialId, status: 'pending' },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (existing) throw new AppError(409, 'PENDING_COST_CHANGE_EXISTS', 'Sudah ada pengajuan harga yang menunggu persetujuan');

        return requestModel.create({
          id: randomUUID(),
          rawMaterialId,
          vendorId: material.preferredVendorId,
          currentUnitCost,
          proposedUnitCost,
          changePercent: Number.isFinite(changePercent) ? changePercent : 99999.9999,
          reason: input.reason.trim(),
          requestedBy: actorId,
          status: 'pending'
        }, { transaction });
      });
    },

    async review(id, input, reviewerId) {
      return db.transaction(async (transaction) => {
        const request = await requestModel.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!request) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Pengajuan perubahan harga tidak ditemukan');
        if (request.status !== 'pending') {
          throw new AppError(409, 'COST_CHANGE_ALREADY_REVIEWED', 'Pengajuan perubahan harga sudah diproses');
        }
        if (request.requestedBy === reviewerId) {
          throw new AppError(403, 'SELF_APPROVAL_NOT_ALLOWED', 'Pengaju tidak dapat menyetujui pengajuannya sendiri');
        }

        if (input.decision === 'approved') {
          const material = await rawMaterialModel.findByPk(request.rawMaterialId, {
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (!material) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Bahan baku tidak ditemukan');
          if (
            Number(material.unitCost) !== Number(request.currentUnitCost) ||
            material.preferredVendorId !== request.vendorId
          ) {
            throw new AppError(409, 'COST_CHANGE_STALE', 'Harga atau supplier bahan baku berubah sejak pengajuan dibuat; ajukan perubahan baru');
          }
          await material.update({ unitCost: request.proposedUnitCost }, { transaction });
        }

        await request.update({
          status: input.decision,
          reviewedBy: reviewerId,
          reviewNote: input.reviewNote?.trim() || null,
          reviewedAt: new Date()
        }, { transaction });
        return request;
      });
    }
  };
}

export const supplierCostApprovalService = createSupplierCostApprovalService();
