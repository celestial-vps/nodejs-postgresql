import Joi from 'joi';

const text = (max) => Joi.string().trim().min(1).max(max)
  .pattern(/^[^\u0000-\u001f\u007f]+$/);
const multilineText = (max) => Joi.string().trim().min(1).max(max)
  .pattern(/^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+$/);

const decimalString = ({ maximum = 99999999.99 } = {}) => Joi.any().custom((value, helpers) => {
  if (typeof value !== 'string' && typeof value !== 'number') return helpers.error('any.invalid');
  const normalized = String(value);
  if (!/^\d{1,15}(\.\d{1,2})?$/.test(normalized) || Number(normalized) > maximum) {
    return helpers.error('any.invalid');
  }
  return normalized;
}).messages({ 'any.invalid': 'must be a non-negative amount with at most two decimals' });
/** POS sale amounts and product prices; sale columns are numeric(19,2), related columns at least numeric(14,2). */
const saleAmount = () => decimalString({ maximum: 999999999999.99 });
const positiveAmount = decimalString().custom((value, helpers) =>
  Number(value) > 0 ? value : helpers.error('number.positive')
);
const positiveSaleAmount = saleAmount().custom((value, helpers) =>
  Number(value) > 0 ? value : helpers.error('number.positive')
);
const quantityString = Joi.any().custom((value, helpers) => {
  if ((typeof value !== 'string' && typeof value !== 'number') || !/^\d{1,9}(\.\d{1,3})?$/.test(String(value)) || Number(value) <= 0) {
    return helpers.error('any.invalid');
  }
  return String(value);
}).messages({ 'any.invalid': 'must be a positive quantity with at most three decimals' });
const optionalText = (max) => text(max).allow(null);
/** Taxpayer numbers accept dots, dashes and spaces and are normalised to digits; '' clears the value. */
const taxDigits = (lengths, message) => Joi.string().trim().allow('', null).custom((value, helpers) => {
  const digits = value.replace(/[\s.\-]/g, '');
  return /^\d+$/.test(digits) && lengths.includes(digits.length) ? digits : helpers.message(message);
});
const taxIdentityFields = {
  npwp: taxDigits([15, 16], '"npwp" harus 15 digit (format lama) atau 16 digit'),
  nik: taxDigits([16], '"nik" harus 16 digit'),
  nitku: taxDigits([22], '"nitku" harus 22 digit (NPWP 16 digit + 6 digit kode tempat usaha)'),
  taxName: optionalText(160).allow(''),
  taxAddress: optionalText(500).allow(''),
  isPkp: Joi.boolean()
};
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
  globalSearch: Joi.object({
    q: Joi.string().trim().min(2).max(100).required()
  }),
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
  customerRegister: Joi.object({
    name: text(160).required(),
    email: Joi.string().trim().lowercase().email().max(254).required(),
    password: Joi.string().min(12).max(200).required(),
    phone: phoneNumber.allow(null),
    address: optionalText(500).allow(null)
  }),

  userCreate: Joi.object({
    name: text(120).required(),
    email: Joi.string().trim().lowercase().email().max(254).required(),
    password: Joi.string().min(12).max(200).required(),
    phone: phoneNumber.allow(null),
    employeeCode: optionalText(40).allow(null),
    territory: optionalText(160).allow(null),
    commissionRate: decimalString({ maximum: 100 }).allow(null),
    maxTransactionAmount: Joi.number().min(0).max(999999999999.99).precision(2).allow(null),
    branchIds: Joi.array().items(uuid).unique().min(1),
    changeReason: text(1000),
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
    maxTransactionAmount: Joi.number().min(0).max(999999999999.99).precision(2).allow(null),
    branchIds: Joi.array().items(uuid).unique().min(1),
    changeReason: text(1000),
    role: roleCode,
    active: Joi.boolean()
  }).min(1),
  userResetAccess: Joi.object({
    password: Joi.string().min(12).max(200).required(),
    restoreAccount: Joi.boolean().default(false)
  }),
  userBranchPermissionsUpdate: Joi.object({
    branches: Joi.array().items(Joi.object({
      branchId: uuid.required(),
      actions: Joi.array().items(Joi.string().valid('view', 'approve', 'change', 'export')).unique().required()
    }).required()).unique('branchId').min(1).required(),
    changeReason: text(1000).required()
  }),
  branchCreate: Joi.object({
    code: text(40).pattern(/^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/).required(),
    name: text(160).required(),
    address: optionalText(500).allow(null),
    phone: phoneNumber.allow(null),
    geofenceLatitude: Joi.number().min(-90).max(90).allow(null),
    geofenceLongitude: Joi.number().min(-180).max(180).allow(null),
    geofenceRadiusMeters: Joi.number().integer().min(25).max(5000).allow(null),
    timezone: Joi.string().trim().min(1).max(80).default('Asia/Jakarta').custom((value, helpers) => {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: value });
        return value;
      } catch {
        return helpers.error('string.timezone');
      }
    }).messages({ 'string.timezone': '"timezone" must be a valid IANA timezone' })
  }).and('geofenceLatitude', 'geofenceLongitude', 'geofenceRadiusMeters'),
  branchUpdate: Joi.object({
    code: text(40).pattern(/^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/),
    name: text(160),
    address: optionalText(500).allow(null),
    phone: phoneNumber.allow(null),
    geofenceLatitude: Joi.number().min(-90).max(90).allow(null),
    geofenceLongitude: Joi.number().min(-180).max(180).allow(null),
    geofenceRadiusMeters: Joi.number().integer().min(25).max(5000).allow(null),
    timezone: Joi.string().trim().min(1).max(80).custom((value, helpers) => {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: value });
        return value;
      } catch {
        return helpers.error('string.timezone');
      }
    }).messages({ 'string.timezone': '"timezone" must be a valid IANA timezone' }),
    active: Joi.boolean()
  }).and('geofenceLatitude', 'geofenceLongitude', 'geofenceRadiusMeters').min(1),
  branchBudgetCreate: Joi.object({
    branchId: uuid.required(),
    month: Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])$/).required(),
    category: Joi.string().valid('rent', 'utilities', 'maintenance', 'supplies', 'logistics', 'marketing', 'other').required(),
    budgetAmount: decimalString().required(),
    notes: Joi.string().trim().max(1000).allow(null, '')
  }),
  branchDashboardQuery: Joi.object({
    branchId: uuid.optional(),
    from: isoDate.optional(),
    to: isoDate.optional()
  }).custom((value, helpers) => value.from && value.to && value.from > value.to
    ? helpers.error('date.range')
    : value).messages({ 'date.range': 'Tanggal mulai harus sama atau sebelum tanggal akhir' }),
  branchBudgetQuery: Joi.object({
    month: Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])$/).required(),
    branchId: uuid.optional()
  }),
  branchDailyCloseQuery: Joi.object({
    date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required()
  }),
  branchDailyClose: Joi.object({
    date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
    closingNote: text(1000).allow(null)
  }),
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
  inventoryReorderPlan: Joi.object({ warehouseId: uuid.optional() }),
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
    status: Joi.string().valid('all', 'reserved', 'backordered', 'released', 'expired', 'checkout', 'fulfilled').default('all')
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
    name: text(160).required(),
    capacityQuantity: decimalString().optional(),
    capacityAlertThreshold: Joi.number().min(1).max(100).default(90)
  }),
  inventoryCapacityUpdate: Joi.object({
    capacityQuantity: decimalString().allow(null).optional(),
    capacityAlertThreshold: Joi.number().min(1).max(100).optional()
  }).min(1),
  inventoryCapacityQuery: Joi.object({
    warehouseId: uuid.optional(),
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(50)
  }),
  inventoryReplenishmentQuery: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(50),
    minimumQuantity: Joi.number().min(0).max(999999999).default(0)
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
  inventoryStockAgeingQuery: Joi.object({
    search: Joi.string().trim().max(120).allow('').default(''),
    warehouseId: uuid.optional()
  }),
  inventoryWarehouseCreate: Joi.object({
    code: Joi.string().trim().uppercase().pattern(/^[A-Z0-9_-]{2,40}$/).required(),
    name: text(160).required(),
    locationName: text(160).optional(),
    branchId: uuid.optional()
  }),
  inventoryLocationCreate: Joi.object({
    code: Joi.string().trim().uppercase().pattern(/^[A-Z0-9_-]{2,40}$/).required(),
    name: text(160).required()
  }),
  inventoryReceipt: Joi.object({
    idempotencyKey: uuid.optional(),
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
  productionRunCreate: Joi.object({
    reference: optionalText(80),
    locationId: uuid.required(),
    recipeId: uuid,
    productId: uuid,
    quantity: quantityString.required(),
    targetQuantity: quantityString.optional(), actualMaterials: Joi.array().items(Joi.object({ rawMaterialId: uuid.required(), quantity: quantityString.required() })).max(100),
    byproducts: Joi.array().items(Joi.object({ productId: uuid.required(), quantity: quantityString.required() })).max(50).default([]),
    waste: Joi.array().items(Joi.object({ rawMaterialId: uuid.required(), quantity: quantityString.required(), reason: text(300).required() })).max(100).default([]),
    operatorId: uuid.allow(null), recipeVersion: Joi.number().integer().min(1),
    notes: Joi.string().trim().max(500).allow(null, ''),
    materials: Joi.array().items(Joi.object({ rawMaterialId: uuid.required(), quantity: quantityString.required() })).min(1).max(100),
    equipmentIds: Joi.array().items(uuid).unique().max(50).default([])
  }).or('recipeId', 'materials'),
  productionRecipeCreate: Joi.object({
    name: text(160).required(), productId: uuid.required(), outputQuantity: quantityString.required(),
    notes: Joi.string().trim().max(500).allow(null, ''),
    yieldTolerancePercent: Joi.number().min(0).max(100).default(0),
    workInstructions: Joi.string().trim().max(10000).allow(null, ''),
    instructionAttachments: Joi.array().items(text(500)).max(20).default([]),
    steps: Joi.array().items(Joi.object({ name: text(160).required(), instruction: Joi.string().trim().max(2000).required(), durationMinutes: Joi.number().integer().min(0).max(10080).allow(null) })).max(100).default([]),
    components: Joi.array().items(Joi.object({ recipeId: uuid.required(), quantity: quantityString.required() })).max(50).default([]),
    materials: Joi.array().items(Joi.object({ rawMaterialId: uuid.required(), quantity: quantityString.required(), substituteMaterialIds: Joi.array().items(uuid).unique().max(20).default([]) })).min(1).max(100).required()
  }),
  productionRecipeStatus: Joi.object({ active: Joi.boolean().required() }),
  productionRecipeApproval: Joi.object({ status: Joi.string().valid('approved', 'rejected').required(), note: Joi.string().trim().max(500).allow('', null) }),
  productionWorkOrderCreate: Joi.object({
    recipeId: uuid.required(), locationId: uuid.required(), targetQuantity: quantityString.required(), scheduledAt: Joi.date().iso().required(),
    estimatedDurationMinutes: Joi.number().integer().min(15).max(720).default(60),
    operatorId: uuid.allow(null), equipmentIds: Joi.array().items(uuid).unique().max(30).default([]),
    notes: Joi.string().trim().max(500).allow(null, '')
  }),
  productionWorkOrderComplete: Joi.object({
    actualQuantity: quantityString.required(), actualMaterials: Joi.array().items(Joi.object({ rawMaterialId: uuid.required(), quantity: quantityString.required() })).max(100),
    byproducts: Joi.array().items(Joi.object({ productId: uuid.required(), quantity: quantityString.required() })).max(50).default([]),
    waste: Joi.array().items(Joi.object({ rawMaterialId: uuid.required(), quantity: quantityString.required(), reason: text(300).required() })).max(100).default([]),
    notes: Joi.string().trim().max(500).allow(null, '')
  }),
  productionStageInspection: Joi.object({
    stageIndex: Joi.number().integer().min(0).max(99).required(),
    status: Joi.string().valid('passed', 'rejected').required(),
    measurements: Joi.object().unknown(true).max(30).default({}),
    note: Joi.string().trim().max(500).allow(null, '')
  }),
  productionQualityDecision: Joi.object({
    status: Joi.string().valid('passed', 'rejected').required(),
    note: Joi.string().trim().max(500).allow('', null)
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
    idempotencyKey: uuid.optional(),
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
  inventoryPurchasePriceVarianceQuery: Joi.object({
    from: isoDate.required(),
    to: isoDate.required(),
    vendorId: uuid.allow(null),
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(50)
  }).custom((value, helpers) => value.from > value.to
    ? helpers.error('date.range')
    : value
  ).messages({ 'date.range': '"from" must be on or before "to"' }),
  supplierContractList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string().valid('all', 'draft', 'active', 'cancelled').default('all'),
    vendorId: uuid.optional()
  }),
  supplierContractCreate: Joi.object({
    vendorId: uuid.required(),
    contractNumber: text(80).required(),
    title: text(160).required(),
    startDate: isoDate.required(),
    endDate: isoDate.required(),
    paymentTermDays: Joi.number().integer().min(0).max(365).default(0),
    notes: Joi.string().trim().max(1000).allow(null, ''),
    items: Joi.array().items(Joi.object({
      itemType: Joi.string().valid('product', 'raw-material').required(),
      itemId: uuid.required(),
      unitCost: decimalString().required()
    })).min(1).max(500).required().custom((items, helpers) => {
      const keys = items.map((item) => `${item.itemType}:${item.itemId}`);
      return new Set(keys).size === keys.length ? items : helpers.error('array.unique');
    })
  }).custom((value, helpers) => value.startDate > value.endDate
    ? helpers.error('date.range')
    : value
  ).messages({ 'date.range': '"startDate" must be on or before "endDate"' }),
  supplierContractStatus: Joi.object({
    status: Joi.string().valid('active', 'cancelled').required()
  }),
  supplierPortalList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20)
  }),
  supplierPortalPurchaseOrderParams: Joi.object({
    purchaseOrderId: uuid.required()
  }),
  supplierPortalResponseCreate: Joi.object({
    status: Joi.string().valid('accepted', 'rejected').required(),
    expectedArrivalDate: isoDate.optional(),
    asnNumber: text(120).optional(),
    asnItems: Joi.array().items(Joi.object({
      purchaseOrderLineId: uuid.required(),
      quantity: quantityString.required()
    })).min(1).max(500).unique('purchaseOrderLineId').optional(),
    note: Joi.string().trim().max(1000).allow(null, '')
  }).custom((value, helpers) => {
    if ((value.asnNumber && !value.asnItems) || (!value.asnNumber && value.asnItems) ||
        (value.status === 'rejected' &&
          (value.asnNumber || value.asnItems || value.expectedArrivalDate ||
            (value.note ?? '').trim().length < 3))) {
      return helpers.error('any.invalid');
    }
    return value;
  }).messages({ 'any.invalid': 'ASN harus menyertakan nomor dan baris barang, dan penolakan tidak boleh menyertakan jadwal atau ASN' }),
  supplierPortalAccess: Joi.object({
    userId: uuid.allow(null).required()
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
    idempotencyKey: uuid.optional(),
    locationId: uuid.optional(),
    invoiceNumber: optionalText(120),
    receivedDate: isoDate.optional(),
    dueDate: isoDate.optional(),
    landedCostAmount: decimalString().default('0'),
    evidenceUrls: Joi.array().items(Joi.string().trim().uri({ scheme: ['https'] }).max(1000)).unique().max(10).default([]),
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
    scheduledDispatchAt: Joi.date().iso().greater('now').optional(),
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
    branchId: uuid.optional(),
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
    pickupSlotId: uuid.when('fulfillmentType', { is: 'pickup', then: Joi.required(), otherwise: Joi.forbidden() }),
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
  }).messages({ 'any.invalid': 'Sale payment and fulfillment details are invalid' }),
  inventoryFulfillmentStatus: Joi.object({
    status: Joi.string().valid('picking', 'packed', 'ready', 'shipped', 'delivered', 'collected', 'cancelled').required(),
    carrier: optionalText(120),
    trackingNumber: optionalText(160)
  }),
  inventoryFulfillmentShipmentCreate: Joi.object({
    carrier: text(120).required(),
    trackingNumber: text(160).required(),
    items: Joi.array().items(Joi.object({
      saleItemId: uuid.required(),
      quantity: quantityString.required()
    })).min(1).max(100).unique('saleItemId').required()
  }),
  salesReturnCreate: Joi.object({
    reason: text(500).required(),
    refundPaymentMethod: Joi.string().valid('cash', 'bank_transfer', 'card', 'qris', 'edc', 'store_credit').optional(),
    items: Joi.array().items(Joi.object({
      saleItemId: uuid.required(),
      quantity: Joi.number().integer().min(1).max(100000).required(),
      restock: Joi.boolean().required(),
      serialNumbers: Joi.array().items(text(160)).unique().max(1000).optional()
    })).min(1).max(100).unique('saleItemId').required()
  }),
  salesExchangeCreate: Joi.object({
    return: Joi.object({
      reason: text(500).required(),
      items: Joi.array().items(Joi.object({
        saleItemId: uuid.required(),
        quantity: Joi.number().integer().min(1).max(100000).required(),
        restock: Joi.boolean().required(),
        serialNumbers: Joi.array().items(text(160)).unique().max(1000).optional()
      })).min(1).max(100).unique('saleItemId').required()
    }).required(),
    replacement: Joi.object({
      items: Joi.array().items(Joi.object({
        productId: uuid.required(),
        quantity: Joi.number().integer().min(1).max(100000).required(),
        serialNumbers: Joi.array().items(text(160)).unique().max(100000),
        reservationId: uuid.optional(),
        note: optionalText(500)
      })).min(1).max(100).unique('productId').required(),
      warehouseId: uuid.optional(),
      discount: Joi.object({
        type: Joi.string().valid('percent', 'amount').required(),
        value: saleAmount().required()
      }).default({ type: 'amount', value: '0' }),
      amountPaid: saleAmount().default('0'),
      paymentMethod: Joi.string().valid('cash', 'bank_transfer', 'card', 'qris', 'edc').default('cash'),
      storeCreditAmount: saleAmount().default('0'),
      cashierShiftId: uuid.optional(),
      couponCode: Joi.string().trim().uppercase().max(40).pattern(/^[A-Z0-9_-]+$/).optional(),
      loyaltyPoints: Joi.number().integer().min(0).max(10000000).default(0),
      applyOffers: Joi.boolean().default(true)
    }).required()
  }),
  saleVoidRequestCreate: Joi.object({
    reason: text(500).required()
  }),
  saleVoidRequestList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string().valid('all', 'pending', 'approved', 'rejected').default('pending')
  }),
  saleVoidRequestParams: Joi.object({ id: uuid.required() }),
  saleVoidDecision: Joi.object({
    status: Joi.string().valid('approved', 'rejected').required(),
    decisionNote: text(500).required()
  }),
  posTransactionAnomalyList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string().valid('all', 'open', 'reviewed').default('open')
  }),
  posTransactionAnomalyReview: Joi.object({
    eventType: Joi.string().valid('refund', 'void', 'discount').required(),
    eventId: uuid.required(),
    status: Joi.string().valid('open', 'reviewed').required(),
    note: text(1000).required()
  }),
  salesReturnList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    search: Joi.string().trim().max(120).allow('').default('')
  }),
  salesReturnParams: Joi.object({ saleId: uuid.required() }),
  customerReturnRequestCreate: Joi.object({
    reason: text(500).required(),
    refundPaymentMethod: Joi.string().valid('cash', 'bank_transfer', 'card', 'qris', 'edc', 'store_credit').optional(),
    items: Joi.array().items(Joi.object({
      saleItemId: uuid.required(),
      quantity: Joi.number().integer().min(1).max(100000).required(),
      restock: Joi.boolean().required(),
      serialNumbers: Joi.array().items(text(160)).unique().max(1000).optional()
    })).min(1).max(100).unique('saleItemId').required()
  }),
  customerReturnRequestList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string().valid('all', 'pending', 'approved', 'rejected').default('all')
  }),
  customerReturnRequestParams: Joi.object({ requestId: uuid.required() }),
  customerReturnRequestReview: Joi.object({
    status: Joi.string().valid('approved', 'rejected').required(),
    decisionNote: optionalText(500).allow(null)
  }),
  warrantyClaimCreate: Joi.object({
    saleId: uuid.required(),
    saleItemId: uuid.required(),
    quantity: Joi.number().integer().min(1).max(100000).required(),
    issueDescription: text(2000).required()
  }),
  warrantyClaimList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string().valid('all', 'submitted', 'inspection', 'repairing', 'ready', 'completed', 'rejected').default('all')
  }),
  warrantyClaimParams: Joi.object({ claimId: uuid.required() }),
  warrantyClaimUpdate: Joi.object({
    status: Joi.string().valid('inspection', 'repairing', 'ready', 'completed', 'rejected').required(),
    resolutionNotes: optionalText(1000).allow(null)
  }),
  salesmanCreate: Joi.object({
    name: text(120).required(),
    email: Joi.string().trim().lowercase().email().max(254).required(),
    password: Joi.string().min(12).max(200).required(),
    phone: phoneNumber.allow(null),
    employeeCode: optionalText(40).allow(null),
    territory: optionalText(160),
    commissionRate: decimalString({ maximum: 100 }).allow(null),
    maxTransactionAmount: Joi.number().min(0).max(999999999999.99).precision(2).allow(null),
    branchIds: Joi.array().items(uuid).unique().min(1),
    changeReason: text(1000),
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
    maxTransactionAmount: Joi.number().min(0).max(999999999999.99).precision(2).allow(null),
    branchIds: Joi.array().items(uuid).unique().min(1),
    changeReason: text(1000),
    active: Joi.boolean()
  }).min(1),

  customerCreate: Joi.object({
    name: text(160).required(), phone: phoneNumber.required(), email: Joi.string().trim().lowercase().email().max(254).allow(null),
    address: optionalText(500), notes: Joi.string().trim().max(4000).allow(null),
    customerCode: Joi.string().trim().uppercase().max(40).allow('', null),
    customerType: Joi.string().valid('individual', 'business').allow(null),
    companyName: optionalText(160),
    creditLimit: decimalString().allow(null),
    creditTermDays: Joi.number().integer().min(0).max(365),
    latitude: Joi.number().min(-90).max(90).allow(null),
    longitude: Joi.number().min(-180).max(180).allow(null),
    salesmanId: uuid.required(), active: Joi.boolean().default(true),
    ...taxIdentityFields
  }),
  customerUpdate: Joi.object({
    name: text(160), phone: phoneNumber, email: Joi.string().trim().lowercase().email().max(254).allow(null),
    address: optionalText(500), notes: Joi.string().trim().max(4000).allow(null),
    customerCode: Joi.string().trim().uppercase().max(40).allow('', null),
    customerType: Joi.string().valid('individual', 'business').allow(null),
    companyName: optionalText(160).allow(null),
    creditLimit: decimalString().allow(null),
    creditTermDays: Joi.number().integer().min(0).max(365),
    latitude: Joi.number().min(-90).max(90).allow(null),
    longitude: Joi.number().min(-180).max(180).allow(null),
    salesmanId: uuid, active: Joi.boolean(),
    ...taxIdentityFields
  }).min(1),
  customerOrderScheduleCreate: Joi.object({
    saleId: uuid.required(),
    name: text(120).required(),
    frequency: Joi.string().valid('weekly', 'monthly').required(),
    intervalCount: Joi.number().integer().min(1).max(12).required()
  }),
  customerOrderScheduleUpdate: Joi.object({
    active: Joi.boolean().required()
  }),
  vendorCreate: Joi.object({
    name: text(160).required(), phone: phoneNumber.allow(null), email: Joi.string().trim().lowercase().email().max(254).allow(null),
    address: optionalText(500), notes: Joi.string().trim().max(4000).allow(null), active: Joi.boolean().default(true),
    ...taxIdentityFields
  }),
  vendorUpdate: Joi.object({
    name: text(160), phone: phoneNumber.allow(null), email: Joi.string().trim().lowercase().email().max(254).allow(null),
    address: optionalText(500), notes: Joi.string().trim().max(4000).allow(null), active: Joi.boolean(),
    ...taxIdentityFields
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
  supplierCostChangeRequest: Joi.object({
    proposedUnitCost: decimalString().required(),
    reason: text(1000).required()
  }),
  supplierCostChangeReview: Joi.object({
    decision: Joi.string().valid('approved', 'rejected').required(),
    reviewNote: Joi.string().trim().max(1000).allow(null, '')
  }),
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
  purchaseRequisitionCreate: Joi.object({
    neededBy: isoDate.optional(),
    purpose: text(1000).required(),
    lines: Joi.array().items(Joi.object({
      rawMaterialId: uuid.required(),
      quantity: quantityString.required(),
      estimatedUnitCost: decimalString().allow(null),
      notes: optionalText(500).allow('')
    })).min(1).max(100).required().unique((a, b) => a.rawMaterialId === b.rawMaterialId)
  }),
  purchaseRequisitionReview: Joi.object({
    status: Joi.string().valid('approved', 'rejected').required(),
    note: Joi.string().trim().max(1000).allow('', null)
  }),
  purchaseRfqQuote: Joi.object({
    vendorId: uuid.required(),
    quoteReference: text(120).required(),
    quotedAmount: decimalString({ maximum: 99999999999999.99 }).required(),
    validUntil: isoDate.optional(),
    notes: Joi.string().trim().max(1000).allow('', null),
    attachmentUrl: Joi.string().uri({ scheme: ['https', 'http'] }).max(1000).allow('', null)
  }),
  manualTaxSubmissionCreate: Joi.object({
    documentType: Joi.string().valid('e_faktur', 'e_bupot').required(),
    periodStart: isoDate.required(), periodEnd: isoDate.required(),
    documentCount: Joi.number().integer().min(0).max(1000000).required(),
    taxAmount: Joi.number().precision(2).min(0).max(99999999999999.99).required(),
    externalReference: optionalText(120).allow('', null),
    notes: Joi.string().trim().max(1000).allow('', null)
  }),
  manualTaxSubmissionUpdate: Joi.object({
    status: Joi.string().valid('exported', 'submitted', 'accepted', 'rejected').required(),
    externalReference: optionalText(120).allow('', null),
    notes: Joi.string().trim().max(1000).allow('', null)
  }),
  notificationRoutingRuleUpdate: Joi.object({ active: Joi.boolean().required() }),
  accountingLegalEntity: Joi.object({
    code: Joi.string().trim().uppercase().pattern(/^[A-Z0-9_-]{2,40}$/).required(),
    name: text(160).required(), taxId: optionalText(40).allow('', null),
    functionalCurrency: Joi.string().trim().uppercase().length(3).default('IDR'),
    branchIds: Joi.array().items(uuid).unique().max(200).required()
  }),
  accountingConsolidatedTrialBalance: Joi.object({ entityId: uuid.required(), from: isoDate.required(), to: isoDate.required() }),
  accountingIntercompanyElimination: Joi.object({
    entityId: uuid.required(), counterpartyEntityId: uuid.required(), entryDate: isoDate.required(),
    reference: text(120).required(), description: text(500).required(), amount: positiveAmount.required(),
    debitAccountId: uuid.required(), creditAccountId: uuid.required()
  }),
  accountingIntercompanyEliminationList: Joi.object({ entityId: uuid.required() }),
  supplierInvoiceCaptureCreate: Joi.object({
    supplierName: text(180).required(), invoiceNumber: text(120).required(), invoiceDate: isoDate.required(),
    dueDate: isoDate.allow(null, ''), currency: Joi.string().uppercase().length(3).default('IDR'),
    subtotal: decimalString({ maximum: 99999999999999.99 }).required(),
    taxAmount: decimalString({ maximum: 99999999999999.99 }).default('0'),
    totalAmount: decimalString({ maximum: 99999999999999.99 }).required()
  }),
  supplierInvoiceCaptureReview: Joi.object({
    decision: Joi.string().valid('approved','rejected').required(), note: Joi.string().trim().max(1000).allow('', null)
  }),
  supplierInvoiceMatchCandidates: Joi.object({ supplierName: text(180).allow('') }),
  supplierInvoiceThreeWayMatch: Joi.object({ purchaseOrderId: uuid.required() }),
  sustainabilityEmissionList: Joi.object({
    from: isoDate.required(), to: isoDate.required(), branchId: uuid.optional(),
    category: Joi.string().valid('all','electricity','fuel','refrigerant','freight','waste','other').default('all')
  }).custom((value, helpers) => value.from <= value.to ? value : helpers.error('date.invalidRange')),
  sustainabilityEmissionCreate: Joi.object({
    branchId: uuid.required(), activityDate: isoDate.required(),
    category: Joi.string().valid('electricity','fuel','refrigerant','freight','waste','other').required(),
    description: text(240).required(), quantity: Joi.number().positive().max(999999999999.9999).precision(4).required(), unit: text(24).required(),
    emissionFactor: Joi.number().min(0).max(99999999.99999999).precision(8).required(), factorSource: text(240).required()
  }),
  operationalRegisterList: Joi.object({
    status: Joi.string().valid('all','pending_review','approved','rejected','closed').default('all')
  }),
  operationalRegisterCreate: Joi.object({ title: text(180).required(), data: Joi.object().required() }),
  operationalRegisterLookup: Joi.object({ search: Joi.string().trim().max(100).allow('').default('') }),
  operationalRegisterReview: Joi.object({
    decision: Joi.string().valid('approved','rejected','closed').required(),
    note: Joi.string().trim().max(1000).allow('', null)
  }),
  hrisAttendanceGeolocation: Joi.object({
    latitude: Joi.number().min(-90).max(90),
    longitude: Joi.number().min(-180).max(180)
  }).and('latitude', 'longitude'),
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
  accountingBankReconciliation: Joi.object({
    accountId: uuid.required(),
    statementReference: text(120).required(),
    statementDate: isoDate.required(),
    lines: Joi.array().items(Joi.object({
      transactionDate: isoDate.required(),
      description: text(300).required(),
      reference: optionalText(120),
      direction: Joi.string().valid('in', 'out').required(),
      amount: decimalString().required().custom((value, helpers) =>
        Number(value) > 0 ? value : helpers.error('any.invalid')
      )
    })).min(1).max(1000).required()
  }),
  accountingBankReconciliationLinesParams: Joi.object({
    reconciliationId: uuid.required(),
    lineId: uuid.optional()
  }).unknown(false),
  accountingBankReconciliationMatch: Joi.object({
    journalLineId: uuid.required()
  }),
  accountingJournalCreate: Joi.object({
    branchId: uuid.optional(),
    entryDate: isoDate.required(),
    description: text(500).required(),
    currencyCode: Joi.string().trim().uppercase().pattern(/^[A-Z]{3}$/),
    exchangeRate: Joi.number().positive().max(1000000000).precision(8),
    lines: Joi.array().items(Joi.object({
      accountId: uuid.required(),
      description: optionalText(300),
      debit: decimalString().required(),
      credit: decimalString().required()
    })).min(2).max(100).required()
  }),
  accountingJournalReverse: Joi.object({
    entryDate: isoDate.required(),
    reason: Joi.string().trim().min(5).max(300).required()
  }),
  accountingRecurringJournalCreate: Joi.object({
    name: text(160).required(),
    description: text(500).required(),
    startDate: isoDate.required(),
    endDate: isoDate.allow(null).optional(),
    dayOfMonth: Joi.number().integer().min(1).max(28).required(),
    lines: Joi.array().items(Joi.object({
      accountId: uuid.required(),
      description: optionalText(300),
      debit: decimalString().required(),
      credit: decimalString().required()
    })).min(2).max(100).required().custom((lines, helpers) => {
      if (lines.reduce((sum, line) => sum + Math.round(Number(line.debit) * 100), 0) !==
          lines.reduce((sum, line) => sum + Math.round(Number(line.credit) * 100), 0)) {
        return helpers.error('any.invalid');
      }
      return lines;
    }).messages({ 'any.invalid': 'Total debit dan kredit template harus seimbang' })
  }).custom((value, helpers) => value.endDate && value.endDate < value.startDate
    ? helpers.error('date.range')
    : value),
  accountingRecurringJournalUpdate: Joi.object({
    active: Joi.boolean().required()
  }),
  accountingRecurringJournalProcess: Joi.object({
    asOf: isoDate.optional()
  }),
  accountingOpeningBalance: Joi.object({
    branchId: uuid.optional(),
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
    branchId: uuid.optional(),
    entryDate: isoDate.required(),
    description: text(500).required(),
    direction: Joi.string().valid('receipt', 'payment').required(),
    counterpartAccountId: uuid.required(),
    amount: positiveAmount.required(),
    paymentMethod: Joi.string().valid('cash', 'bank_transfer', 'card', 'qris', 'edc').required()
  }),
  accountingExpense: Joi.object({
    branchId: uuid.optional(),
    entryDate: isoDate.required(),
    description: text(500).required(),
    accountId: uuid.optional(),
    amount: positiveAmount.required(),
    paymentMethod: Joi.string().valid('cash', 'bank_transfer', 'card', 'qris', 'edc').required()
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
    paymentMethod: Joi.string().valid('cash', 'bank_transfer', 'card', 'qris', 'edc').required(),
    // PPh 23 withheld from a supplier payment; baseAmount (DPP, excl. VAT) defaults to the payment amount.
    withholding: Joi.object({
      category: Joi.string().valid('services', 'rent', 'dividend', 'interest', 'royalty', 'prize').required(),
      baseAmount: positiveAmount,
      objectCode: Joi.string().trim().pattern(/^\d{2}-\d{3}-\d{2}$/).allow('', null)
        .messages({ 'string.pattern.base': '"objectCode" harus berformat kode objek pajak e-Bupot, misalnya 24-104-01' })
    }).allow(null)
  }),
  vatPeriodQuery: Joi.object({
    period: Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])$/).required(),
    includeVoid: Joi.boolean().default(false)
  }),
  vatInputInvoiceCreate: Joi.object({
    vendorId: uuid.required(),
    taxInvoiceNumber: Joi.string().trim().max(30).required(),
    taxInvoiceDate: isoDate.required(),
    dpp: positiveAmount.required(),
    vatAmount: positiveAmount.required(),
    creditPeriod: Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])$/).allow('', null),
    reference: Joi.string().trim().max(120).allow('', null)
  }),
  vatInputInvoiceVoid: Joi.object({ reason: Joi.string().trim().min(5).max(300).required() }),
  accountingTaxWithholdingList: Joi.object({
    period: Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])$/).required(),
    vendorId: uuid
  }),
  accountingTaxWithholdingCertificate: Joi.object({
    certificateNumber: Joi.string().trim().max(40).allow('', null).required()
  }),
  accountingReceivableFollowUp: Joi.object({
    contactMethod: Joi.string().valid('phone', 'email', 'whatsapp', 'in_person', 'other').required(),
    note: text(1000).required(),
    contactedAt: Joi.date().iso().optional(),
    nextFollowUpAt: Joi.date().iso().allow(null).optional()
  }),
  accountingPayableAging: Joi.object({
    asOf: isoDate.optional(),
    vendorId: uuid.optional()
  }),
  accountingReceivableAging: Joi.object({
    asOf: isoDate.optional()
  }),
  accountingPartyKind: Joi.object({
    kind: Joi.string().valid('customer', 'vendor').required()
  }),
  accountingOpenItemKind: Joi.object({
    kind: Joi.string().valid('receivable', 'payable').required()
  }),
  accountingAssetSchedule: Joi.object({
    residualValue: decimalString().required(),
    usefulLifeMonths: Joi.number().integer().min(1).max(1200).required(),
    startDate: isoDate.required()
  }),
  accountingAssetAcquisition: Joi.object({
    entryDate: isoDate.required(),
    paymentMethod: Joi.string().valid('cash', 'bank_transfer', 'card', 'qris', 'edc').required()
  }),
  accountingAssetDepreciation: Joi.object({
    periodDate: isoDate.required()
  }),
  accountingSettingsUpdate: Joi.object({
    functionalCurrency: Joi.string().trim().uppercase().pattern(/^[A-Z]{3}$/),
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
    giftCardsLiability: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/),
    customerStoreCreditLiability: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/),
  pph23Payable: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/),
    taxRate: decimalString({ maximum: 100 }),
    paymentMethods: Joi.object({
      cash: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/).required(),
      bank_transfer: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/).required(),
      card: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/).required(),
      qris: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/),
      edc: Joi.string().trim().uppercase().pattern(/^[A-Z0-9._-]{2,20}$/)
    })
  }).min(1),
  accountingFxRateCreate: Joi.object({
    currencyCode: Joi.string().trim().uppercase().pattern(/^[A-Z]{3}$/).required(),
    effectiveDate: isoDate.required(),
    functionalUnitsPerUnit: Joi.number().positive().max(1000000000).precision(8).required(),
    source: text(120).required()
  }),
  accountingFxRateList: Joi.object({
    currencyCode: Joi.string().trim().uppercase().pattern(/^[A-Z]{3}$/).optional()
  }),
  accountingFxRevaluation: Joi.object({
    asOf: isoDate.required(),
    gainAccountId: uuid.required(),
    lossAccountId: uuid.required()
  }),
  accountingPeriodClose: Joi.object({
    startDate: isoDate.required(),
    endDate: isoDate.required()
  }).custom((value, helpers) => value.startDate > value.endDate
    ? helpers.error('date.range')
    : value
  ).messages({ 'date.range': '"startDate" must be on or before "endDate"' }),
  accountingPeriodReopen: Joi.object({
    reason: text(500).required()
  }),
  accountingCloseChecklistRange: Joi.object({
    startDate: isoDate.required(),
    endDate: isoDate.required()
  }).custom((value, helpers) => value.startDate > value.endDate
    ? helpers.error('date.range')
    : value
  ).messages({ 'date.range': '"startDate" must be on or before "endDate"' }),
  accountingCloseTaskParams: Joi.object({
    checklistId: uuid.required(),
    taskId: uuid.required()
  }),
  accountingCloseTaskComplete: Joi.object({
    note: optionalText(1000)
  }),
  accountingCloseTaskReview: Joi.object({
    decision: Joi.string().valid('approve', 'reject').required(),
    note: optionalText(1000)
  }).custom((value, helpers) => value.decision === 'reject' && !value.note?.trim()
    ? helpers.error('any.custom')
    : value
  ).messages({ 'any.custom': 'Alasan wajib diisi saat menolak tugas checklist' }),
  accountingCashForecastQuery: Joi.object({
    asOf: isoDate.optional(),
    horizonDays: Joi.number().integer().min(7).max(365).default(90)
  }),
  accountingFinancialScenarioQuery: Joi.object({
    asOf: isoDate.optional(),
    horizonDays: Joi.number().integer().min(7).max(365).default(90),
    salesChangePercent: Joi.number().min(-100).max(500).default(0),
    priceChangePercent: Joi.number().min(-100).max(500).default(0),
    expenseChangePercent: Joi.number().min(-100).max(500).default(0)
  }),
  customerRfmQuery: Joi.object({
    asOf: isoDate.optional(),
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(100)
  }),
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
    branchId: uuid.optional(),
    name: text(160).required(), category: text(100).required(), serialNumber: optionalText(120),
    assetTag: Joi.string().trim().uppercase().max(60).allow('', null),
    manufacturer: optionalText(100).allow(null), model: optionalText(100).allow(null),
    purchaseDate: isoDate.allow(null), purchaseCost: decimalString().required(), location: optionalText(160),
    warrantyUntil: isoDate.allow(null), lastMaintenanceDate: isoDate.allow(null), nextMaintenanceDate: isoDate.allow(null),
    status: Joi.string().valid('active', 'maintenance', 'disposed').default('active'),
    notes: Joi.string().trim().max(4000).allow(null), active: Joi.boolean().default(true)
  }),
  equipmentUpdate: Joi.object({
    branchId: uuid.optional(),
    name: text(160), category: text(100), serialNumber: optionalText(120), purchaseDate: isoDate.allow(null),
    assetTag: Joi.string().trim().uppercase().max(60).allow('', null),
    manufacturer: optionalText(100).allow(null), model: optionalText(100).allow(null),
    purchaseCost: decimalString(), location: optionalText(160), status: Joi.string().valid('active', 'maintenance', 'disposed'),
    warrantyUntil: isoDate.allow(null), lastMaintenanceDate: isoDate.allow(null), nextMaintenanceDate: isoDate.allow(null),
    notes: Joi.string().trim().max(4000).allow(null), active: Joi.boolean()
  }).min(1),
  storeOperationsList: Joi.object({
    warehouseId: uuid.optional(),
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20)
  }),
  branchOperatingCostCreate: Joi.object({
    branchId: uuid.required(),
    category: Joi.string().valid('rent', 'utilities', 'maintenance', 'supplies', 'logistics', 'marketing', 'other').required(),
    description: text(300).required(),
    amount: Joi.number().positive().precision(2).max(999999999999).required(),
    expenseDate: isoDate.required(),
    reference: optionalText(120).allow(null),
    notes: Joi.string().trim().max(1000).allow(null, '')
  }),
  branchOperatingCostList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    branchId: uuid.optional(),
    category: Joi.string().valid('all', 'rent', 'utilities', 'maintenance', 'supplies', 'logistics', 'marketing', 'other').default('all'),
    from: isoDate.optional(),
    to: isoDate.optional()
  }).custom((value, helpers) => value.from && value.to && value.from > value.to
    ? helpers.error('date.range')
    : value
  ).messages({ 'date.range': '"from" must be on or before "to"' }),
  branchOperatingCostTrends: Joi.object({
    branchId: uuid.optional(),
    from: isoDate.required(),
    to: isoDate.required()
  }).custom((value, helpers) => value.from > value.to
    ? helpers.error('date.range')
    : value
  ).messages({ 'date.range': '"from" must be on or before "to"' }),
  storeOperationsChecklistQuery: Joi.object({
    warehouseId: uuid.required(),
    periodType: Joi.string().valid('day', 'month').required(),
    periodStart: isoDate.required()
  }),
  storeOperationsChecklistSave: Joi.object({
    warehouseId: uuid.required(),
    periodType: Joi.string().valid('day', 'month').required(),
    periodStart: isoDate.required(),
    periodEnd: isoDate.required(),
    checks: Joi.object({
      cashReviewed: Joi.boolean().required(),
      stockReviewed: Joi.boolean().required(),
      purchasesReviewed: Joi.boolean().required(),
      journalsReviewed: Joi.boolean().required()
    }).required(),
    notes: Joi.string().trim().max(4000).allow('', null)
  }).custom((value, helpers) => {
    if (value.periodStart > value.periodEnd) return helpers.error('date.range');
    if (value.periodType === 'day' && value.periodStart !== value.periodEnd) {
      return helpers.error('any.invalid');
    }
    if (value.periodType === 'month') {
      const start = new Date(`${value.periodStart}T00:00:00.000Z`);
      const end = new Date(`${value.periodEnd}T00:00:00.000Z`);
      const lastDay = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0))
        .toISOString().slice(0, 10);
      if (start.getUTCDate() !== 1 || value.periodEnd !== lastDay || start.getUTCMonth() !== end.getUTCMonth()) {
        return helpers.error('any.invalid');
      }
    }
    return value;
  }).messages({
    'date.range': '"periodStart" must be on or before "periodEnd"',
    'any.invalid': 'Period dates must represent one day or one complete calendar month'
  }),
  storeBranchTaskCreate: Joi.object({
    warehouseId: uuid.required(),
    title: text(160).required(),
    description: Joi.string().trim().max(4000).allow('', null),
    assignedTo: uuid.allow(null),
    dueAt: Joi.date().iso().allow(null),
    evidenceUrl: Joi.string().uri({ scheme: ['http', 'https'] }).max(1000).allow('', null)
  }),
  storeBranchTaskUpdate: Joi.object({
    status: Joi.string().valid('open', 'in_progress', 'completed').required(),
    completionNote: Joi.string().trim().max(4000).allow('', null),
    evidenceUrl: Joi.string().uri({ scheme: ['http', 'https'] }).max(1000).allow('', null)
  }).custom((value, helpers) => value.status === 'completed' && !value.completionNote?.trim()
    ? helpers.error('any.required')
    : value
  ).messages({ 'any.required': '"completionNote" is required when completing a task' }),
  storeIncidentCreate: Joi.object({
    warehouseId: uuid.required(),
    category: Joi.string().valid('loss', 'damage', 'customer', 'safety', 'equipment', 'security', 'other').required(),
    severity: Joi.string().valid('low', 'medium', 'high', 'critical').default('medium'),
    title: text(160).required(),
    description: text(4000).required(),
    occurredAt: Joi.date().iso().required(),
    assignedTo: uuid.allow(null),
    evidenceUrl: Joi.string().uri({ scheme: ['http', 'https'] }).max(1000).allow('', null)
  }),
  storeIncidentResolve: Joi.object({
    resolutionNote: text(4000).required()
  }),
  equipmentMaintenanceCreate: Joi.object({
    equipmentId: uuid.required(),
    warehouseId: uuid.required(),
    serviceDate: isoDate.required(),
    nextServiceDate: isoDate.allow(null),
    maintenanceType: Joi.string().valid('scheduled', 'repair', 'inspection').required(),
    serviceProvider: optionalText(160).allow(null),
    cost: decimalString({ maximum: 9999999999.99 }).default('0'),
    notes: Joi.string().trim().max(4000).allow('', null)
  }),
  storeWasteCreate: Joi.object({
    warehouseId: uuid.required(),
    category: Joi.string().valid('damaged', 'expired', 'packaging', 'other').required(),
    itemName: text(160).required(),
    quantity: quantityString.required(),
    unit: text(30).required(),
    estimatedCost: decimalString({ maximum: 9999999999.99 }).default('0'),
    occurredAt: isoDate.required(),
    notes: Joi.string().trim().max(4000).allow('', null)
  }),
  storeTemperatureLogCreate: Joi.object({
    warehouseId: uuid.required(),
    area: text(120).required(),
    temperatureCelsius: Joi.number().min(-100).max(100).precision(2).required(),
    minimumCelsius: Joi.number().min(-100).max(100).precision(2).required(),
    maximumCelsius: Joi.number().min(-100).max(100).precision(2).required(),
    notes: Joi.string().trim().max(1000).allow('', null)
  }).custom((value, helpers) => value.minimumCelsius >= value.maximumCelsius
    ? helpers.error('any.invalid')
    : value
  ).messages({ 'any.invalid': 'Batas suhu minimum harus lebih rendah dari batas maksimum' }),
  storeCleanlinessLogCreate: Joi.object({
    warehouseId: uuid.required(),
    area: text(120).required(),
    condition: Joi.string().valid('clean', 'needs_attention').required(),
    notes: Joi.string().trim().max(1000).allow('', null)
  }),
  storeAssetHandoverCreate: Joi.object({
    warehouseId: uuid.required(),
    assetType: Joi.string().valid('key', 'access_card', 'device', 'other').required(),
    assetLabel: text(160).required(),
    handedTo: uuid.required(),
    handoverNote: Joi.string().trim().max(1000).allow('', null)
  }),
  storeAssetHandoverReturn: Joi.object({
    returnNote: Joi.string().trim().max(1000).allow('', null)
  }),
  reportRange: Joi.object({ from: isoDate.required(), to: isoDate.required(), branchId: uuid.optional() }).custom((value, helpers) =>
    value.from > value.to ? helpers.error('date.range') : value
  ).messages({ 'date.range': '"from" must be on or before "to"' }),
  branchReport: Joi.object({ branchId: uuid.optional() }),
  scheduledCustomReportCreate: Joi.object({
    name: text(120).required(),
    branchId: uuid.optional(),
    recipientEmail: Joi.string().trim().lowercase().email().max(254).required(),
    reportTypes: Joi.array().items(Joi.string().valid(
      'sales', 'purchases', 'profit_loss', 'raw_materials', 'equipment'
    )).unique().min(1).max(5).required(),
    frequency: Joi.string().valid('daily', 'weekly', 'monthly').required(),
    sendHour: Joi.number().integer().min(0).max(23).required(),
    sendMinute: Joi.number().integer().min(0).max(59).required(),
    weekday: Joi.number().integer().min(0).max(6).optional(),
    dayOfMonth: Joi.number().integer().min(1).max(28).optional(),
    timezone: Joi.string().trim().min(1).max(80).default('Asia/Jakarta').custom((value, helpers) => {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: value });
        return value;
      } catch {
        return helpers.error('any.invalid');
      }
    })
  }).custom((value, helpers) => {
    if (value.frequency === 'daily' && (value.weekday !== undefined || value.dayOfMonth !== undefined)) {
      return helpers.error('any.invalid');
    }
    if (value.frequency === 'weekly' && (value.weekday === undefined || value.dayOfMonth !== undefined)) {
      return helpers.error('any.invalid');
    }
    if (value.frequency === 'monthly' && (value.dayOfMonth === undefined || value.weekday !== undefined)) {
      return helpers.error('any.invalid');
    }
    return value;
  }).messages({ 'any.invalid': 'Schedule report frequency settings are invalid' }),
  scheduledCustomReportList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    branchId: uuid.optional()
  }),

  userRoleCreate: Joi.object({
    code: roleCode.required(),
    name: text(100).required(),
    changeReason: text(1000),
    permissions: Joi.array().items(Joi.string().valid(
      'inventory.approvals.view',
      'inventory.approvals.decide',
      'branch.dashboard.view',
      'branch.daily-close.close'
    )).unique().max(3).default([]),
    active: Joi.boolean().default(true)
  }),

  userRoleUpdate: Joi.object({
    name: text(100),
    changeReason: text(1000),
    permissions: Joi.array().items(Joi.string().valid(
      'inventory.approvals.view',
      'inventory.approvals.decide',
      'branch.dashboard.view',
      'branch.daily-close.close'
    )).unique().max(3),
    active: Joi.boolean()
  }).min(1),

  productCreate: Joi.object({
    name: text(160).required(),
    sku: text(80).required(),
    barcode: optionalText(120),
    category: text(100).required(),
    categoryId: uuid.allow(null),
    parentProductId: uuid.allow(null),
    variantAttributes: Joi.object().pattern(/^[a-zA-Z0-9_-]{1,30}$/, text(80)).max(20).default({}),
    vendorId: uuid.allow(null),
    brand: optionalText(100),
    description: Joi.string().trim().max(4000).allow('', null),
    warrantyDays: Joi.number().integer().min(0).max(3650).default(0),
    shippingWeightKg: Joi.number().min(0).max(10000).precision(3).default(0),
    salePrice: saleAmount().required(),
    costPrice: saleAmount().required(),
    stock: Joi.number().integer().min(0).max(2147483647).default(0),
    minStock: Joi.number().integer().min(0).max(2147483647).default(0),
    unit: text(30).required(),
    active: Joi.boolean().default(true)
  }),
  productImportPreview: Joi.object({
    skus: Joi.array().items(text(80)).min(1).max(1000).required()
  }),

  productUpdate: Joi.object({
    name: text(160),
    sku: text(80),
    barcode: optionalText(120).allow(null),
    category: text(100),
    categoryId: uuid.allow(null),
    parentProductId: uuid.allow(null),
    variantAttributes: Joi.object().pattern(/^[a-zA-Z0-9_-]{1,30}$/, text(80)).max(20),
    vendorId: uuid.allow(null),
    brand: optionalText(100).allow(null),
    description: Joi.string().trim().max(4000).allow('', null),
    warrantyDays: Joi.number().integer().min(0).max(3650),
    shippingWeightKg: Joi.number().min(0).max(10000).precision(3),
    salePrice: saleAmount(),
    costPrice: saleAmount(),
    minStock: Joi.number().integer().min(0).max(2147483647),
    unit: text(30),
    active: Joi.boolean()
  }).min(1),
  productBarcodeAliasCreate: Joi.object({
    barcode: text(120).required(),
    label: optionalText(80)
  }),
  productBarcodeAliasParams: Joi.object({
    id: uuid.required(),
    aliasId: uuid.required()
  }),
  productUnitConversionCreate: Joi.object({
    unitName: text(30).required(),
    baseQuantity: Joi.number().integer().min(2).max(100000).required()
  }),
  unitCreate: Joi.object({
    code: text(30).pattern(/^[a-zA-Z0-9_-]+$/).required(),
    name: text(80).required(),
    dimension: text(40).pattern(/^[a-zA-Z0-9_-]+$/).required()
  }),
  unitUpdate: Joi.object({
    code: text(30).pattern(/^[a-zA-Z0-9_-]+$/),
    name: text(80),
    dimension: text(40).pattern(/^[a-zA-Z0-9_-]+$/),
    active: Joi.boolean()
  }).min(1),
  unitConversionCreate: Joi.object({
    fromUnitId: uuid.required(),
    toUnitId: uuid.required(),
    factor: Joi.number().positive().max(1000000000).precision(8).required()
  }),
  vendorProductPrice: Joi.object({ productId: uuid.required(), unitCost: decimalString().required() }),
  productUnitConversionParams: Joi.object({
    id: uuid.required(),
    conversionId: uuid.required()
  }),

  productLookup: Joi.object({
    code: Joi.string().trim().min(1).max(100).pattern(/^[^\u0000-\u001f\u007f]*$/).required()
  }),
  productList: Joi.object({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    cursorMode: Joi.boolean().default(false),
    cursor: Joi.string().max(512).pattern(/^[A-Za-z0-9_-]+$/).optional(),
    search: Joi.string().trim().max(100).pattern(/^[^\u0000-\u001f\u007f]*$/).allow('').optional(),
    productType: Joi.string().valid('product', 'variant', 'sellable').default('sellable'),
    warehouseId: uuid.optional(),
    sortBy: Joi.string().valid('name', 'sku', 'category', 'salePrice', 'stock', 'active', 'createdAt').optional(),
    sortOrder: Joi.string().lowercase().valid('asc', 'desc').default('asc')
  }).custom((value, helpers) => {
    if (value.cursor && !value.cursorMode) return helpers.error('product.cursorModeRequired');
    if (value.cursorMode && ((value.sortBy && value.sortBy !== 'name') || value.sortOrder !== 'asc')) {
      return helpers.error('product.cursorSort');
    }
    return value;
  }).messages({
    'product.cursorModeRequired': 'cursorMode harus aktif saat cursor digunakan',
    'product.cursorSort': 'Cursor katalog hanya mendukung urutan nama naik'
  }),
  productDataQualityList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20)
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
      reservationId: uuid.optional(),
      note: optionalText(500)
    })).min(1).max(100).unique('productId').required(),
    warehouseId: uuid.optional(),
    discount: Joi.object({
      type: Joi.string().valid('percent', 'amount').required(),
      value: saleAmount().required()
    }).default({ type: 'amount', value: '0' }),
    taxRate: decimalString({ maximum: 100 }).optional(),
    tipAmount: saleAmount().default('0'),
    amountPaid: Joi.when('channel', {
      is: 'online',
      then: Joi.forbidden(),
      otherwise: Joi.when('paymentMethod', {
        is: 'on_account',
        then: Joi.any().valid(0, '0', '0.00').default('0'),
        otherwise: Joi.when('paymentMethod', {
          is: 'store_credit',
          then: Joi.any().valid(0, '0', '0.00').default('0'),
          otherwise: saleAmount().required()
        })
      })
    }),
    paymentMethod: Joi.when('channel', {
      is: 'online',
      then: Joi.string().valid('bank_transfer', 'card').default('bank_transfer'),
      otherwise: Joi.string().valid('cash', 'bank_transfer', 'card', 'qris', 'edc', 'gift_card', 'store_credit', 'on_account', 'mixed').default('cash')
    }),
    paymentTenders: Joi.when('paymentMethod', {
      is: 'mixed',
      then: Joi.array().items(Joi.object({
        method: Joi.string().valid('cash', 'qris', 'edc').required(),
        amount: positiveSaleAmount.required()
      }).unknown(false)).min(2).max(3).required(),
      otherwise: Joi.forbidden()
    }),
    giftCardCode: Joi.string().trim().uppercase().length(40).pattern(/^[A-F0-9]{40}$/).optional(),
    storeCreditAmount: saleAmount().default('0'),
    customerId: uuid.optional(),
    cashierShiftId: uuid.optional(),
    couponCode: Joi.string().trim().uppercase().max(40).pattern(/^[A-Z0-9_-]+$/).optional(),
    loyaltyPoints: Joi.number().integer().min(0).max(10000000).default(0),
    applyOffers: Joi.boolean().default(true),
    giftReceipt: Joi.boolean().default(false),
    businessInvoice: Joi.object({
      companyName: text(160).required(),
      taxId: text(64).required(),
      billingAddress: text(500).required()
    }).optional(),
    channel: Joi.string().valid('in_store', 'online', 'phone', 'marketplace').default('in_store'),
    fulfillment: Joi.object({
      type: Joi.string().valid('counter', 'pickup', 'delivery').required(),
      recipientName: optionalText(160),
      address: optionalText(1000),
      pickupLocation: optionalText(240),
      pickupWindowStart: Joi.date().iso().optional(),
      pickupWindowEnd: Joi.date().iso().optional(),
      notes: Joi.string().trim().max(500).allow(null, ''),
      postalCode: Joi.string().trim().pattern(/^\d{5,10}$/).optional(),
      shippingZoneId: uuid.optional(),
      quotedShippingAmount: saleAmount().optional()
    }).optional(),
    customerEmail: Joi.string().trim().lowercase().email().max(254).optional(),
    customerPhone: Joi.string().trim().pattern(/^\+[1-9]\d{7,14}$/)
      .when('whatsappOptIn', { is: true, then: Joi.required() })
      .optional(),
    whatsappOptIn: Joi.boolean().default(false)
  }).custom((value, helpers) => {
    if (value.paymentMethod === 'mixed' && (
      value.channel === 'online' || value.giftCardCode || Number(value.storeCreditAmount) > 0 ||
      !value.paymentTenders || value.paymentTenders.length < 2
    )) return helpers.error('any.invalid');
    if ((value.paymentMethod === 'gift_card' && (!value.giftCardCode || Number(value.amountPaid) !== 0 || Number(value.storeCreditAmount) > 0)) ||
        (value.paymentMethod === 'store_credit' &&
          (value.channel === 'online' || !value.customerId || value.giftCardCode || Number(value.amountPaid) !== 0)) ||
        (value.paymentMethod === 'on_account' &&
          (value.channel === 'online' || !value.customerId || value.giftCardCode || Number(value.storeCreditAmount) > 0 || Number(value.amountPaid) !== 0)) ||
        (Number(value.storeCreditAmount) > 0 && (!value.customerId || value.channel === 'online')) ||
        (value.giftCardCode && (
          value.channel === 'online' ||
          ['bank_transfer', 'card'].includes(value.paymentMethod)
        ))) {
      return helpers.error('any.invalid');
    }
    if (value.channel === 'online' &&
        (!value.fulfillment || !['pickup', 'delivery'].includes(value.fulfillment.type))) {
      return helpers.error('any.invalid');
    }
    if (value.fulfillment?.type === 'delivery' && (!value.fulfillment.recipientName || !value.fulfillment.address)) {
      return helpers.error('any.invalid');
    }
    if (value.channel === 'online' && value.fulfillment?.type === 'delivery' &&
        (!value.fulfillment.postalCode || !value.fulfillment.shippingZoneId || value.fulfillment.quotedShippingAmount === undefined)) {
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
  }).messages({ 'any.invalid': 'Fulfillment destination, pickup window, or gift card tender is invalid' }),

  posShiftOpen: Joi.object({
    warehouseId: uuid.optional(),
    openingFloat: decimalString({ maximum: 999999999.99 }).required(),
    openingNote: Joi.string().trim().max(500).allow('', null)
  }),

  shippingQuote: Joi.object({
    postalCode: Joi.string().trim().pattern(/^\d{5,10}$/).required(),
    items: Joi.array().items(Joi.object({
      productId: uuid.required(),
      quantity: Joi.number().integer().min(1).max(100000).required()
    }).unknown(false)).min(1).max(100).unique('productId').required()
  }),
  shippingZoneCreate: Joi.object({
    name: text(120).required(),
    postalPrefix: Joi.string().trim().pattern(/^\d{1,10}$/).required(),
    baseFee: decimalString().required(),
    perKgFee: decimalString().required(),
    etaMinDays: Joi.number().integer().min(0).max(90).required(),
    etaMaxDays: Joi.number().integer().min(Joi.ref('etaMinDays')).max(120).required(),
    active: Joi.boolean().default(true)
  }),
  posShiftNoteCreate: Joi.object({ note: text(1000).required() }),

  saleSplitBillCreate: Joi.object({
    warehouseId: uuid.required(),
    cashierShiftId: uuid.optional(),
    taxRate: decimalString({ maximum: 100 }).optional(),
    bills: Joi.array().items(Joi.object({
      label: text(80).required(),
      customerId: uuid.optional(),
      items: Joi.array().items(Joi.object({
        productId: uuid.required(), quantity: Joi.number().integer().min(1).max(100000).required(),
        serialNumbers: Joi.array().items(text(160)).unique().max(100000), note: optionalText(500)
      }).unknown(false)).min(1).max(100).unique('productId').required(),
      paymentMethod: Joi.string().valid('cash', 'bank_transfer', 'card', 'qris', 'edc', 'mixed').default('cash'),
      amountPaid: saleAmount().required(),
      paymentTenders: Joi.when('paymentMethod', {
        is: 'mixed', then: Joi.array().items(Joi.object({
          method: Joi.string().valid('cash', 'qris', 'edc').required(), amount: positiveSaleAmount.required()
        }).unknown(false)).min(2).max(3).required(), otherwise: Joi.forbidden()
      })
    }).unknown(false).custom((bill, helpers) => {
      if (bill.paymentMethod === 'mixed' && Number(bill.amountPaid) !== bill.paymentTenders.reduce((sum, tender) => sum + Number(tender.amount), 0)) {
        return helpers.error('any.invalid');
      }
      return bill;
    })).min(2).max(8).required()
  }).unknown(false).custom((value, helpers) => {
    const productIds = value.bills.flatMap((bill) => bill.items.map((item) => item.productId));
    if (new Set(productIds).size !== productIds.length) return helpers.error('any.invalid');
    return value;
  }),
  posShiftClose: Joi.object({
    countedCash: decimalString({ maximum: 999999999.99 }).required(),
    cashDenominations: Joi.array().items(Joi.object({
      denomination: Joi.number().valid(100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000).required(),
      count: Joi.number().integer().min(0).max(1000000).required()
    })).min(1).max(10).unique('denomination'),
    closingNote: Joi.string().trim().max(500).allow('', null)
  }),
  posListQuery: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20)
  }),
  saleMineList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string().valid('waiting', 'done', 'failed', 'voided')
  }),
  publicOrderTrackingToken: Joi.object({
    token: Joi.string().trim().pattern(/^[A-Za-z0-9_-]{40,64}$/).required()
  }),
  publicCareerApplication: Joi.object({
    openingId: uuid.required(),
    fullName: text(160).required(),
    email: Joi.string().trim().lowercase().email().max(254).required(),
    phone: Joi.string().trim().max(30).allow('', null),
    privacyConsent: Joi.boolean().valid(true).required(),
    website: Joi.string().max(200).allow('')
  }),
  publicCareerToken: Joi.object({
    token: Joi.string().pattern(/^[A-Za-z0-9_-]{43}$/).required()
  }),
  publicQueueEstimateParams: Joi.object({ branchId: uuid.required() }),
  saleSearch: Joi.object({
    q: Joi.string().trim().min(3).max(120).required(),
    limit: Joi.number().integer().min(1).max(50).default(20)
  }),
  saleHandoff: Joi.object({ toShiftId: uuid.required(), reason: text(500).required() }),
  saleHandoffDecisionParams: Joi.object({ handoffId: uuid.required() }),
  saleHandoffDecision: Joi.object({ decision: Joi.string().valid('accepted', 'rejected').required(), decisionNote: text(500).allow('').default('') }),
  saleInternalNote: Joi.object({ note: text(2000).required() }),
  posGiftCardCreate: Joi.object({
    amount: positiveAmount.required(),
    expiresAt: Joi.date().iso().greater('now').optional(),
    customerId: uuid.optional(),
    paymentMethod: Joi.string().valid('cash', 'qris', 'edc').required(),
    paymentConfirmed: Joi.boolean().default(false)
  }).custom((value, helpers) =>
    ['qris', 'edc'].includes(value.paymentMethod) && !value.paymentConfirmed
      ? helpers.error('any.invalid')
      : value
  ).messages({ 'any.invalid': 'Konfirmasikan pembayaran QRIS atau EDC sebelum menerbitkan gift card' }),
  posGiftCardLookup: Joi.object({
    code: Joi.string().trim().uppercase().length(40).pattern(/^[A-F0-9]{40}$/).required()
  }),
  posGiftCardList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20)
  }),
  posPromotionCreate: Joi.object({
    name: text(120).required(),
    code: Joi.string().trim().uppercase().max(40).pattern(/^[A-Z0-9_-]+$/).allow(null, ''),
    promotionType: Joi.string().valid('percent', 'amount', 'fixed_price', 'bundle_amount').required(),
    value: decimalString({ maximum: 99999999.99 }).required(),
    productId: uuid.when('promotionType', { is: 'fixed_price', then: Joi.required(), otherwise: Joi.optional() }),
    bundleItems: Joi.array().items(Joi.object({
      productId: uuid.required(),
      quantity: Joi.number().integer().min(1).max(100000).required()
    }).required()).min(1).max(20).unique('productId').when('promotionType', {
      is: 'bundle_amount',
      then: Joi.required(),
      otherwise: Joi.forbidden()
    }),
    minimumSubtotal: decimalString({ maximum: 999999999.99 }).default('0'),
    stackable: Joi.boolean().default(false),
    startsAt: Joi.date().iso().required(),
    endsAt: Joi.date().iso().greater(Joi.ref('startsAt')).required(),
    maxRedemptions: Joi.number().integer().min(1).max(10000000).allow(null),
    active: Joi.boolean().default(true)
  }).custom((value, helpers) => (
    (value.promotionType === 'percent' && Number(value.value) > 100) ||
    (value.promotionType === 'bundle_amount' && (value.stackable || value.code))
      ? helpers.error('any.invalid')
      : value
  )).messages({ 'any.invalid': 'Promotion percent cannot exceed 100; bundles cannot stack or use coupon codes' }),
  posBusinessPolicyUpdate: Joi.object({
    currencyPerPoint: positiveAmount.required(),
    spendPerEarnedPoint: positiveAmount.required(),
    silverTierPoints: Joi.number().integer().min(1).max(2147483647).required(),
    goldTierPoints: Joi.number().integer().min(1).max(2147483647).required(),
    platinumTierPoints: Joi.number().integer().min(1).max(2147483647).required(),
    minimumMarginPercent: Joi.number().min(0).max(100).precision(2).optional()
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
    customerId: uuid.optional(),
    warehouseId: uuid.optional(),
    channel: Joi.string().valid('in_store', 'online', 'phone', 'marketplace').optional(),
    active: Joi.boolean().optional()
  }),
  posPriceQuote: Joi.object({
    productIds: Joi.array().items(uuid).min(1).max(100).unique().required(),
    customerId: uuid.optional(),
    warehouseId: uuid.optional(),
    channel: Joi.string().valid('in_store', 'online', 'phone', 'marketplace').default('in_store')
  }),
  posPriceSimulation: Joi.object({
    productId: uuid.required(),
    unitPrice: positiveAmount.required(),
    expectedMonthlyUnits: Joi.number().positive().max(10000000).optional(),
    priceElasticity: Joi.number().min(-5).max(0).optional()
  }).and('expectedMonthlyUnits', 'priceElasticity'),
  posPriceRuleCreate: Joi.object({
    productId: uuid.required(),
    customerId: uuid.allow(null).optional(),
    warehouseId: uuid.allow(null).optional(),
    channel: Joi.string().valid('in_store', 'online', 'phone', 'marketplace').required(),
    unitPrice: decimalString({ maximum: 99999999.99 }).required(),
    minimumQuantity: Joi.number().integer().min(1).max(100000).default(1),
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
  posPaymentDisputeList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string().valid('open', 'submitted', 'won', 'lost', 'withdrawn').optional()
  }),
  posPaymentDisputeCreate: Joi.object({
    saleId: uuid.optional(),
    paymentReference: text(160).required(),
    providerReference: text(160).optional(),
    paymentMethod: Joi.string().valid('qris', 'edc', 'card', 'bank_transfer', 'other').required(),
    amount: positiveAmount.required(),
    reason: multilineText(500).required(),
    evidenceSummary: multilineText(2000).required(),
    responseDueAt: Joi.date().iso().required()
  }),
  posPaymentDisputeStatus: Joi.object({
    status: Joi.string().valid('submitted', 'won', 'lost', 'withdrawn').required(),
    resolutionNote: multilineText(1000).optional()
  }).custom((value, helpers) =>
    ['won', 'lost', 'withdrawn'].includes(value.status) && !value.resolutionNote
      ? helpers.error('any.invalid')
      : value
  ).messages({ 'any.invalid': 'Catatan hasil penyelesaian wajib diisi untuk status akhir' }),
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
  notificationList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    unreadOnly: Joi.boolean().default(false)
  }),
  notificationRead: Joi.object({
    id: uuid.required()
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
    date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
    branchId: uuid.optional()
  }),

  monthlyReport: Joi.object({
    month: Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])$/).required(),
    branchId: uuid.optional()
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
  auditLogExport: Joi.object({
    userId: uuid.optional(),
    action: Joi.string().trim().min(1).max(120).optional(),
    resourceType: Joi.string().trim().min(1).max(80).optional(),
    outcome: Joi.string().valid('success', 'failure').optional(),
    from: isoDate.required(),
    to: isoDate.required()
  }).custom((value, helpers) => {
    const from = Date.parse(`${value.from}T00:00:00.000Z`);
    const to = Date.parse(`${value.to}T00:00:00.000Z`);
    if (from > to) return helpers.error('date.range');
    if (to - from > 365 * 24 * 60 * 60 * 1000) return helpers.error('date.tooLarge');
    return value;
  }).messages({
    'date.range': '"from" must be earlier than "to"',
    'date.tooLarge': 'Audit export range cannot exceed 366 days'
  }),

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
    branchCode: text(80).allow(null, ''),
    costCenterCode: text(80).allow(null, ''),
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
    branchCode: text(80).allow(null, ''),
    costCenterCode: text(80).allow(null, ''),
    jobTitle: text(120),
    employmentType: Joi.string().valid('permanent', 'contract', 'part_time', 'intern'),
    hireDate: isoDate,
    terminationDate: isoDate.allow(null),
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
  hrisPayrollFinanceSettings: Joi.object({
    componentAccounts: Joi.object({
      salary: Joi.string().trim().min(1).max(20).required(),
      allowance: Joi.string().trim().min(1).max(20),
      overtime: Joi.string().trim().min(1).max(20).required(),
      employer_contribution: Joi.string().trim().min(1).max(20).required(),
      employer_contribution_payable: Joi.string().trim().min(1).max(20).required(),
      employee_deductions: Joi.string().trim().min(1).max(20).required(),
      net_payable: Joi.string().trim().min(1).max(20).required()
    }).required(),
    allocationRules: Joi.object().unknown(true).required()
  }),
  hrisPayrollJournalReversal: Joi.object({ reason: Joi.string().trim().min(5).max(1000).required() }),
  hrisPayrollBankReconciliation: Joi.object({
    statementTotal: Joi.number().min(0).precision(2).required(),
    reference: Joi.string().trim().max(160).allow('', null)
  }),
  hrisPayrollBankReconciliationLines: Joi.object({ lines: Joi.array().items(Joi.object({ employeeId: uuid.required(), statementAmount: Joi.number().min(0).precision(2).required(), reference: Joi.string().trim().max(160).allow(null,'') })).min(1).max(1000).required() }),
  hrisPayrollPaymentStatus: Joi.object({
    status: Joi.string().valid('pending', 'paid', 'failed').required(),
    reference: Joi.string().trim().max(160).allow('', null),
    note: Joi.string().trim().max(500).allow('', null)
  }),
  hrisPayrollCloseMonth: Joi.object({ month: Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])-01$/).required() }),
  hrisPayrollChecklistUpdate: Joi.object({ tasks: Joi.array().items(Joi.object({
    key: Joi.string().valid('payroll_approved','journal_posted','bank_reconciled','deductions_reviewed','payments_updated').required(),
    complete: Joi.boolean().required()
  })).min(1).max(5).required() }),
  hrisWorkforceBudget: Joi.object({
    periodStart: isoDate.required(), periodEnd: isoDate.required(), branchCode: text(80).allow(null, ''),
    department: text(100).required(), costCenterCode: text(80).allow(null, ''),
    payrollBudget: Joi.number().min(0).precision(2).required(), headcountBudget: Joi.number().integer().min(0).required(),
    trainingBudget: Joi.number().min(0).precision(2).default(0), recruitmentBudget: Joi.number().min(0).precision(2).default(0)
  }).custom((value, helpers) => value.periodStart > value.periodEnd ? helpers.error('date.range') : value),
  hrisFinanceRange: Joi.object({ from: isoDate.required(), to: isoDate.required() }).custom((value, helpers) => value.from > value.to ? helpers.error('date.range') : value),
  hrisCompensationChange: Joi.object({ employeeId: uuid.required(), newSalary: decimalString().required(), newAllowance: decimalString(), effectiveDate: Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])-01$/).required(), reason: Joi.string().trim().min(5).max(1000).required() }),
  hrisCompensationDecision: Joi.object({ decision: Joi.string().valid('approved','rejected').required(), decisionNote: Joi.string().trim().max(1000).allow(null,'') }),
  hrisRaiseSimulation: Joi.object({ percent: Joi.number().min(-100).max(500).required(), department: text(100).allow(null,''), branchCode: text(80).allow(null,''), headcount: Joi.number().integer().min(0).default(0) }),
  hrisLiabilitySettle: Joi.object({ settledAmount: Joi.number().min(0).precision(2).required(), dueDate: isoDate.allow(null), reference: Joi.string().trim().max(160).allow(null,'') }),
  hrisPayrollCorrection: Joi.object({ description: text(500).required(), reason: Joi.string().trim().min(5).max(1000).required(), lines: Joi.array().items(Joi.object({
    accountCode: text(20).required(), description: text(300).allow(null,''), debit: Joi.number().min(0).precision(2).default(0), credit: Joi.number().min(0).precision(2).default(0)
  }).custom((line, helpers) => (Number(line.debit) > 0) !== (Number(line.credit) > 0) ? line : helpers.error('object.missing'))).min(2).max(100).required() }),
  hrisPeriodReopen: Joi.object({ month: Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])-01$/).required(), reason: Joi.string().trim().min(5).max(1000).required() }),
  hrisRecruitmentBudget: Joi.object({ approvedBudget: Joi.number().min(0).precision(2).required(), actualCost: Joi.number().min(0).precision(2).default(0) }),
  hrisTrainingCost: Joi.object({ budgetAmount: Joi.number().min(0).precision(2).required(), actualCost: Joi.number().min(0).precision(2).required() }),
  hrisExpiryWindow: Joi.object({ withinDays: Joi.number().integer().min(1).max(365).default(60) }),
  hrisExpensePolicy: Joi.object({ category: text(80).required(), department: text(100).allow(null,''), jobTitle: text(120).allow(null,''),
    maxAmount: Joi.number().min(0).precision(2).required(), monthlyLimit: Joi.number().min(0).precision(2).allow(null),
    requiresReceipt: Joi.boolean().default(true), effectiveFrom: isoDate.required(), effectiveTo: isoDate.allow(null), expenseAccountCode: text(20).allow(null,'') }),
  hrisExpenseApprovalTier: Joi.object({ minAmount: Joi.number().min(0).precision(2).default(0), maxAmount: Joi.number().min(0).precision(2).allow(null), approverRole: text(50).required(), step: Joi.number().integer().min(1).max(10).required() }),
  hrisTravelAdvance: Joi.object({ employeeId: uuid.required(), purpose: text(500).required(), destination: text(160).required(), startDate: isoDate.required(), endDate: isoDate.required(), amount: Joi.number().positive().precision(2).required() }).custom((value, helpers) => value.startDate > value.endDate ? helpers.error('date.range') : value),
  hrisTravelSettlement: Joi.object({ accountedAmount: Joi.number().min(0).precision(2).required(), returnedAmount: Joi.number().min(0).precision(2).required(), notes: text(1000).allow(null,'') }),
  hrisTravelDecision: Joi.object({ decision: Joi.string().valid('approved','rejected','paid').required() }),
  hrisTravelPolicy: Joi.object({ roleCode: text(50).allow(null,''), destinationRegion: text(80).allow(null,''), dailyLimit: Joi.number().min(0).precision(2).required(), requiresReceipts: Joi.boolean().default(true), effectiveFrom: isoDate.required(), effectiveTo: isoDate.allow(null) }),
  hrisEmployeeLoan: Joi.object({ employeeId: uuid.required(), principal: Joi.number().positive().precision(2).required(), installmentAmount: Joi.number().positive().precision(2).required(), startMonth: Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])-01$/).required(), reason: Joi.string().trim().min(5).max(500).required() }),
  hrisBenefitPlan: Joi.object({ code: text(50).required(), name: text(120).required(), category: text(40).required(), eligibility: Joi.object().unknown(true).default({}), employerCost: Joi.number().min(0).precision(2).default(0), employeeCost: Joi.number().min(0).precision(2).default(0) }),
  hrisEmployeeBenefit: Joi.object({ employeeId: uuid.required(), benefitPlanId: uuid.required(), dependentCount: Joi.number().integer().min(0).max(20).default(0), effectiveFrom: isoDate.required(), metadata: Joi.object().unknown(true).default({}) }),
  hrisBenefitInvoice: Joi.object({ benefitPlanId: uuid.required(), periodStart: isoDate.required(), periodEnd: isoDate.required(), vendorReference: text(160).required(), billedAmount: Joi.number().min(0).precision(2).required() }).custom((value, helpers) => value.periodStart > value.periodEnd ? helpers.error('date.range') : value),
  hrisMarkInvoicePaid: Joi.object({ reference: text(160).allow(null,'') }),
  hrisTeamLeaveBlock: Joi.object({ branchId: uuid.allow(null, ''), department: text(120).allow(null, ''), startsOn: isoDate.required(), endsOn: isoDate.required(), name: text(160).required() })
    .custom((value, helpers) => (value.endsOn < value.startsOn ? helpers.message('Tanggal selesai tidak boleh sebelum tanggal mulai') : value)),
  hrisLeaveCarryoverRule: Joi.object({ leavePolicyId: uuid.required(), maxDays: Joi.number().min(0).max(366).required(), expiryMonths: Joi.number().integer().min(1).max(24).required() }),
  hrisOfferTemplate: Joi.object({ code: Joi.string().trim().pattern(/^[A-Za-z0-9_.-]{2,60}$/).required(), name: text(140).required(), body: Joi.string().trim().min(1).max(20000).required(), fields: Joi.array().items(text(80)).max(50).default([]) }),
  hrisRecruitmentOffer: Joi.object({ candidateId: uuid.required(), templateId: uuid.allow(null), offerData: Joi.object().unknown(true).default({}) }),
  hrisRecruitmentOfferDecision: Joi.object({ decision: Joi.string().valid('approved', 'declined', 'withdrawn').required(), note: Joi.string().trim().max(2000).allow(null, '') }),
  hrisPerformanceCalibration: Joi.object({
    cycleId: uuid.required(), employeeId: uuid.required(), department: text(120).allow(null, ''),
    originalScore: Joi.number().min(0).max(100).required(), calibratedScore: Joi.number().min(0).max(100).required(), reason: Joi.string().trim().min(3).max(4000).required()
  }),
  hrisCandidateReference: Joi.object({ candidateId: uuid.required(), referenceName: text(160).required(), relationship: text(120).required(), contactNote: Joi.string().trim().max(2000).allow(null, ''), notes: Joi.string().trim().max(4000).allow(null, ''), result: Joi.string().valid('pending', 'satisfactory', 'concern', 'unavailable').default('pending') }),
  hrisTaxDocument: Joi.object({ employeeId: uuid.required(), documentType: text(60).required(), documentNumber: text(80).allow(null,''), documentDate: isoDate.allow(null), expiresAt: isoDate.allow(null), storageKey: text(500).allow(null,'') }),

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
    sourceDetail: text(160).allow(null, ''),
    referredByEmployeeId: uuid.allow(null),
    notes: Joi.string().trim().max(2000).allow(null, '')
  }),

  hrisCandidateUpdate: Joi.object({
    stage: Joi.string().valid('applied', 'screening', 'interview', 'offer', 'hired', 'rejected'),
    notes: Joi.string().trim().max(2000).allow(null, ''),
    closureReason: Joi.string().trim().max(500).allow(null, '')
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
