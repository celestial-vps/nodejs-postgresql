import { createHash, randomUUID } from 'node:crypto';
import { Op, UniqueConstraintError } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  Product,
  PurchaseOrder,
  PurchaseOrderLine,
  RawMaterial,
  SupplierPortalResponse,
  User,
  Vendor
} from '../config/models.js';
import { AppError } from '../utils/errors.js';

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
  db = sequelize,
  vendorModel = Vendor,
  userModel = User,
  purchaseOrderModel = PurchaseOrder,
  purchaseOrderLineModel = PurchaseOrderLine,
  responseModel = SupplierPortalResponse,
  idGenerator = randomUUID,
  clock = () => new Date()
} = {}) {
  async function getSupplier(userId, transaction, lock = false) {
    const vendor = await vendorModel.findOne({
      where: { portalUserId: userId, active: true },
      transaction,
      ...(lock ? { lock: transaction.LOCK.UPDATE } : {})
    });
    if (!vendor) throw new AppError(403, 'SUPPLIER_PORTAL_NOT_LINKED', 'Akun supplier belum ditautkan ke vendor aktif');
    return vendor;
  }

  const orderIncludes = [{
    model: PurchaseOrderLine,
    as: 'items',
    include: [
      { model: Product, as: 'product', attributes: ['id', 'sku', 'name', 'unit'], required: false },
      { model: RawMaterial, as: 'rawMaterial', attributes: ['id', 'sku', 'name', 'unit'], required: false }
    ]
  }, { model: responseModel, as: 'supplierResponse', required: false }];

  return {
    async linkAccount(vendorId, userId) {
      return db.transaction(async (transaction) => {
        const vendor = await vendorModel.findByPk(vendorId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!vendor) throw new AppError(404, 'VENDOR_NOT_FOUND', 'Vendor tidak ditemukan');
        if (userId) {
          const user = await userModel.findByPk(userId, {
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (!user || !user.active || user.role !== 'supplier') {
            throw new AppError(400, 'INVALID_SUPPLIER_ACCOUNT', 'Pilih akun pengguna aktif dengan role supplier');
          }
          const linked = await vendorModel.findOne({
            where: { portalUserId: userId, id: { [Op.ne]: vendorId } },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (linked) throw new AppError(409, 'SUPPLIER_ACCOUNT_ALREADY_LINKED', 'Akun supplier sudah ditautkan ke vendor lain');
        }
        await vendor.update({ portalUserId: userId }, { transaction });
        return asPlain(vendor);
      });
    },

    async listPurchaseOrders(userId, { page = 1, limit = 20 } = {}) {
      const vendor = await getSupplier(userId);
      const result = await purchaseOrderModel.findAndCountAll({
        where: {
          vendorId: vendor.id,
          status: { [Op.in]: ['ordered', 'partially_received', 'received'] }
        },
        include: orderIncludes,
        order: [['orderDate', 'DESC'], ['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return {
        data: result.rows.map(asPlain),
        pagination: { page, limit, total: result.count }
      };
    },

    async respond({ userId, purchaseOrderId, input, idempotencyKey }) {
      const requestHash = requestFingerprint(purchaseOrderId, input);
      try {
        return await db.transaction(async (transaction) => {
          const duplicate = await responseModel.findOne({
            where: { idempotencyKey },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (duplicate) {
            if (duplicate.requestHash !== requestHash || duplicate.supplierUserId !== userId) {
              throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Kunci idempotensi sudah digunakan untuk respons lain');
            }
            return asPlain(duplicate);
          }

          const vendor = await getSupplier(userId, transaction, true);
          const order = await purchaseOrderModel.findByPk(purchaseOrderId, {
            include: [{ model: purchaseOrderLineModel, as: 'items' }],
            transaction,
            lock: { level: transaction.LOCK.UPDATE, of: purchaseOrderModel }
          });
          if (!order || order.vendorId !== vendor.id) {
            throw new AppError(404, 'PURCHASE_ORDER_NOT_FOUND', 'PO tidak ditemukan untuk akun supplier ini');
          }
          if (!['ordered', 'partially_received'].includes(order.status)) {
            throw new AppError(409, 'PURCHASE_ORDER_NOT_RESPONDABLE', 'Hanya PO yang sudah dikirim dan belum selesai yang dapat direspons');
          }
          if (input.expectedArrivalDate && input.expectedArrivalDate < today()) {
            throw new AppError(400, 'INVALID_ARRIVAL_DATE', 'Jadwal kedatangan tidak boleh berada di masa lalu');
          }
          if (await responseModel.findOne({ where: { purchaseOrderId }, transaction })) {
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

          const response = await responseModel.create({
            id: idGenerator(),
            purchaseOrderId,
            vendorId: vendor.id,
            supplierUserId: userId,
            status: input.status,
            expectedArrivalDate: input.status === 'accepted' ? input.expectedArrivalDate ?? null : null,
            asnNumber: input.status === 'accepted' ? input.asnNumber ?? null : null,
            asnItems: input.status === 'accepted' ? lines : [],
            note: input.note ?? null,
            idempotencyKey,
            requestHash,
            respondedAt: clock()
          }, { transaction });
          return asPlain(response);
        });
      } catch (error) {
        if (error instanceof UniqueConstraintError) {
          const duplicate = await responseModel.findOne({ where: { idempotencyKey } });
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
