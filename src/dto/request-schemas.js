import Joi from 'joi';

const text = (max) => Joi.string().trim().min(1).max(max)
  .pattern(/^[^\u0000-\u001f\u007f]+$/);

const decimalString = ({ maximum = 99999999.99 } = {}) => Joi.any().custom((value, helpers) => {
  if (typeof value !== 'string' && typeof value !== 'number') return helpers.error('any.invalid');
  const normalized = String(value);
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(normalized) || Number(normalized) > maximum) {
    return helpers.error('any.invalid');
  }
  return normalized;
}).messages({ 'any.invalid': 'must be a non-negative amount with at most two decimals' });
const positiveAmount = decimalString().custom((value, helpers) =>
  Number(value) > 0 ? value : helpers.error('number.positive')
);
const quantityString = Joi.any().custom((value, helpers) => {
  if ((typeof value !== 'string' && typeof value !== 'number') || !/^\d{1,9}(\.\d{1,3})?$/.test(String(value)) || Number(value) <= 0) {
    return helpers.error('any.invalid');
  }
  return String(value);
}).messages({ 'any.invalid': 'must be a positive quantity with at most three decimals' });
const optionalText = (max) => text(max).allow(null);
const phoneNumber = Joi.string().trim().pattern(/^\+[1-9]\d{7,14}$/)
  .messages({ 'string.pattern.base': '"phone" must use international format, e.g. +6281234567890' });
const isoDate = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).custom((value, helpers) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value
    ? helpers.error('date.iso')
    : value;
});

const uuid = Joi.string().guid({
  version: ['uuidv1', 'uuidv2', 'uuidv3', 'uuidv4', 'uuidv5']
});
const roleCode = Joi.string().trim().lowercase().pattern(/^[a-z][a-z0-9_-]{1,49}$/);

