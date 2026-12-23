import { createHash, randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { SupplierPortalDataRepository } from '../repositories/supplier-portal-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new SupplierPortalDataRepository();

const asPlain = (value) => value?.get ? value.get({ plain: true }) : value;
const canonicalize = (value) => Array.isArray(value)
  ? value.map(canonicalize)
  : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]))
    : value;
const requestFingerprint = (purchaseOrderId, input) => createHash('sha256')
  .update(JSON.stringify(canonicalize({ purchaseOrderId, input })))
  .digest('hex');
const today = () => new Date().toISOString().slice(0, 10);

export function createSupplierPortalService({
  db,
  vendorModel = SupplierPortalDataRepository.models.Vendor,
  userModel = SupplierPortalDataRepository.models.User,
  purchaseOrderModel = SupplierPortalDataRepository.models.PurchaseOrder,
  purchaseOrderLineModel = SupplierPortalDataRepository.models.PurchaseOrderLine,
  responseModel = SupplierPortalDataRepository.models.SupplierPortalResponse,
  idGenerator = randomUUID,
  clock = () => new Date()
} = {}) {
  async function getSupplier(userId, transaction, lock = false) {
    const vendor = await dataRepository.getSupplierVendorFindOne(vendorModel, userId, transaction, lock);
    if (!vendor) throw new AppError(403, 'SUPPLIER_PORTAL_NOT_LINKED', 'Akun supplier belum ditautkan ke vendor aktif');
    return vendor;
  }

  const orderIncludes = dataRepository.createSupplierPortalServiceCondition(responseModel);

  return {
    async linkAccount(vendorId, userId) {
      return new TransactionManager(db).run(async (transaction) => {
        const vendor = await dataRepository.linkAccountVendorFindByPk(vendorModel, vendorId, transaction);
        if (!vendor) throw new AppError(404, 'VENDOR_NOT_FOUND', 'Vendor tidak ditemukan');
        if (userId) {
          const user = await dataRepository.linkAccountUserFindByPk(userModel, userId, transaction);
          if (!user || !user.active || user.role !== 'supplier') {
            throw new AppError(400, 'INVALID_SUPPLIER_ACCOUNT', 'Pilih akun pengguna aktif dengan role supplier');
          }
          const linked = await dataRepository.linkAccountVendorFindOne(vendorModel, userId, vendorId, transaction);
          if (linked) throw new AppError(409, 'SUPPLIER_ACCOUNT_ALREADY_LINKED', 'Akun supplier sudah ditautkan ke vendor lain');
        }
        await records.update(vendor, { portalUserId: userId }, { transaction });
        return asPlain(vendor);
      });
    },

    async listPurchaseOrders(userId, { page = 1, limit = 20 } = {}) {
      const vendor = await getSupplier(userId);
      const result = await dataRepository.listPurchaseOrdersPurchaseOrderFindAndCountAll(purchaseOrderModel, vendor, orderIncludes, limit, page);
      return {
        data: result.rows.map(asPlain),
        pagination: { page, limit, total: result.count }
      };
    },

    async respond({ userId, purchaseOrderId, input, idempotencyKey }) {
      const requestHash = requestFingerprint(purchaseOrderId, input);
      try {
        return await new TransactionManager(db).run(async (transaction) => {
          const duplicate = await dataRepository.respondSupplierPortalResponseFindOne2(responseModel, idempotencyKey, transaction);
          if (duplicate) {
            if (duplicate.requestHash !== requestHash || duplicate.supplierUserId !== userId) {
              throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Kunci idempotensi sudah digunakan untuk respons lain');
            }
            return asPlain(duplicate);
          }

          const vendor = await getSupplier(userId, transaction, true);
          const order = await dataRepository.respondPurchaseOrderFindByPk(purchaseOrderModel, purchaseOrderId, purchaseOrderLineModel, transaction);
          if (!order || order.vendorId !== vendor.id) {
            throw new AppError(404, 'PURCHASE_ORDER_NOT_FOUND', 'PO tidak ditemukan untuk akun supplier ini');
          }
          if (!['ordered', 'partially_received'].includes(order.status)) {
            throw new AppError(409, 'PURCHASE_ORDER_NOT_RESPONDABLE', 'Hanya PO yang sudah dikirim dan belum selesai yang dapat direspons');
          }
          if (input.expectedArrivalDate && input.expectedArrivalDate < today()) {
            throw new AppError(400, 'INVALID_ARRIVAL_DATE', 'Jadwal kedatangan tidak boleh berada di masa lalu');
          }
          if (await dataRepository.respondSupplierPortalResponseFindOne3(responseModel, purchaseOrderId, transaction)) {
            throw new AppError(409, 'PURCHASE_ORDER_ALREADY_RESPONDED', 'PO ini sudah memiliki respons supplier');
          }

          const lines = input.asnItems ?? [];
          const orderLines = new Map(order.items.map((line) => [line.id, line]));
          for (const asnLine of lines) {
            const orderLine = orderLines.get(asnLine.purchaseOrderLineId);
            const quantity = Number(asnLine.quantity);
            const remaining = orderLine
              ? Number(orderLine.orderedQuantity) - Number(orderLine.receivedQuantity)
              : 0;
            if (!orderLine || !Number.isFinite(quantity) || quantity <= 0 ||
                quantity - remaining > 0.0005) {
              throw new AppError(400, 'INVALID_ASN_LINE', 'Baris ASN tidak cocok dengan sisa kuantitas PO');
            }
          }

          const response = await dataRepository.respondSupplierPortalResponseCreate(responseModel, idGenerator, purchaseOrderId, vendor, userId, input, lines, idempotencyKey, requestHash, clock, transaction);
          return asPlain(response);
        });
      } catch (error) {
        if (dataRepository.respondCondition(error)) {
          const duplicate = await dataRepository.respondSupplierPortalResponseFindOne(responseModel, idempotencyKey);
          if (duplicate && duplicate.requestHash === requestHash && duplicate.supplierUserId === userId) {
            return asPlain(duplicate);
          }
          throw new AppError(409, 'PURCHASE_ORDER_ALREADY_RESPONDED', 'Respons supplier duplikat atau PO telah direspons');
        }
        throw error;
      }
    }
  };
}

export const supplierPortalService = createSupplierPortalService();
