import { AppError } from '../utils/errors.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { SupplierCostApprovalDataRepository } from '../repositories/supplier-cost-approval-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new SupplierCostApprovalDataRepository();

const significantChangePercent = 10;

function costChangePercent(current, proposed) {
  if (current === 0) return proposed === 0 ? 0 : Infinity;
  return Math.abs((proposed - current) / current) * 100;
}

export function createSupplierCostApprovalService({
  db,
  rawMaterialModel = SupplierCostApprovalDataRepository.models.RawMaterial,
  requestModel = SupplierCostApprovalDataRepository.models.SupplierCostChangeRequest,
  vendorModel = SupplierCostApprovalDataRepository.models.Vendor
} = {}) {
  const transactionManager = new TransactionManager(db);
  return {
    async list(status) {
      return dataRepository.listSupplierCostChangeRequestFindAll(requestModel, status, rawMaterialModel, vendorModel);
    },

    async request(rawMaterialId, input, actorId) {
      return transactionManager.run(async (transaction) => {
        const material = await dataRepository.requestRawMaterialFindByPk(rawMaterialModel, rawMaterialId, transaction);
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

        const existing = await dataRepository.requestSupplierCostChangeRequestFindOne(requestModel, rawMaterialId, transaction);
        if (existing) throw new AppError(409, 'PENDING_COST_CHANGE_EXISTS', 'Sudah ada pengajuan harga yang menunggu persetujuan');

        return dataRepository.requestSupplierCostChangeRequestCreate(requestModel, rawMaterialId, material, currentUnitCost, proposedUnitCost, changePercent, input, actorId, transaction);
      });
    },

    async review(id, input, reviewerId) {
      return transactionManager.run(async (transaction) => {
        const request = await dataRepository.reviewSupplierCostChangeRequestFindByPk(requestModel, id, transaction);
        if (!request) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Pengajuan perubahan harga tidak ditemukan');
        if (request.status !== 'pending') {
          throw new AppError(409, 'COST_CHANGE_ALREADY_REVIEWED', 'Pengajuan perubahan harga sudah diproses');
        }
        if (request.requestedBy === reviewerId) {
          throw new AppError(403, 'SELF_APPROVAL_NOT_ALLOWED', 'Pengaju tidak dapat menyetujui pengajuannya sendiri');
        }

        if (input.decision === 'approved') {
          const material = await dataRepository.reviewRawMaterialFindByPk2(rawMaterialModel, request, transaction);
          if (!material) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Bahan baku tidak ditemukan');
          if (
            Number(material.unitCost) !== Number(request.currentUnitCost) ||
            material.preferredVendorId !== request.vendorId
          ) {
            throw new AppError(409, 'COST_CHANGE_STALE', 'Harga atau supplier bahan baku berubah sejak pengajuan dibuat; ajukan perubahan baru');
          }
          await records.update(material, { unitCost: request.proposedUnitCost }, { transaction });
        }

        await records.update(request, {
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