export const requestSchemas = {
  login: Joi.object({
    email: Joi.string().trim().lowercase().email().max(254).required(),
    password: Joi.string().min(1).max(200).required()
  }),
  loginMfa: Joi.object({
    challengeToken: Joi.string().min(40).max(2000).required(),
    code: Joi.string().pattern(/^(?:\d{6}|[A-Fa-f0-9]{6}(?:-[A-Fa-f0-9]{6}){3})$/).required()
  }),
  mfaEnrollmentStart: Joi.object({
    password: Joi.string().min(1).max(200).required()
  }),
  mfaCode: Joi.object({
    code: Joi.string().pattern(/^\d{6}$/).required()
  }),
  mfaRecoveryCodes: Joi.object({
    password: Joi.string().min(1).max(200).required(),
    code: Joi.string().pattern(/^(?:\d{6}|[A-Fa-f0-9]{6}(?:-[A-Fa-f0-9]{6}){3})$/).required()
  }),
  mfaDisable: Joi.object({
    password: Joi.string().min(1).max(200).required(),
    code: Joi.string().pattern(/^\d{6}$/).required()
  }),

  refresh: Joi.object({
    refreshToken: Joi.string().min(40).max(200).required()
  }),

  userRegister: Joi.object({
    name: text(120).required(),
    email: Joi.string().trim().lowercase().email().max(254).required(),
    password: Joi.string().min(12).max(200).required()
  }),

  userCreate: Joi.object({
    name: text(120).required(),
    email: Joi.string().trim().lowercase().email().max(254).required(),
    password: Joi.string().min(12).max(200).required(),
    phone: phoneNumber.allow(null),
    employeeCode: optionalText(40).allow(null),
    territory: optionalText(160).allow(null),
    commissionRate: decimalString({ maximum: 100 }).allow(null),
    role: roleCode.required(),
    active: Joi.boolean().default(true)
  }),

  userUpdate: Joi.object({
    name: text(120),
    email: Joi.string().trim().lowercase().email().max(254),
    phone: phoneNumber.allow(null),
    employeeCode: optionalText(40).allow(null),
    territory: optionalText(160).allow(null),
    commissionRate: decimalString({ maximum: 100 }).allow(null),
    role: roleCode,
    active: Joi.boolean()
  }).min(1),
  userList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    search: Joi.string().trim().max(120).allow('').default(''),
    role: roleCode.optional(),
    sortBy: Joi.string().valid('name', 'email', 'role', 'phone', 'createdAt').default('name'),
    sortOrder: Joi.string().lowercase().valid('asc', 'desc').default('asc')
  }),
  resourceList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    search: Joi.string().trim().max(120).allow('').default(''),
    activeOnly: Joi.boolean().default(false),
    includeInactive: Joi.boolean().default(false),
    sortBy: Joi.string().valid(
      'name', 'sku', 'category', 'salePrice', 'stock', 'createdAt', 'updatedAt',
      'customerCode', 'customerType', 'companyName', 'salesmanName', 'occurredAt',
      'total', 'purchaseDate', 'invoiceNumber', 'reason', 'itemName', 'unitCost',
      'purchaseCost', 'assetTag', 'status', 'active', 'role', 'phone', 'email',
      'employeeCode', 'territory', 'quantity', 'totalCost', 'totalValue'
    ).optional(),
    sortOrder: Joi.string().lowercase().valid('asc', 'desc').default('asc')
  }),
  inventoryList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    search: Joi.string().trim().max(120).allow('').default(''),
    locationId: uuid.optional(),
    warehouseId: uuid.optional(),
    itemId: uuid.optional(),
    days: Joi.number().integer().min(1).max(365).default(30)
  }),
  inventoryReorderSettingQuery: Joi.object({
    warehouseId: uuid.required(),
    itemType: Joi.string().valid('product', 'raw-material').required(),
    itemId: uuid.required()
  }),
  inventoryReorderSetting: Joi.object({
    warehouseId: uuid.required(),
    itemType: Joi.string().valid('product', 'raw-material').required(),
    itemId: uuid.required(),
    reorderPoint: Joi.number().min(0).max(999999999.999).precision(3).required(),
    reorderQuantity: Joi.number().min(0).max(999999999.999).precision(3).required()
  }).custom((value, helpers) => value.reorderQuantity >= value.reorderPoint
    ? value
    : helpers.error('any.invalid'))
    .messages({ 'any.invalid': 'reorderQuantity must be greater than or equal to reorderPoint' }),
  inventoryApprovalList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string().valid('pending', 'approved', 'rejected', 'all').default('pending')
  }),
  inventoryApprovalDecision: Joi.object({
    decisionNote: Joi.string().trim().max(500).allow(null, '')
  }),
  inventoryApprovalRejection: Joi.object({
    decisionNote: Joi.string().trim().min(3).max(500)
      .pattern(/^[^\u0000-\u001f\u007f]+$/).required()
  }),
  inventoryReportQuery: Joi.object({
    from: isoDate.required(),
    to: isoDate.required(),
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    search: Joi.string().trim().max(120).allow('').default(''),
    warehouseId: uuid.optional(),
    deadStockDays: Joi.number().integer().min(30).max(3650).default(90)
  }).custom((value, helpers) => value.from > value.to
    ? helpers.error('date.range')
    : value
  ).messages({ 'date.range': '"from" must be on or before "to"' }),
  inventoryForecastQuery: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    search: Joi.string().trim().max(120).allow('').default(''),
    warehouseId: uuid.optional(),
    periodDays: Joi.number().integer().min(7).max(365).default(90),
    leadTimeDays: Joi.number().integer().min(0).max(365).default(14),
    safetyDays: Joi.number().integer().min(0).max(365).default(7)
  }),
  inventoryReservationList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string().valid('all', 'reserved', 'backordered', 'released', 'checkout', 'fulfilled').default('all')
  }),
  inventoryReservationCreate: Joi.object({
    itemType: Joi.string().valid('product', 'raw-material').required(),
    itemId: uuid.required(),
    locationId: uuid.required(),
    quantity: quantityString.required(),
    serialNumbers: Joi.array().items(text(160)).unique().max(10000).default([]),
    reference: optionalText(120)
  }),
  inventoryPosReservationCreate: Joi.object({
    productId: uuid.required(),
    quantity: Joi.number().integer().min(1).max(100000).required(),
    warehouseId: uuid.required(),
    serialNumbers: Joi.array().items(text(160)).unique().max(10000).default([])
  }),
  inventoryPosReservationList: Joi.object({
    warehouseId: uuid.optional()
  }),
  inventoryTransferOrderList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string().valid('all', 'pending_approval', 'approved', 'rejected', 'dispatched', 'received', 'cancelled').default('all')
  }),
  inventoryBinList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    warehouseId: uuid.optional()
  }),
  inventoryBinCreate: Joi.object({
    warehouseId: uuid.required(),
    parentLocationId: uuid.optional(),
    code: Joi.string().trim().uppercase().pattern(/^[A-Z0-9_-]{2,40}$/).required(),
    name: text(160).required()
  }),
  inventoryPutawayList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string().valid('all', 'pending', 'completed', 'cancelled').default('all')
  }),
  inventoryPutawayCreate: Joi.object({
    itemType: Joi.string().valid('product', 'raw-material').required(),
    itemId: uuid.required(),
    fromLocationId: uuid.required(),
    binLocationId: uuid.required(),
    quantity: quantityString.required(),
    reference: optionalText(120)
  }),
  inventorySupplierScorecardQuery: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    search: Joi.string().trim().max(120).allow('').default(''),
    days: Joi.number().integer().min(30).max(365).default(90)
  }),
  inventoryAuditQuery: Joi.object({
    from: isoDate.required(),
    to: isoDate.required(),
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    search: Joi.string().trim().max(120).allow('').default(''),
    eventType: Joi.string().valid('all', 'adjustment', 'stocktake', 'writeoff', 'transfer', 'receipt').default('all')
  }).custom((value, helpers) => value.from > value.to
    ? helpers.error('date.range')
    : value
  ).messages({ 'date.range': '"from" must be on or before "to"' }),
  inventoryWarehouseCreate: Joi.object({
    code: Joi.string().trim().uppercase().pattern(/^[A-Z0-9_-]{2,40}$/).required(),
    name: text(160).required(),
    locationName: text(160).optional()
  }),
  inventoryLocationCreate: Joi.object({
    code: Joi.string().trim().uppercase().pattern(/^[A-Z0-9_-]{2,40}$/).required(),
    name: text(160).required()
  }),
  inventoryReceipt: Joi.object({
    locationId: uuid.optional(),
    reference: optionalText(120),
    notes: Joi.string().trim().max(500).allow(null),
    occurredAt: Joi.date().iso().optional(),
    lines: Joi.array().items(Joi.object({
      itemType: Joi.string().valid('product', 'raw-material').required(),
      itemId: uuid.required(),
      quantity: quantityString.required(),
      unitCost: decimalString().required(),
      lotNumber: optionalText(100),
      expiryDate: isoDate.optional(),
      serialNumbers: Joi.array().items(text(160)).unique().max(10000).default([])
    })).min(1).max(100).required()
  }),
  inventoryAdjustment: Joi.object({
    locationId: uuid.required(),
    itemType: Joi.string().valid('product', 'raw-material').required(),
    itemId: uuid.required(),
    direction: Joi.string().valid('in', 'out').required(),
    quantity: quantityString.required(),
    unitCost: decimalString().optional(),
    lotNumber: optionalText(100),
    expiryDate: isoDate.optional(),
    serialNumbers: Joi.array().items(text(160)).unique().max(10000).default([]),
    reference: optionalText(120),
    reason: text(500).required(),
    occurredAt: Joi.date().iso().optional()
  }),
  inventoryTransfer: Joi.object({
    fromLocationId: uuid.required(),
    toLocationId: uuid.required(),
    reference: optionalText(120),
    notes: Joi.string().trim().max(500).allow(null),
    lines: Joi.array().items(Joi.object({
      itemType: Joi.string().valid('product', 'raw-material').required(),
      itemId: uuid.required(),
      quantity: quantityString.required(),
      serialNumbers: Joi.array().items(text(160)).unique().max(10000).default([])
    })).min(1).max(100).required()
  }),
  inventoryTrackingUpdate: Joi.object({
    trackingMode: Joi.string().valid('none', 'batch_expiry', 'serial_number').required()
  }),
  inventoryItemParams: Joi.object({
    itemType: Joi.string().valid('product', 'raw-material').required(),
    id: uuid.required()
  }),
  inventoryStocktakeCreate: Joi.object({
    locationId: uuid.required(),
    cycleCountTaskId: uuid.optional(),
    countDate: isoDate.required(),
    notes: Joi.string().trim().max(500).allow(null),
    lines: Joi.array().items(Joi.object({
      itemType: Joi.string().valid('product', 'raw-material').required(),
      itemId: uuid.required(),
      countedQuantity: Joi.number().min(0).max(999999999.999).precision(3).required(),
      serialNumbers: Joi.array().items(text(160)).unique().max(10000).default([]),
      lotNumber: optionalText(100),
      expiryDate: isoDate.optional()
    })).min(1).max(1000).required()
  }),
  inventoryWorkflowList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string().valid(
      'all', 'draft', 'ordered', 'partially_received', 'received', 'cancelled',
      'submitted', 'shipped', 'accepted', 'rejected', 'credited',
      'due', 'in_progress', 'completed', 'pending', 'picking', 'packed', 'delivered'
    ).default('all'),
    search: Joi.string().trim().max(120).allow('').default(''),
    type: Joi.string().valid('all', 'lot', 'serial').default('all')
  }),
  inventoryPurchaseOrderCreate: Joi.object({
    vendorId: uuid.required(),
    warehouseId: uuid.required(),
    orderDate: isoDate.optional(),
    expectedDate: isoDate.optional(),
    notes: Joi.string().trim().max(500).allow(null),
    items: Joi.array().items(Joi.object({
      itemType: Joi.string().valid('product', 'raw-material').required(),
      itemId: uuid.required(),
      orderedQuantity: quantityString.required(),
      unitCost: decimalString().required()
    })).min(1).max(100).custom((items, helpers) => {
      const keys = items.map((item) => `${item.itemType}:${item.itemId}`);
      return new Set(keys).size === keys.length ? items : helpers.error('array.unique');
    }).required()
  }).custom((value, helpers) => value.expectedDate &&
      value.expectedDate < (value.orderDate ?? new Date().toISOString().slice(0, 10))
    ? helpers.error('date.range')
    : value
  ).messages({ 'date.range': '"expectedDate" must be on or after "orderDate"' }),
  inventoryPurchaseOrderReceive: Joi.object({
    locationId: uuid.optional(),
    invoiceNumber: optionalText(120),
    receivedDate: isoDate.optional(),
    landedCostAmount: decimalString().default('0'),
    notes: Joi.string().trim().max(500).allow(null),
    lines: Joi.array().items(Joi.object({
      purchaseOrderLineId: uuid.required(),
      quantity: quantityString.required(),
      unitCost: decimalString().optional(),
      lotNumber: optionalText(100),
      expiryDate: isoDate.optional(),
      serialNumbers: Joi.array().items(text(160)).unique().max(10000).default([])
    })).min(1).max(100).unique('purchaseOrderLineId').required()
  }),
  inventoryQualityDecision: Joi.object({
    status: Joi.string().valid('accepted', 'rejected').required(),
    decisionNote: Joi.string().trim().max(500).allow(null, '')
  }),
  inventoryQualityInspectionList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string().valid('all', 'pending', 'completed').default('all')
  }),
  inventoryTransferOrderCreate: Joi.object({
    sourceLocationId: uuid.required(),
    destinationLocationId: uuid.required(),
    notes: Joi.string().trim().max(500).allow(null),
    items: Joi.array().items(Joi.object({
      itemType: Joi.string().valid('product', 'raw-material').required(),
      itemId: uuid.required(),
      quantity: quantityString.required(),
      serialNumbers: Joi.array().items(text(160)).unique().max(10000).default([])
    })).min(1).max(100).required().custom((items, helpers) => {
      const keys = items.map((item) => `${item.itemType}:${item.itemId}`);
      return new Set(keys).size === keys.length ? items : helpers.error('array.unique');
    })
  }),
  inventoryTransferOrderDecision: Joi.object({
    decisionNote: Joi.string().trim().max(500).allow(null, '')
  }),
  inventoryTransferOrderRejection: Joi.object({
    decisionNote: Joi.string().trim().min(3).max(500).required()
  }),
  inventoryScanLookup: Joi.object({
    code: Joi.string().trim().min(1).max(120).required(),
    warehouseId: uuid.optional()
  }),
  inventorySupplierReturnCreate: Joi.object({
    vendorId: uuid.required(),
    supplierReference: optionalText(120),
    reason: text(500).required(),
    notes: Joi.string().trim().max(500).allow(null),
    items: Joi.array().items(Joi.object({
      itemType: Joi.string().valid('product', 'raw-material').required(),
      itemId: uuid.required(),
      quantity: quantityString.required(),
      description: optionalText(300)
    })).min(1).max(100).custom((items, helpers) => {
      const keys = items.map((item) => `${item.itemType}:${item.itemId}`);
      return new Set(keys).size === keys.length ? items : helpers.error('array.unique');
    }).required()
  }),
  inventorySupplierReturnStatus: Joi.object({
    status: Joi.string().valid('submitted', 'shipped', 'accepted', 'rejected', 'credited', 'cancelled').required(),
    resolutionNote: Joi.string().trim().max(500).allow(null, '')
  }),
  inventoryCycleCountScheduleCreate: Joi.object({
    locationId: uuid.required(),
    name: text(160).required(),
    frequencyDays: Joi.number().integer().min(1).max(3650).required(),
    nextDueDate: isoDate.optional()
  }),
  inventoryCycleCountScheduleUpdate: Joi.object({
    active: Joi.boolean().required()
  }),
  inventoryCycleCountTaskStart: Joi.object({}),
  inventoryRecallTargetQuery: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    search: Joi.string().trim().max(120).allow('').default(''),
    type: Joi.string().valid('all', 'lot', 'serial').default('all')
  }),
  inventoryRecallAction: Joi.object({
    reason: text(500).required()
  }),
  inventoryRecallTargetParams: Joi.object({
    targetType: Joi.string().valid('lot', 'serial').required(),
    id: uuid.required()
  }),
  inventoryFulfillmentCreate: Joi.object({
    saleId: uuid.required(),
    fulfillmentType: Joi.string().valid('pickup', 'delivery').default('delivery'),
    recipientName: optionalText(160),
    deliveryAddress: optionalText(1000),
    pickupLocation: optionalText(240),
    pickupWindowStart: Joi.date().iso().optional(),
    pickupWindowEnd: Joi.date().iso().optional(),
    notes: Joi.string().trim().max(500).allow(null)
  }).custom((value, helpers) => {
    if (value.fulfillmentType === 'delivery' && (!value.recipientName || !value.deliveryAddress)) {
      return helpers.error('any.invalid');
    }
    if (value.fulfillmentType === 'pickup' && !value.pickupLocation) return helpers.error('any.invalid');
    if (value.pickupWindowStart && value.pickupWindowEnd && value.pickupWindowStart >= value.pickupWindowEnd) {
      return helpers.error('any.invalid');
    }
    return value;
  }).messages({ 'any.invalid': 'Fulfillment destination and pickup window are invalid' }),
  inventoryFulfillmentStatus: Joi.object({
    status: Joi.string().valid('picking', 'packed', 'ready', 'shipped', 'delivered', 'collected', 'cancelled').required(),
    carrier: optionalText(120),
    trackingNumber: optionalText(160)
  }),
  salesReturnCreate: Joi.object({
    reason: text(500).required(),
    refundPaymentMethod: Joi.string().valid('cash', 'bank_transfer', 'card').optional(),
    items: Joi.array().items(Joi.object({
      saleItemId: uuid.required(),
      quantity: Joi.number().integer().min(1).max(100000).required(),
      restock: Joi.boolean().required(),
      serialNumbers: Joi.array().items(text(160)).unique().max(1000).optional()
    })).min(1).max(100).unique('saleItemId').required()
  }),
  salesReturnList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    search: Joi.string().trim().max(120).allow('').default('')
  }),
  salesReturnParams: Joi.object({ saleId: uuid.required() }),
  salesmanCreate: Joi.object({
    name: text(120).required(),
    email: Joi.string().trim().lowercase().email().max(254).required(),
    password: Joi.string().min(12).max(200).required(),
    phone: phoneNumber.allow(null),
    employeeCode: optionalText(40).allow(null),
    territory: optionalText(160),
    commissionRate: decimalString({ maximum: 100 }).allow(null),
    role: Joi.string().valid('salesman').optional(),
    active: Joi.boolean().default(true)
  }),
  salesmanUpdate: Joi.object({
    name: text(120),
    email: Joi.string().trim().lowercase().email().max(254),
    phone: phoneNumber.allow(null),
    employeeCode: optionalText(40).allow(null),
    territory: optionalText(160).allow(null),
    commissionRate: decimalString({ maximum: 100 }).allow(null),
    active: Joi.boolean()
  }).min(1),

  customerCreate: Joi.object({
    name: text(160).required(), phone: phoneNumber.required(), email: Joi.string().trim().lowercase().email().max(254).allow(null),
    address: optionalText(500), notes: Joi.string().trim().max(4000).allow(null),
    customerCode: Joi.string().trim().uppercase().max(40).allow('', null),
    customerType: Joi.string().valid('individual', 'business').allow(null),
    companyName: optionalText(160),
    latitude: Joi.number().min(-90).max(90).allow(null),
    longitude: Joi.number().min(-180).max(180).allow(null),
    salesmanId: uuid.required(), active: Joi.boolean().default(true)
  }),
  customerUpdate: Joi.object({
    name: text(160), phone: phoneNumber, email: Joi.string().trim().lowercase().email().max(254).allow(null),
    address: optionalText(500), notes: Joi.string().trim().max(4000).allow(null),
    customerCode: Joi.string().trim().uppercase().max(40).allow('', null),
    customerType: Joi.string().valid('individual', 'business').allow(null),
    companyName: optionalText(160).allow(null),
    latitude: Joi.number().min(-90).max(90).allow(null),
    longitude: Joi.number().min(-180).max(180).allow(null),
    salesmanId: uuid, active: Joi.boolean()
  }).min(1),
  vendorCreate: Joi.object({
    name: text(160).required(), phone: phoneNumber.allow(null), email: Joi.string().trim().lowercase().email().max(254).allow(null),
    address: optionalText(500), notes: Joi.string().trim().max(4000).allow(null), active: Joi.boolean().default(true)
  }),
  vendorUpdate: Joi.object({
    name: text(160), phone: phoneNumber.allow(null), email: Joi.string().trim().lowercase().email().max(254).allow(null),
    address: optionalText(500), notes: Joi.string().trim().max(4000).allow(null), active: Joi.boolean()
  }).min(1),
  rawMaterialCreate: Joi.object({
    sku: text(80).required(), barcode: optionalText(120), name: text(160).required(), category: text(100).required(), unit: text(30).required(),
    stock: Joi.number().min(0).max(999999999.999).precision(3).default(0), reorderLevel: Joi.number().min(0).max(999999999.999).precision(3).default(0),
    unitCost: decimalString().required(), storageLocation: optionalText(160),
    preferredVendorId: uuid.allow(null), active: Joi.boolean().default(true)
  }),
  rawMaterialUpdate: Joi.object({
    sku: text(80), barcode: optionalText(120).allow(null), name: text(160), category: text(100), unit: text(30),
    stock: Joi.number().min(0).max(999999999.999).precision(3),
    reorderLevel: Joi.number().min(0).max(999999999.999).precision(3), unitCost: decimalString(),
    storageLocation: optionalText(160).allow(null), preferredVendorId: uuid.allow(null), active: Joi.boolean()
  }).min(1),
  purchaseCreate: Joi.object({
    vendorId: uuid.required(), purchaseDate: isoDate.required(), invoiceNumber: optionalText(120),
    notes: Joi.string().trim().max(4000).allow(null),
    locationId: uuid.optional(),
    items: Joi.array().items(Joi.object({
      rawMaterialId: uuid.required(), quantity: quantityString.required(), unitCost: decimalString().required(),
      lotNumber: optionalText(100), expiryDate: isoDate.optional(),
      serialNumbers: Joi.array().items(text(160)).unique().max(10000).default([])
    })).min(1).max(100).required()
  }),
  accountingAccountCreate: Joi.object({
    code: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/).required(),
    name: text(120).required(),
    type: Joi.string().valid('asset', 'liability', 'equity', 'revenue', 'expense').required(),
    normalBalance: Joi.string().valid('debit', 'credit').required()
  }),
  accountingAccountUpdate: Joi.object({
    name: text(120),
    active: Joi.boolean()
  }).min(1),
  accountingJournalCreate: Joi.object({
    entryDate: isoDate.required(),
    description: text(500).required(),
    lines: Joi.array().items(Joi.object({
      accountId: uuid.required(),
      description: optionalText(300),
      debit: decimalString().required(),
      credit: decimalString().required()
    })).min(2).max(100).required()
  }),
  accountingOpeningBalance: Joi.object({
    entryDate: isoDate.required(),
    description: text(500).required(),
    lines: Joi.array().items(Joi.object({
      accountId: uuid.required(),
      description: optionalText(300),
      debit: decimalString().required(),
      credit: decimalString().required()
    })).min(2).max(100).required()
  }),
  accountingCashTransaction: Joi.object({
    entryDate: isoDate.required(),
    description: text(500).required(),
    direction: Joi.string().valid('receipt', 'payment').required(),
    counterpartAccountId: uuid.required(),
    amount: positiveAmount.required(),
    paymentMethod: Joi.string().valid('cash', 'bank_transfer', 'card').required()
  }),
  accountingExpense: Joi.object({
    entryDate: isoDate.required(),
    description: text(500).required(),
    accountId: uuid.optional(),
    amount: positiveAmount.required(),
    paymentMethod: Joi.string().valid('cash', 'bank_transfer', 'card').required()
  }),
  accountingOpenItemCreate: Joi.object({
    customerId: uuid.required(),
    reference: text(120).required(),
    description: text(300).required(),
    issueDate: isoDate.required(),
    dueDate: isoDate.allow(null),
    total: positiveAmount.required(),
    taxAmount: decimalString().default('0.00')
  }).custom((value, helpers) => value.dueDate && value.dueDate < value.issueDate
    ? helpers.error('date.range')
    : value
  ).messages({ 'date.range': '"dueDate" must be on or after "issueDate"' }),
  accountingOpenItemPayment: Joi.object({
    paidAt: isoDate.required(),
    amount: positiveAmount.required(),
    paymentMethod: Joi.string().valid('cash', 'bank_transfer', 'card').required()
  }),
  accountingPartyKind: Joi.string().valid('customer', 'vendor'),
  accountingOpenItemKind: Joi.string().valid('receivable', 'payable'),
  accountingAssetSchedule: Joi.object({
    residualValue: decimalString().required(),
    usefulLifeMonths: Joi.number().integer().min(1).max(1200).required(),
    startDate: isoDate.required()
  }),
  accountingAssetAcquisition: Joi.object({
    entryDate: isoDate.required(),
    paymentMethod: Joi.string().valid('cash', 'bank_transfer', 'card').required()
  }),
  accountingAssetDepreciation: Joi.object({
    periodDate: isoDate.required()
  }),
  accountingSettingsUpdate: Joi.object({
    salesRevenue: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/),
    inventory: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/),
    cogs: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/),
    taxPayable: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/),
    receivables: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/),
    payables: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/),
    operatingExpense: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/),
    inventoryLossExpense: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/),
    fixedAssets: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/),
    depreciationExpense: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/),
    accumulatedDepreciation: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/),
    retainedEarnings: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/),
    taxRate: decimalString({ maximum: 100 }),
    paymentMethods: Joi.object({
      cash: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/).required(),
      bank_transfer: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/).required(),
      card: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/).required()
    })
  }).min(1),
  accountingPeriodClose: Joi.object({
    startDate: isoDate.required(),
    endDate: isoDate.required()
  }).custom((value, helpers) => value.startDate > value.endDate
    ? helpers.error('date.range')
    : value
  ).messages({ 'date.range': '"startDate" must be on or before "endDate"' }),
  accountingRange: Joi.object({
    from: isoDate.required(),
    to: isoDate.required()
  }).custom((value, helpers) => value.from > value.to
    ? helpers.error('date.range')
    : value
  ).messages({ 'date.range': '"from" must be on or before "to"' }),
  inventoryLossCreate: Joi.object({
    inventoryType: Joi.string().valid('product', 'raw-material').required(),
    productId: uuid.when('inventoryType', { is: 'product', then: Joi.required(), otherwise: Joi.forbidden() }),
    rawMaterialId: uuid.when('inventoryType', { is: 'raw-material', then: Joi.required(), otherwise: Joi.forbidden() }),
    quantity: quantityString.required(), reason: Joi.string().valid('expired', 'damaged').required(),
    locationId: uuid.optional(),
    serialNumbers: Joi.array().items(text(160)).unique().max(10000).default([]),
    occurredAt: isoDate.required(), notes: Joi.string().trim().max(4000).allow(null)
  }),
  equipmentCreate: Joi.object({
    name: text(160).required(), category: text(100).required(), serialNumber: optionalText(120),
    assetTag: Joi.string().trim().uppercase().max(60).allow('', null),
    manufacturer: optionalText(100).allow(null), model: optionalText(100).allow(null),
    purchaseDate: isoDate.allow(null), purchaseCost: decimalString().required(), location: optionalText(160),
    warrantyUntil: isoDate.allow(null), lastMaintenanceDate: isoDate.allow(null), nextMaintenanceDate: isoDate.allow(null),
    status: Joi.string().valid('active', 'maintenance', 'disposed').default('active'),
    notes: Joi.string().trim().max(4000).allow(null), active: Joi.boolean().default(true)
  }),
  equipmentUpdate: Joi.object({
    name: text(160), category: text(100), serialNumber: optionalText(120), purchaseDate: isoDate.allow(null),
    assetTag: Joi.string().trim().uppercase().max(60).allow('', null),
    manufacturer: optionalText(100).allow(null), model: optionalText(100).allow(null),
    purchaseCost: decimalString(), location: optionalText(160), status: Joi.string().valid('active', 'maintenance', 'disposed'),
    warrantyUntil: isoDate.allow(null), lastMaintenanceDate: isoDate.allow(null), nextMaintenanceDate: isoDate.allow(null),
    notes: Joi.string().trim().max(4000).allow(null), active: Joi.boolean()
  }).min(1),
  reportRange: Joi.object({ from: isoDate.required(), to: isoDate.required() }).custom((value, helpers) =>
    value.from > value.to ? helpers.error('date.range') : value
  ).messages({ 'date.range': '"from" must be on or before "to"' }),

  userRoleCreate: Joi.object({
    code: roleCode.required(),
    name: text(100).required(),
    active: Joi.boolean().default(true)
  }),

  userRoleUpdate: Joi.object({
    name: text(100),
    active: Joi.boolean()
  }).min(1),

  productCreate: Joi.object({
    name: text(160).required(),
    sku: text(80).required(),
    barcode: optionalText(120),
    category: text(100).required(),
    categoryId: uuid.allow(null),
    vendorId: uuid.allow(null),
    brand: optionalText(100),
    description: Joi.string().trim().max(4000).allow('', null),
    salePrice: decimalString().required(),
    costPrice: decimalString().required(),
    stock: Joi.number().integer().min(0).max(2147483647).default(0),
    minStock: Joi.number().integer().min(0).max(2147483647).default(0),
    unit: text(30).required(),
    active: Joi.boolean().default(true)
  }),

  productUpdate: Joi.object({
    name: text(160),
    sku: text(80),
    barcode: optionalText(120).allow(null),
    category: text(100),
    categoryId: uuid.allow(null),
    vendorId: uuid.allow(null),
    brand: optionalText(100).allow(null),
    description: Joi.string().trim().max(4000).allow('', null),
    salePrice: decimalString(),
    costPrice: decimalString(),
    minStock: Joi.number().integer().min(0).max(2147483647),
    unit: text(30),
    active: Joi.boolean()
  }).min(1),

  productList: Joi.object({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    search: Joi.string().trim().max(100).pattern(/^[^\u0000-\u001f\u007f]*$/).allow('').optional(),
    warehouseId: uuid.optional(),
    sortBy: Joi.string().valid('name', 'sku', 'category', 'salePrice', 'stock', 'active', 'createdAt').optional(),
    sortOrder: Joi.string().lowercase().valid('asc', 'desc').default('asc')
  }),

  productCategoryList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    search: Joi.string().trim().max(100).allow('').default(''),
    includeInactive: Joi.boolean().default(false),
    sortBy: Joi.string().valid('name', 'createdAt', 'active').default('name'),
    sortOrder: Joi.string().lowercase().valid('asc', 'desc').default('asc')
  }),

  productCategoryCreate: Joi.object({
    name: text(100).required(),
    description: Joi.string().trim().max(1000).allow('', null),
    active: Joi.boolean().default(true)
  }),

  productCategoryUpdate: Joi.object({
    name: text(100),
    description: Joi.string().trim().max(1000).allow('', null),
    active: Joi.boolean()
  }).min(1),

  stockAdjustment: Joi.object({
    adjustment: Joi.number().integer().min(-2147483647).max(2147483647).invalid(0).required()
  }),

  saleCreate: Joi.object({
    items: Joi.array().items(Joi.object({
      productId: uuid.required(),
      quantity: Joi.number().integer().min(1).max(100000).required(),
      serialNumbers: Joi.array().items(text(160)).unique().max(100000),
      reservationId: uuid.optional()
    })).min(1).max(100).unique('productId').required(),
    warehouseId: uuid.optional(),
    discount: Joi.object({
      type: Joi.string().valid('percent', 'amount').required(),
      value: decimalString().required()
    }).default({ type: 'amount', value: '0' }),
    taxRate: decimalString({ maximum: 100 }).optional(),
    amountPaid: decimalString().required(),
    paymentMethod: Joi.string().valid('cash', 'bank_transfer', 'card').default('cash'),
    customerId: uuid.optional(),
    cashierShiftId: uuid.optional(),
    couponCode: Joi.string().trim().uppercase().max(40).pattern(/^[A-Z0-9_-]+$/).optional(),
    loyaltyPoints: Joi.number().integer().min(0).max(10000000).default(0),
    applyOffers: Joi.boolean().default(true),
    channel: Joi.string().valid('in_store', 'online', 'phone', 'marketplace').default('in_store'),
    fulfillment: Joi.object({
      type: Joi.string().valid('counter', 'pickup', 'delivery').required(),
      recipientName: optionalText(160),
      address: optionalText(1000),
      pickupLocation: optionalText(240),
      pickupWindowStart: Joi.date().iso().optional(),
      pickupWindowEnd: Joi.date().iso().optional(),
      notes: Joi.string().trim().max(500).allow(null, '')
    }).optional(),
    customerEmail: Joi.string().trim().lowercase().email().max(254).optional(),
    customerPhone: Joi.string().trim().pattern(/^\+[1-9]\d{7,14}$/)
      .when('whatsappOptIn', { is: true, then: Joi.required() })
      .optional(),
    whatsappOptIn: Joi.boolean().default(false)
  }).custom((value, helpers) => {
    if (value.fulfillment?.type === 'delivery' && (!value.fulfillment.recipientName || !value.fulfillment.address)) {
      return helpers.error('any.invalid');
    }
    if (value.fulfillment?.type === 'pickup' && !value.fulfillment.pickupLocation) {
      return helpers.error('any.invalid');
    }
    if (value.fulfillment?.pickupWindowStart && value.fulfillment?.pickupWindowEnd &&
        value.fulfillment.pickupWindowStart >= value.fulfillment.pickupWindowEnd) {
      return helpers.error('any.invalid');
    }
    return value;
  }).messages({ 'any.invalid': 'Fulfillment destination and pickup window are invalid' }),

  posShiftOpen: Joi.object({
    warehouseId: uuid.optional(),
    openingFloat: decimalString({ maximum: 999999999.99 }).required(),
    openingNote: Joi.string().trim().max(500).allow('', null)
  }),
  posShiftClose: Joi.object({
    countedCash: decimalString({ maximum: 999999999.99 }).required(),
    closingNote: Joi.string().trim().max(500).allow('', null)
  }),
  posListQuery: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20)
  }),
  posPromotionCreate: Joi.object({
    name: text(120).required(),
    code: Joi.string().trim().uppercase().max(40).pattern(/^[A-Z0-9_-]+$/).allow(null, ''),
    promotionType: Joi.string().valid('percent', 'amount', 'fixed_price').required(),
    value: decimalString({ maximum: 99999999.99 }).required(),
    productId: uuid.when('promotionType', { is: 'fixed_price', then: Joi.required(), otherwise: Joi.optional() }),
    minimumSubtotal: decimalString({ maximum: 999999999.99 }).default('0'),
    startsAt: Joi.date().iso().required(),
    endsAt: Joi.date().iso().greater(Joi.ref('startsAt')).required(),
    maxRedemptions: Joi.number().integer().min(1).max(10000000).allow(null),
    active: Joi.boolean().default(true)
  }).custom((value, helpers) => value.promotionType === 'percent' && Number(value.value) > 100
    ? helpers.error('any.invalid')
    : value
  ).messages({ 'any.invalid': 'Promotion percent cannot exceed 100' }),
  posBusinessPolicyUpdate: Joi.object({
    currencyPerPoint: positiveAmount.required(),
    spendPerEarnedPoint: positiveAmount.required(),
    silverTierPoints: Joi.number().integer().min(1).max(2147483647).required(),
    goldTierPoints: Joi.number().integer().min(1).max(2147483647).required(),
    platinumTierPoints: Joi.number().integer().min(1).max(2147483647).required()
  }).custom((value, helpers) => (
    Number(value.goldTierPoints) <= Number(value.silverTierPoints) ||
    Number(value.platinumTierPoints) <= Number(value.goldTierPoints)
      ? helpers.error('any.invalid')
      : value
  )).messages({ 'any.invalid': 'Loyalty tier thresholds must increase from silver to gold to platinum' }),
  posPriceRuleList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    productId: uuid.optional(),
    warehouseId: uuid.optional(),
    channel: Joi.string().valid('in_store', 'online', 'phone', 'marketplace').optional(),
    active: Joi.boolean().optional()
  }),
  posPriceQuote: Joi.object({
    productIds: Joi.array().items(uuid).min(1).max(100).unique().required(),
    warehouseId: uuid.optional(),
    channel: Joi.string().valid('in_store', 'online', 'phone', 'marketplace').default('in_store')
  }),
  posPriceRuleCreate: Joi.object({
    productId: uuid.required(),
    warehouseId: uuid.allow(null).optional(),
    channel: Joi.string().valid('in_store', 'online', 'phone', 'marketplace').required(),
    unitPrice: decimalString({ maximum: 99999999.99 }).required(),
    effectiveFrom: isoDate.required(),
    effectiveTo: isoDate.allow(null).optional()
  }).custom((value, helpers) => value.effectiveTo && value.effectiveTo < value.effectiveFrom
    ? helpers.error('any.invalid')
    : value
  ).messages({ 'any.invalid': 'Tanggal akhir harga tidak boleh sebelum tanggal mulai' }),
  posOfflineSubmission: Joi.object({
    idempotencyKey: Joi.string().trim().min(12).max(120).pattern(/^[A-Za-z0-9._:-]+$/).required(),
    sale: Joi.object().unknown(true).required()
  }),
  posSettlementCsvImport: Joi.object({
    sourceName: text(120).required(),
    csv: Joi.string().min(1).max(60000).required()
  }),
  posXenditSettlementSync: Joi.object({
    from: isoDate.required(),
    to: isoDate.required(),
    idempotencyKey: uuid.required()
  }).custom((value, helpers) => value.from > value.to
    ? helpers.error('date.range')
    : (new Date(`${value.to}T00:00:00.000Z`) - new Date(`${value.from}T00:00:00.000Z`)) / 86400000 > 30
      ? helpers.error('date.tooLarge')
      : value
  ).messages({
    'date.range': '"from" must be on or before "to"',
    'date.tooLarge': 'Xendit sync range cannot exceed 31 calendar days'
  }),
  posAnalyticsQuery: Joi.object({
    from: isoDate.required(),
    to: isoDate.required(),
    warehouseId: uuid.optional(),
    cashierId: uuid.optional()
  }).custom((value, helpers) => value.from > value.to
    ? helpers.error('date.range')
    : (new Date(`${value.to}T00:00:00.000Z`) - new Date(`${value.from}T00:00:00.000Z`)) / 86400000 > 366
      ? helpers.error('date.tooLarge')
    : value
  ).messages({
    'date.range': '"from" must be on or before "to"',
    'date.tooLarge': 'Date range cannot exceed 366 days'
  }),

  pushDeviceRegister: Joi.object({
    token: Joi.string().trim().min(20).max(4096).pattern(/^[^\s]+$/).required(),
    platform: Joi.string().valid('android', 'ios', 'web').required()
  }),

  pushDeviceDelete: Joi.object({
    token: Joi.string().trim().min(20).max(4096).pattern(/^[^\s]+$/).required()
  }),

  xenditInvoiceWebhook: Joi.object({
    external_id: uuid.required(),
    status: Joi.string().uppercase().valid('PAID', 'EXPIRED', 'FAILED').required(),
    paid_amount: decimalString().optional(),
    currency: Joi.string().uppercase().valid('IDR').default('IDR'),
    failure_code: Joi.string().max(100).optional(),
    id: Joi.string().max(200).optional()
  }).unknown(true),

  idempotencyKey: Joi.string().min(8).max(120),
  uuidParam: uuid,

  dailyReport: Joi.object({
    date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required()
  }),

  monthlyReport: Joi.object({
    month: Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])$/).required()
  }),

  auditLogList: Joi.object({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    userId: uuid.optional(),
    action: Joi.string().trim().min(1).max(120).optional(),
    resourceType: Joi.string().trim().min(1).max(80).optional(),
    outcome: Joi.string().valid('success', 'failure').optional(),
    from: Joi.date().iso().optional(),
    to: Joi.date().iso().optional()
  }).custom((value, helpers) => {
    if (value.from && value.to && value.from >= value.to) return helpers.error('date.range');
    return value;
  }).messages({ 'date.range': '"from" must be earlier than "to"' }),

  chatHistory: Joi.object({
    limit: Joi.number().integer().min(1).max(100).default(50),
    before: Joi.date().iso().optional()
  }),

  socketMessage: Joi.object({
    message: Joi.string().trim().min(1).max(2000).pattern(/^[^\u0000-\u0008\u000b\u000c\u000e-\u001f]*$/).required()
  }),

  paymentEvent: Joi.object({
    eventId: uuid.required(),
    saleId: uuid.required(),
    amount: decimalString().required(),
    currency: Joi.string().valid('IDR').required()
  }),

  hrisEmployeeCreate: Joi.object({
    userId: uuid.allow(null),
    employeeCode: text(40).required(),
    fullName: text(160).required(),
    email: Joi.string().trim().lowercase().email().max(254).allow(null, ''),
    phone: phoneNumber.allow(null),
    department: text(100).required(),
    jobTitle: text(120).required(),
    employmentType: Joi.string().valid('permanent', 'contract', 'part_time', 'intern').default('permanent'),
    hireDate: isoDate.required(),
    monthlyBaseSalary: decimalString().required(),
    monthlyFixedAllowance: decimalString().default('0'),
    taxStatus: Joi.string().valid('TK0', 'TK1', 'TK2', 'TK3', 'K0', 'K1', 'K2', 'K3').default('TK0'),
    bpjsHealthMember: Joi.boolean().default(true),
    bpjsEmploymentMember: Joi.boolean().default(true),
    bpjsWorkRiskClass: Joi.number().integer().min(1).max(5).default(1),
    annualLeaveDays: Joi.number().min(0).max(365).default(12),
    status: Joi.string().valid('active', 'inactive', 'terminated').default('active')
  }),

  hrisEmployeeUpdate: Joi.object({
    userId: uuid.allow(null),
    employeeCode: text(40),
    fullName: text(160),
    email: Joi.string().trim().lowercase().email().max(254).allow(null, ''),
    phone: phoneNumber.allow(null),
    department: text(100),
    jobTitle: text(120),
    employmentType: Joi.string().valid('permanent', 'contract', 'part_time', 'intern'),
    hireDate: isoDate,
    monthlyBaseSalary: decimalString(),
    monthlyFixedAllowance: decimalString(),
    taxStatus: Joi.string().valid('TK0', 'TK1', 'TK2', 'TK3', 'K0', 'K1', 'K2', 'K3'),
    bpjsHealthMember: Joi.boolean(),
    bpjsEmploymentMember: Joi.boolean(),
    bpjsWorkRiskClass: Joi.number().integer().min(1).max(5),
    annualLeaveDays: Joi.number().min(0).max(365),
    status: Joi.string().valid('active', 'inactive', 'terminated')
  }).min(1),

  hrisList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    search: Joi.string().trim().max(160).allow(''),
    status: Joi.string().valid('all', 'active', 'inactive', 'terminated').default('all'),
    from: isoDate,
    to: isoDate
  }).custom((value, helpers) => value.from && value.to && value.from > value.to
    ? helpers.error('date.range')
    : value
  ).messages({ 'date.range': '"from" must be on or before "to"' }),

  hrisAttendanceList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    from: isoDate,
    to: isoDate,
    status: Joi.string().valid('all', 'present', 'late', 'absent', 'leave', 'off').default('all')
  }).custom((value, helpers) => value.from && value.to && value.from > value.to
    ? helpers.error('date.range')
    : value
  ).messages({ 'date.range': '"from" must be on or before "to"' }),

  hrisShiftCreate: Joi.object({
    name: text(100).required(),
    startTime: Joi.string().pattern(/^(?:[01]\d|2[0-3]):[0-5]\d$/).required(),
    endTime: Joi.string().pattern(/^(?:[01]\d|2[0-3]):[0-5]\d$/).required(),
    breakMinutes: Joi.number().integer().min(0).max(720).default(0),
    graceMinutes: Joi.number().integer().min(0).max(240).default(0),
    active: Joi.boolean().default(true)
  }).custom((value, helpers) => value.startTime === value.endTime
    ? helpers.error('any.invalid')
    : value),

  hrisShiftAssignment: Joi.object({
    employeeId: uuid.required(),
    shiftId: uuid.required(),
    workDate: isoDate.required(),
    notes: Joi.string().trim().max(500).allow(null, '')
  }),

  hrisAttendanceAdjustment: Joi.object({
    employeeId: uuid.required(),
    attendanceDate: isoDate.required(),
    status: Joi.string().valid('present', 'late', 'absent', 'leave', 'off').required(),
    checkInAt: Joi.date().iso().allow(null),
    checkOutAt: Joi.date().iso().allow(null),
    correctionNote: text(500).required()
  }),

  hrisLeavePolicyCreate: Joi.object({
    code: Joi.string().trim().uppercase().pattern(/^[A-Z0-9_-]{2,40}$/).required(),
    name: text(100).required(),
    annualQuotaDays: Joi.number().min(0).max(365).required(),
    paid: Joi.boolean().default(true),
    active: Joi.boolean().default(true)
  }),

  hrisLeaveRequestCreate: Joi.object({
    policyId: uuid.required(),
    startDate: isoDate.required(),
    endDate: isoDate.required(),
    requestedDays: Joi.number().positive().max(365).required(),
    reason: text(1000).required()
  }).custom((value, helpers) => value.startDate > value.endDate
    ? helpers.error('date.range')
    : value
  ).messages({ 'date.range': '"startDate" must be on or before "endDate"' }),

  hrisDecision: Joi.object({
    decision: Joi.string().valid('approved', 'rejected').required(),
    decisionNote: Joi.string().trim().max(500).allow(null, '')
  }),

  hrisOvertimeRequestCreate: Joi.object({
    workDate: isoDate.required(),
    hours: Joi.number().positive().max(24).required(),
    multiplier: Joi.number().min(1).max(5).default(1.5),
    reason: text(500).required()
  }),

  hrisPayrollRulesCreate: Joi.object({
    effectiveFrom: isoDate.required(),
    effectiveTo: isoDate.allow(null),
    bpjsHealthEmployeeRate: Joi.number().min(0).max(1).required(),
    bpjsHealthEmployerRate: Joi.number().min(0).max(1).required(),
    bpjsHealthWageCap: Joi.number().min(0).required(),
    bpjsJhtEmployeeRate: Joi.number().min(0).max(1).required(),
    bpjsJhtEmployerRate: Joi.number().min(0).max(1).required(),
    bpjsJpEmployeeRate: Joi.number().min(0).max(1).required(),
    bpjsJpEmployerRate: Joi.number().min(0).max(1).required(),
    bpjsJpWageCap: Joi.number().min(0).required(),
    bpjsJkkEmployerRate: Joi.number().min(0).max(1).required(),
    bpjsJkmEmployerRate: Joi.number().min(0).max(1).required(),
    pph21PtkpByStatus: Joi.object({
      TK0: Joi.number().min(0).required(), TK1: Joi.number().min(0).required(),
      TK2: Joi.number().min(0).required(), TK3: Joi.number().min(0).required(),
      K0: Joi.number().min(0).required(), K1: Joi.number().min(0).required(),
      K2: Joi.number().min(0).required(), K3: Joi.number().min(0).required()
    }).required(),
    pph21Brackets: Joi.array().items(Joi.object({
      upTo: Joi.alternatives().try(Joi.number().positive(), Joi.valid(null)).required(),
      rate: Joi.number().min(0).max(1).required()
    }).required()).min(1).max(10).required()
  }).custom((value, helpers) =>
    value.effectiveTo && value.effectiveFrom > value.effectiveTo
      ? helpers.error('date.range')
      : value
  ).messages({ 'date.range': '"effectiveFrom" must be on or before "effectiveTo"' }),

  hrisPayrollRunCreate: Joi.object({
    payrollMonth: Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])-01$/).required()
  }),

  hrisKpiReviewCreate: Joi.object({
    employeeId: uuid.required(),
    periodStart: isoDate.required(),
    periodEnd: isoDate.required(),
    metrics: Joi.array().items(Joi.object({
      name: text(120).required(),
      target: Joi.number().min(0).required(),
      actual: Joi.number().min(0).required(),
      weight: Joi.number().positive().max(100).required()
    })).min(1).max(30).required(),
    managerComment: Joi.string().trim().max(2000).allow(null, '')
  }).custom((value, helpers) => {
    if (value.periodStart > value.periodEnd) return helpers.error('date.range');
    const totalWeight = value.metrics.reduce((sum, metric) => sum + metric.weight, 0);
    return Math.abs(totalWeight - 100) > 0.001 ? helpers.error('number.precision') : value;
  }).messages({
    'date.range': '"periodStart" must be on or before "periodEnd"',
    'number.precision': 'KPI metric weights must total 100'
  }),

  hrisJobOpeningCreate: Joi.object({
    title: text(120).required(),
    department: text(100).required(),
    employmentType: Joi.string().valid('permanent', 'contract', 'part_time', 'intern').default('permanent'),
    description: text(3000).required(),
    status: Joi.string().valid('open', 'paused', 'closed').default('open'),
    openingDate: isoDate.required(),
    closingDate: isoDate.allow(null)
  }).custom((value, helpers) => value.closingDate && value.openingDate > value.closingDate
    ? helpers.error('date.range')
    : value
  ).messages({ 'date.range': '"openingDate" must be on or before "closingDate"' }),

  hrisCandidateCreate: Joi.object({
    openingId: uuid.allow(null),
    fullName: text(160).required(),
    email: Joi.string().trim().lowercase().email().max(254).required(),
    phone: phoneNumber.allow(null),
    source: text(120).allow(null, ''),
    notes: Joi.string().trim().max(2000).allow(null, '')
  }),

  hrisCandidateUpdate: Joi.object({
    stage: Joi.string().valid('applied', 'screening', 'interview', 'offer', 'hired', 'rejected'),
    notes: Joi.string().trim().max(2000).allow(null, '')
  }).min(1),

  hrisCandidateList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    search: Joi.string().trim().max(160).allow(''),
    stage: Joi.string().valid('all', 'applied', 'screening', 'interview', 'offer', 'hired', 'rejected').default('all'),
    openingId: uuid
  }),

  hrisOpeningList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    search: Joi.string().trim().max(160).allow(''),
    status: Joi.string().valid('all', 'open', 'paused', 'closed').default('all')
  }),

  hrisLifecycleTaskCreate: Joi.object({
    employeeId: uuid.required(),
    lifecycleType: Joi.string().valid('onboarding', 'offboarding').required(),
    taskName: text(160).required(),
    dueDate: isoDate.allow(null),
    notes: Joi.string().trim().max(1000).allow(null, ''),
    assignedTo: uuid.allow(null)
  }),

  hrisLifecycleTaskUpdate: Joi.object({
    status: Joi.string().valid('pending', 'in_progress', 'completed', 'skipped').required(),
    notes: Joi.string().trim().max(1000).allow(null, '')
  }),

  hrisLifecycleTaskList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    lifecycleType: Joi.string().valid('all', 'onboarding', 'offboarding').default('all'),
    status: Joi.string().valid('all', 'pending', 'in_progress', 'completed', 'skipped').default('all')
  }),

  hrisDocumentCreate: Joi.object({
    employeeId: uuid.required(),
    category: text(80).required(),
    title: text(160).required(),
    issueDate: isoDate.allow(null),
    expiryDate: isoDate.allow(null)
  }).custom((value, helpers) => value.issueDate && value.expiryDate && value.issueDate > value.expiryDate
    ? helpers.error('date.range')
    : value
  ).messages({ 'date.range': '"issueDate" must be on or before "expiryDate"' }),

  hrisDocumentList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    employeeId: uuid,
    status: Joi.string().valid('all', 'active', 'archived').default('active')
  }),

  hrisTrainingProgramCreate: Joi.object({
    title: text(160).required(),
    description: Joi.string().trim().max(2000).allow(null, ''),
    provider: text(160).allow(null, ''),
    startDate: isoDate.required(),
    endDate: isoDate.allow(null),
    mandatory: Joi.boolean().default(false),
    active: Joi.boolean().default(true)
  }).custom((value, helpers) => value.endDate && value.startDate > value.endDate
    ? helpers.error('date.range')
    : value
  ).messages({ 'date.range': '"startDate" must be on or before "endDate"' }),

  hrisTrainingEnrollmentCreate: Joi.object({
    programId: uuid.required(),
    employeeId: uuid.required(),
    notes: Joi.string().trim().max(1000).allow(null, '')
  }),

  hrisTrainingEnrollmentUpdate: Joi.object({
    status: Joi.string().valid('planned', 'in_progress', 'completed', 'cancelled').required(),
    score: Joi.number().min(0).max(100).allow(null),
    completionDate: isoDate.allow(null),
    notes: Joi.string().trim().max(1000).allow(null, '')
  }),

  hrisTrainingList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string().valid('all', 'planned', 'in_progress', 'completed', 'cancelled').default('all'),
    active: Joi.boolean()
  }),

  hrisTrainingEnrollmentList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string().valid('all', 'planned', 'in_progress', 'completed', 'cancelled').default('all')
  })
};
