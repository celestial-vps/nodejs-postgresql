import { DataTypes } from 'sequelize';
import { decryptField } from '../utils/field-crypto.js';
import { sequelize } from './database.js';

export const UserRole = sequelize.define('UserRole', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  code: { type: DataTypes.STRING(50), allowNull: false, unique: true },
  name: { type: DataTypes.STRING(100), allowNull: false },
  permissions: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'user_roles', underscored: true, timestamps: true });

export const User = sequelize.define('User', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  name: { type: DataTypes.STRING(120), allowNull: false },
  email: { type: DataTypes.STRING(254), allowNull: false, unique: true },
  passwordHash: { type: DataTypes.STRING(100), allowNull: false, field: 'password_hash' },
  role: { type: DataTypes.STRING(50), allowNull: false, defaultValue: 'kasir' },
  roleId: { type: DataTypes.UUID, allowNull: true, field: 'role_id' },
  phone: { type: DataTypes.STRING(30), allowNull: true },
  employeeCode: { type: DataTypes.STRING(40), allowNull: true, field: 'employee_code' },
  territory: { type: DataTypes.STRING(160), allowNull: true },
  commissionRate: { type: DataTypes.DECIMAL(5, 2), allowNull: true, field: 'commission_rate' },
  maxTransactionAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'max_transaction_amount' },
  imageUrl: { type: DataTypes.STRING(500), allowNull: true, field: 'image_url' },
  mfaEnabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'mfa_enabled' },
  mfaSecretEncrypted: { type: DataTypes.TEXT, allowNull: true, field: 'mfa_secret_encrypted' },
  mfaLastCounter: { type: DataTypes.BIGINT, allowNull: true, field: 'mfa_last_counter' },
  authVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'auth_version' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'users', underscored: true, timestamps: true });

export const SupportKnowledgeArticle = sequelize.define('SupportKnowledgeArticle', {
  id: { type: DataTypes.UUID, primaryKey: true },
  title: { type: DataTypes.STRING(180), allowNull: false },
  summary: { type: DataTypes.STRING(500), allowNull: false, defaultValue: '' },
  content: { type: DataTypes.TEXT, allowNull: false },
  category: { type: DataTypes.STRING(80), allowNull: false },
  tags: { type: DataTypes.ARRAY(DataTypes.TEXT), allowNull: false, defaultValue: [] },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'draft' },
  authorId: { type: DataTypes.UUID, allowNull: true, field: 'author_id' },
  publishedAt: { type: DataTypes.DATE, allowNull: true, field: 'published_at' }
}, {
  tableName: 'support_knowledge_articles',
  underscored: true,
  timestamps: true,
  indexes: [
    { fields: ['category', 'status'] },
    { fields: ['tags'], using: 'gin' }
  ]
});

export const StoreBranch = sequelize.define('StoreBranch', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  code: { type: DataTypes.STRING(40), allowNull: false, unique: true },
  name: { type: DataTypes.STRING(160), allowNull: false },
  address: { type: DataTypes.STRING(500), allowNull: true },
  phone: { type: DataTypes.STRING(30), allowNull: true },
  timezone: { type: DataTypes.STRING(80), allowNull: false, defaultValue: 'Asia/Jakarta' },
  geofenceLatitude: { type: DataTypes.DECIMAL(10, 7), allowNull: true, field: 'geofence_latitude' },
  geofenceLongitude: { type: DataTypes.DECIMAL(10, 7), allowNull: true, field: 'geofence_longitude' },
  geofenceRadiusMeters: { type: DataTypes.INTEGER, allowNull: true, field: 'geofence_radius_meters' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  // Columns added by later migrations.
  legalEntityId: { type: DataTypes.UUID, allowNull: true, field: 'legal_entity_id' }
}, { tableName: 'store_branches', underscored: true, timestamps: true });

export const BranchOperatingExpense = sequelize.define('BranchOperatingExpense', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  category: { type: DataTypes.STRING(40), allowNull: false },
  description: { type: DataTypes.STRING(300), allowNull: false },
  amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  expenseDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'expense_date' },
  reference: { type: DataTypes.STRING(120), allowNull: true },
  notes: { type: DataTypes.STRING(1000), allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'branch_operating_expenses', underscored: true, timestamps: true });

export const BranchBudget = sequelize.define('BranchBudget', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  budgetMonth: { type: DataTypes.DATEONLY, allowNull: false, field: 'budget_month' },
  category: { type: DataTypes.STRING(40), allowNull: false },
  budgetAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'budget_amount' },
  notes: { type: DataTypes.STRING(1000), allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, {
  tableName: 'branch_budgets',
  underscored: true,
  timestamps: true,
  indexes: [{ unique: true, fields: ['branch_id', 'budget_month', 'category'] }]
});

export const UserBranchAccess = sequelize.define('UserBranchAccess', {
  userId: { type: DataTypes.UUID, primaryKey: true, field: 'user_id' },
  branchId: { type: DataTypes.UUID, primaryKey: true, field: 'branch_id' },
  // Columns added by later migrations.
  createdAt: { type: DataTypes.DATE, allowNull: true, field: 'created_at' }
}, { tableName: 'user_branch_access', underscored: true, timestamps: false });

export const UserBranchAccessHistory = sequelize.define('UserBranchAccessHistory', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  targetUserId: { type: DataTypes.UUID, allowNull: false, field: 'target_user_id' },
  actorUserId: { type: DataTypes.UUID, allowNull: true, field: 'actor_user_id' },
  action: { type: DataTypes.STRING(20), allowNull: false },
  previousBranchIds: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'previous_branch_ids' },
  newBranchIds: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'new_branch_ids' },
  changeReason: { type: DataTypes.STRING(1000), allowNull: false, field: 'change_reason' }
}, { tableName: 'user_branch_access_history', underscored: true, timestamps: true, updatedAt: false });

export const UserBranchPermission = sequelize.define('UserBranchPermission', {
  userId: { type: DataTypes.UUID, primaryKey: true, field: 'user_id' },
  branchId: { type: DataTypes.UUID, primaryKey: true, field: 'branch_id' },
  actions: { type: DataTypes.ARRAY(DataTypes.STRING(20)), allowNull: false, defaultValue: [] },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'user_branch_permissions', underscored: true, timestamps: true });

export const BranchDailyClosure = sequelize.define('BranchDailyClosure', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  businessDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'business_date' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'closed' },
  summary: { type: DataTypes.JSONB, allowNull: false },
  closingNote: { type: DataTypes.STRING(1000), allowNull: true, field: 'closing_note' },
  closedBy: { type: DataTypes.UUID, allowNull: false, field: 'closed_by' },
  closedAt: { type: DataTypes.DATE, allowNull: false, field: 'closed_at' }
}, { tableName: 'branch_daily_closures', underscored: true, timestamps: true });

export const MfaRecoveryCode = sequelize.define('MfaRecoveryCode', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
  codeHash: { type: DataTypes.STRING(64), allowNull: false, field: 'code_hash' },
  usedAt: { type: DataTypes.DATE, allowNull: true, field: 'used_at' }
}, {
  tableName: 'mfa_recovery_codes',
  underscored: true,
  timestamps: true,
  indexes: [
    { unique: true, fields: ['user_id', 'code_hash'] },
    { fields: ['user_id'], where: { used_at: null } }
  ]
});

export const Product = sequelize.define('Product', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  name: { type: DataTypes.STRING(160), allowNull: false },
  sku: { type: DataTypes.STRING(80), allowNull: false, unique: true },
  barcode: { type: DataTypes.STRING(120), allowNull: true, unique: true },
  category: { type: DataTypes.STRING(100), allowNull: false },
  categoryId: { type: DataTypes.UUID, allowNull: true, field: 'category_id' },
  parentProductId: { type: DataTypes.UUID, allowNull: true, field: 'parent_product_id' },
  variantAttributes: { type: DataTypes.JSONB, allowNull: false, defaultValue: {}, field: 'variant_attributes' },
  vendorId: { type: DataTypes.UUID, allowNull: true, field: 'vendor_id' },
  brand: { type: DataTypes.STRING(100), allowNull: true },
  description: { type: DataTypes.TEXT, allowNull: true },
  warrantyDays: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'warranty_days' },
  shippingWeightKg: { type: DataTypes.DECIMAL(10, 3), allowNull: false, defaultValue: 0, field: 'shipping_weight_kg' },
  salePrice: { type: DataTypes.DECIMAL(19, 2), allowNull: false, field: 'sale_price' },
  costPrice: { type: DataTypes.DECIMAL(19, 2), allowNull: false, field: 'cost_price' },
  stock: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  trackingMode: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'none', field: 'tracking_mode' },
  minStock: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'min_stock' },
  unit: { type: DataTypes.STRING(30), allowNull: false },
  imageUrl: { type: DataTypes.STRING(500), allowNull: true, field: 'image_url' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'products', underscored: true, timestamps: true });

export const ProductVariant = sequelize.define('ProductVariant', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  variantProductId: { type: DataTypes.UUID, allowNull: false, unique: true, field: 'variant_product_id' },
  attributes: { type: DataTypes.JSONB, allowNull: false, defaultValue: {}, field: 'attributes' }
}, {
  tableName: 'product_variants', underscored: true, timestamps: true,
  indexes: [{ unique: true, fields: ['product_id', 'attributes'] }]
});

export const ProductUnitConversion = sequelize.define('ProductUnitConversion', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  unitName: { type: DataTypes.STRING(30), allowNull: false, field: 'unit_name' },
  baseQuantity: { type: DataTypes.INTEGER, allowNull: false, field: 'base_quantity' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'product_unit_conversions', underscored: true, timestamps: true });

export const UnitOfMeasure = sequelize.define('UnitOfMeasure', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  code: { type: DataTypes.STRING(30), allowNull: false, unique: true },
  name: { type: DataTypes.STRING(80), allowNull: false },
  dimension: { type: DataTypes.STRING(40), allowNull: false },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'units_of_measure', underscored: true, timestamps: true });

export const UnitConversion = sequelize.define('UnitConversion', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  fromUnitId: { type: DataTypes.UUID, allowNull: false, field: 'from_unit_id' },
  toUnitId: { type: DataTypes.UUID, allowNull: false, field: 'to_unit_id' },
  factor: { type: DataTypes.DECIMAL(18, 8), allowNull: false }
}, { tableName: 'unit_conversions', underscored: true, timestamps: true });

export const VendorProductPrice = sequelize.define('VendorProductPrice', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  vendorId: { type: DataTypes.UUID, allowNull: false, field: 'vendor_id' },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  unitCost: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'unit_cost' }
}, { tableName: 'vendor_product_prices', underscored: true, timestamps: true, updatedAt: 'updatedAt', createdAt: false });

export const ProductBarcodeAlias = sequelize.define('ProductBarcodeAlias', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  barcode: { type: DataTypes.STRING(120), allowNull: false },
  label: { type: DataTypes.STRING(80), allowNull: true },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, {
  tableName: 'product_barcode_aliases',
  underscored: true,
  timestamps: true,
  indexes: [{ unique: true, fields: ['barcode'], where: { active: true } }]
});

export const Customer = sequelize.define('Customer', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  name: { type: DataTypes.STRING(160), allowNull: false },
  userId: { type: DataTypes.UUID, allowNull: true, field: 'user_id' },
  phone: { type: DataTypes.STRING(30), allowNull: true },
  email: { type: DataTypes.STRING(254), allowNull: true },
  address: { type: DataTypes.STRING(500), allowNull: true },
  notes: { type: DataTypes.TEXT, allowNull: true },
  customerCode: { type: DataTypes.STRING(40), allowNull: true, field: 'customer_code' },
  customerType: { type: DataTypes.STRING(20), allowNull: true, field: 'customer_type' },
  companyName: { type: DataTypes.STRING(160), allowNull: true, field: 'company_name' },
  latitude: { type: DataTypes.DECIMAL(9, 6), allowNull: true },
  longitude: { type: DataTypes.DECIMAL(9, 6), allowNull: true },
  loyaltyPoints: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'loyalty_points' },
  membershipTier: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'standard', field: 'membership_tier' },
  storeCreditBalance: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0, field: 'store_credit_balance' },
  creditLimit: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'credit_limit' },
  creditTermDays: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 30, field: 'credit_term_days' },
  imageUrl: { type: DataTypes.STRING(500), allowNull: true, field: 'image_url' },
  salesmanId: { type: DataTypes.UUID, allowNull: true, field: 'salesman_id' },
  // Encrypted at rest (utils/field-crypto.js); repositories encrypt on write, these getters decrypt on read.
  npwp: { type: DataTypes.STRING(512), allowNull: true, get() { return decryptField(this.getDataValue('npwp')); } },
  nik: { type: DataTypes.STRING(512), allowNull: true, get() { return decryptField(this.getDataValue('nik')); } },
  nitku: { type: DataTypes.STRING(512), allowNull: true, get() { return decryptField(this.getDataValue('nitku')); } },
  npwpHash: { type: DataTypes.STRING(64), allowNull: true, field: 'npwp_hash' },
  nikHash: { type: DataTypes.STRING(64), allowNull: true, field: 'nik_hash' },
  taxName: { type: DataTypes.STRING(160), allowNull: true, field: 'tax_name' },
  taxAddress: { type: DataTypes.STRING(500), allowNull: true, field: 'tax_address' },
  isPkp: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_pkp' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'customers', underscored: true, timestamps: true });

export const CustomerOrderSchedule = sequelize.define('CustomerOrderSchedule', {
  id: { type: DataTypes.UUID, primaryKey: true },
  customerId: { type: DataTypes.UUID, allowNull: false, field: 'customer_id' },
  name: { type: DataTypes.STRING(120), allowNull: false },
  frequency: { type: DataTypes.STRING(8), allowNull: false },
  intervalCount: { type: DataTypes.INTEGER, allowNull: false, field: 'interval_count' },
  anchorDay: { type: DataTypes.SMALLINT, allowNull: false, field: 'anchor_day' },
  items: { type: DataTypes.JSONB, allowNull: false },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  nextRunAt: { type: DataTypes.DATE, allowNull: false, field: 'next_run_at' }
}, { tableName: 'customer_order_schedules', underscored: true, timestamps: true });

export const CustomerOrderDraft = sequelize.define('CustomerOrderDraft', {
  id: { type: DataTypes.UUID, primaryKey: true },
  scheduleId: { type: DataTypes.UUID, allowNull: false, field: 'schedule_id' },
  customerId: { type: DataTypes.UUID, allowNull: false, field: 'customer_id' },
  scheduledFor: { type: DataTypes.DATE, allowNull: false, field: 'scheduled_for' },
  items: { type: DataTypes.JSONB, allowNull: false },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' }
}, {
  tableName: 'customer_order_drafts',
  underscored: true,
  timestamps: true,
  indexes: [{ unique: true, fields: ['schedule_id', 'scheduled_for'] }]
});

export const Vendor = sequelize.define('Vendor', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  portalUserId: { type: DataTypes.UUID, allowNull: true, unique: true, field: 'portal_user_id' },
  name: { type: DataTypes.STRING(160), allowNull: false },
  phone: { type: DataTypes.STRING(30), allowNull: true },
  email: { type: DataTypes.STRING(254), allowNull: true },
  address: { type: DataTypes.STRING(500), allowNull: true },
  notes: { type: DataTypes.TEXT, allowNull: true },
  // Encrypted at rest (utils/field-crypto.js); repositories encrypt on write, these getters decrypt on read.
  npwp: { type: DataTypes.STRING(512), allowNull: true, get() { return decryptField(this.getDataValue('npwp')); } },
  nik: { type: DataTypes.STRING(512), allowNull: true, get() { return decryptField(this.getDataValue('nik')); } },
  nitku: { type: DataTypes.STRING(512), allowNull: true, get() { return decryptField(this.getDataValue('nitku')); } },
  npwpHash: { type: DataTypes.STRING(64), allowNull: true, field: 'npwp_hash' },
  nikHash: { type: DataTypes.STRING(64), allowNull: true, field: 'nik_hash' },
  taxName: { type: DataTypes.STRING(160), allowNull: true, field: 'tax_name' },
  taxAddress: { type: DataTypes.STRING(500), allowNull: true, field: 'tax_address' },
  isPkp: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_pkp' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'vendors', underscored: true, timestamps: true });

export const RawMaterial = sequelize.define('RawMaterial', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  sku: { type: DataTypes.STRING(80), allowNull: false, unique: true },
  barcode: { type: DataTypes.STRING(120), allowNull: true, unique: true },
  name: { type: DataTypes.STRING(160), allowNull: false },
  category: { type: DataTypes.STRING(100), allowNull: false },
  unit: { type: DataTypes.STRING(30), allowNull: false },
  stock: { type: DataTypes.DECIMAL(12, 3), allowNull: false, defaultValue: 0 },
  reorderLevel: { type: DataTypes.DECIMAL(12, 3), allowNull: false, defaultValue: 0, field: 'reorder_level' },
  unitCost: { type: DataTypes.DECIMAL(19, 2), allowNull: false, field: 'unit_cost' },
  trackingMode: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'none', field: 'tracking_mode' },
  storageLocation: { type: DataTypes.STRING(160), allowNull: true, field: 'storage_location' },
  preferredVendorId: { type: DataTypes.UUID, allowNull: true, field: 'preferred_vendor_id' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'raw_materials', underscored: true, timestamps: true });

export const SupplierCostChangeRequest = sequelize.define('SupplierCostChangeRequest', {
  id: { type: DataTypes.UUID, primaryKey: true },
  rawMaterialId: { type: DataTypes.UUID, allowNull: false, field: 'raw_material_id' },
  vendorId: { type: DataTypes.UUID, allowNull: false, field: 'vendor_id' },
  currentUnitCost: { type: DataTypes.DECIMAL(19, 2), allowNull: false, field: 'current_unit_cost' },
  proposedUnitCost: { type: DataTypes.DECIMAL(19, 2), allowNull: false, field: 'proposed_unit_cost' },
  changePercent: { type: DataTypes.DECIMAL(9, 4), allowNull: false, field: 'change_percent' },
  reason: { type: DataTypes.STRING(1000), allowNull: false },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' },
  requestedBy: { type: DataTypes.UUID, allowNull: false, field: 'requested_by' },
  reviewedBy: { type: DataTypes.UUID, allowNull: true, field: 'reviewed_by' },
  reviewNote: { type: DataTypes.STRING(1000), allowNull: true, field: 'review_note' },
  reviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'reviewed_at' }
}, { tableName: 'supplier_cost_change_requests', underscored: true, timestamps: true });

export const SupplierContract = sequelize.define('SupplierContract', {
  id: { type: DataTypes.UUID, primaryKey: true },
  vendorId: { type: DataTypes.UUID, allowNull: false, field: 'vendor_id' },
  contractNumber: { type: DataTypes.STRING(80), allowNull: false, field: 'contract_number' },
  title: { type: DataTypes.STRING(160), allowNull: false },
  startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
  endDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'end_date' },
  paymentTermDays: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'payment_term_days' },
  notes: { type: DataTypes.STRING(1000), allowNull: true },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'draft' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'supplier_contracts', underscored: true, timestamps: true });

export const SupplierContractLine = sequelize.define('SupplierContractLine', {
  id: { type: DataTypes.UUID, primaryKey: true },
  contractId: { type: DataTypes.UUID, allowNull: false, field: 'contract_id' },
  itemType: { type: DataTypes.STRING(20), allowNull: false, field: 'item_type' },
  productId: { type: DataTypes.UUID, allowNull: true, field: 'product_id' },
  rawMaterialId: { type: DataTypes.UUID, allowNull: true, field: 'raw_material_id' },
  unitCost: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'unit_cost' }
}, { tableName: 'supplier_contract_lines', underscored: true, timestamps: false });

export const Purchase = sequelize.define('Purchase', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  vendorId: { type: DataTypes.UUID, allowNull: false, field: 'vendor_id' },
  purchaseDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'purchase_date' },
  invoiceNumber: { type: DataTypes.STRING(120), allowNull: true, field: 'invoice_number' },
  total: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  notes: { type: DataTypes.TEXT, allowNull: true }
}, { tableName: 'purchases', underscored: true, timestamps: true });

export const PurchaseItem = sequelize.define('PurchaseItem', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  purchaseId: { type: DataTypes.UUID, allowNull: false, field: 'purchase_id' },
  rawMaterialId: { type: DataTypes.UUID, allowNull: false, field: 'raw_material_id' },
  materialName: { type: DataTypes.STRING(160), allowNull: false, field: 'material_name' },
  sku: { type: DataTypes.STRING(80), allowNull: false },
  quantity: { type: DataTypes.DECIMAL(12, 3), allowNull: false },
  unitCost: { type: DataTypes.DECIMAL(19, 2), allowNull: false, field: 'unit_cost' },
  lineTotal: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'line_total' },
  lotNumber: { type: DataTypes.STRING(100), allowNull: true, field: 'lot_number' },
  expiryDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'expiry_date' }
}, { tableName: 'purchase_items', underscored: true, timestamps: true });

export const PurchaseOrder = sequelize.define('PurchaseOrder', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  vendorId: { type: DataTypes.UUID, allowNull: false, field: 'vendor_id' },
  warehouseId: { type: DataTypes.UUID, allowNull: false, field: 'warehouse_id' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'draft' },
  orderDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'order_date' },
  expectedDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'expected_date' },
  supplierContractId: { type: DataTypes.UUID, allowNull: true, field: 'supplier_contract_id' },
  supplierPaymentTermDays: { type: DataTypes.INTEGER, allowNull: true, field: 'supplier_payment_term_days' },
  notes: { type: DataTypes.STRING(1000), allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'purchase_orders', underscored: true, timestamps: true });

export const SupplierPortalResponse = sequelize.define('SupplierPortalResponse', {
  id: { type: DataTypes.UUID, primaryKey: true },
  purchaseOrderId: { type: DataTypes.UUID, allowNull: false, unique: true, field: 'purchase_order_id' },
  vendorId: { type: DataTypes.UUID, allowNull: false, field: 'vendor_id' },
  supplierUserId: { type: DataTypes.UUID, allowNull: true, field: 'supplier_user_id' },
  status: { type: DataTypes.STRING(12), allowNull: false },
  expectedArrivalDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'expected_arrival_date' },
  asnNumber: { type: DataTypes.STRING(120), allowNull: true, field: 'asn_number' },
  asnItems: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'asn_items' },
  note: { type: DataTypes.STRING(1000), allowNull: true },
  idempotencyKey: { type: DataTypes.STRING(120), allowNull: false, unique: true, field: 'idempotency_key' },
  requestHash: { type: DataTypes.STRING(64), allowNull: false, field: 'request_hash' },
  respondedAt: { type: DataTypes.DATE, allowNull: false, field: 'responded_at' }
}, { tableName: 'supplier_portal_responses', underscored: true, timestamps: true });

export const PurchaseOrderLine = sequelize.define('PurchaseOrderLine', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  purchaseOrderId: { type: DataTypes.UUID, allowNull: false, field: 'purchase_order_id' },
  itemType: { type: DataTypes.STRING(20), allowNull: false, field: 'item_type' },
  productId: { type: DataTypes.UUID, allowNull: true, field: 'product_id' },
  rawMaterialId: { type: DataTypes.UUID, allowNull: true, field: 'raw_material_id' },
  orderedQuantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false, field: 'ordered_quantity' },
  receivedQuantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false, defaultValue: 0, field: 'received_quantity' },
  unitCost: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'unit_cost' }
}, { tableName: 'purchase_order_lines', underscored: true, timestamps: false });

export const PurchaseOrderReceipt = sequelize.define('PurchaseOrderReceipt', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  purchaseOrderId: { type: DataTypes.UUID, allowNull: false, field: 'purchase_order_id' },
  locationId: { type: DataTypes.UUID, allowNull: false, field: 'location_id' },
  invoiceNumber: { type: DataTypes.STRING(120), allowNull: true, field: 'invoice_number' },
  receivedDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'received_date' },
  landedCostAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0, field: 'landed_cost_amount' },
  landedCostBasis: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'value', field: 'landed_cost_basis' },
  evidenceUrls: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'evidence_urls' },
  notes: { type: DataTypes.STRING(1000), allowNull: true },
  receivedBy: { type: DataTypes.UUID, allowNull: true, field: 'received_by' },
  // Columns added by later migrations.
  createdAt: { type: DataTypes.DATE, allowNull: true, field: 'created_at' }
}, { tableName: 'purchase_order_receipts', underscored: true, timestamps: false });

export const PurchaseOrderReceiptLine = sequelize.define('PurchaseOrderReceiptLine', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  receiptId: { type: DataTypes.UUID, allowNull: false, field: 'receipt_id' },
  purchaseOrderLineId: { type: DataTypes.UUID, allowNull: false, field: 'purchase_order_line_id' },
  quantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false },
  unitCost: { type: DataTypes.DECIMAL(14, 4), allowNull: false, field: 'unit_cost' },
  baseUnitCost: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'base_unit_cost' },
  landedCostAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0, field: 'landed_cost_amount' },
  lotNumber: { type: DataTypes.STRING(100), allowNull: true, field: 'lot_number' },
  expiryDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'expiry_date' },
  serialNumbers: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'serial_numbers' }
}, { tableName: 'purchase_order_receipt_lines', underscored: true, timestamps: false });

export const SupplierReturn = sequelize.define('SupplierReturn', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' },
  vendorId: { type: DataTypes.UUID, allowNull: false, field: 'vendor_id' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'draft' },
  supplierReference: { type: DataTypes.STRING(120), allowNull: true, field: 'supplier_reference' },
  reason: { type: DataTypes.STRING(500), allowNull: false },
  notes: { type: DataTypes.STRING(1000), allowNull: true },
  resolutionNote: { type: DataTypes.STRING(500), allowNull: true, field: 'resolution_note' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  shippedAt: { type: DataTypes.DATE, allowNull: true, field: 'shipped_at' },
  resolvedAt: { type: DataTypes.DATE, allowNull: true, field: 'resolved_at' }
}, { tableName: 'supplier_returns', underscored: true, timestamps: true });

export const SupplierReturnLine = sequelize.define('SupplierReturnLine', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  supplierReturnId: { type: DataTypes.UUID, allowNull: false, field: 'supplier_return_id' },
  itemType: { type: DataTypes.STRING(20), allowNull: false, field: 'item_type' },
  productId: { type: DataTypes.UUID, allowNull: true, field: 'product_id' },
  rawMaterialId: { type: DataTypes.UUID, allowNull: true, field: 'raw_material_id' },
  quantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false },
  description: { type: DataTypes.STRING(300), allowNull: true }
}, { tableName: 'supplier_return_lines', underscored: true, timestamps: false });

export const InventoryLoss = sequelize.define('InventoryLoss', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  inventoryType: { type: DataTypes.ENUM('product', 'raw-material'), allowNull: false, field: 'inventory_type' },
  productId: { type: DataTypes.UUID, allowNull: true, field: 'product_id' },
  rawMaterialId: { type: DataTypes.UUID, allowNull: true, field: 'raw_material_id' },
  itemName: { type: DataTypes.STRING(160), allowNull: false, field: 'item_name' },
  quantity: { type: DataTypes.DECIMAL(12, 3), allowNull: false },
  unitCost: { type: DataTypes.DECIMAL(19, 2), allowNull: false, field: 'unit_cost' },
  totalCost: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'total_cost' },
  reason: { type: DataTypes.ENUM('expired', 'damaged'), allowNull: false },
  occurredAt: { type: DataTypes.DATEONLY, allowNull: false, field: 'occurred_at' },
  notes: { type: DataTypes.TEXT, allowNull: true },
  actorId: { type: DataTypes.UUID, allowNull: false, field: 'actor_id' },
  locationId: { type: DataTypes.UUID, allowNull: true, field: 'location_id' }
}, { tableName: 'inventory_losses', underscored: true, timestamps: true });

export const Equipment = sequelize.define('Equipment', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  name: { type: DataTypes.STRING(160), allowNull: false },
  category: { type: DataTypes.STRING(100), allowNull: false },
  serialNumber: { type: DataTypes.STRING(120), allowNull: true, field: 'serial_number' },
  assetTag: { type: DataTypes.STRING(60), allowNull: true, field: 'asset_tag' },
  manufacturer: { type: DataTypes.STRING(100), allowNull: true },
  model: { type: DataTypes.STRING(100), allowNull: true },
  purchaseDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'purchase_date' },
  purchaseCost: { type: DataTypes.DECIMAL(19, 2), allowNull: false, field: 'purchase_cost' },
  warrantyUntil: { type: DataTypes.DATEONLY, allowNull: true, field: 'warranty_until' },
  lastMaintenanceDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'last_maintenance_date' },
  nextMaintenanceDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'next_maintenance_date' },
  location: { type: DataTypes.STRING(160), allowNull: true },
  status: { type: DataTypes.ENUM('active', 'maintenance', 'disposed'), allowNull: false, defaultValue: 'active' },
  notes: { type: DataTypes.TEXT, allowNull: true },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  branchId: { type: DataTypes.UUID, allowNull: false, defaultValue: 'e3600000-0000-4000-8000-000000000001', field: 'branch_id' }
}, { tableName: 'equipment', underscored: true, timestamps: true });

export const StoreCloseChecklist = sequelize.define('StoreCloseChecklist', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  warehouseId: { type: DataTypes.UUID, allowNull: false, field: 'warehouse_id' },
  periodType: { type: DataTypes.STRING(10), allowNull: false, field: 'period_type' },
  periodStart: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_start' },
  periodEnd: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_end' },
  checks: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'draft' },
  notes: { type: DataTypes.TEXT, allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  completedBy: { type: DataTypes.UUID, allowNull: true, field: 'completed_by' },
  completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' }
}, { tableName: 'store_close_checklists', underscored: true, timestamps: true });

export const StoreBranchTask = sequelize.define('StoreBranchTask', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  warehouseId: { type: DataTypes.UUID, allowNull: false, field: 'warehouse_id' },
  title: { type: DataTypes.STRING(160), allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: true },
  assignedTo: { type: DataTypes.UUID, allowNull: true, field: 'assigned_to' },
  dueAt: { type: DataTypes.DATE, allowNull: true, field: 'due_at' },
  status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'open' },
  completionNote: { type: DataTypes.TEXT, allowNull: true, field: 'completion_note' },
  evidenceUrl: { type: DataTypes.STRING(1000), allowNull: true, field: 'evidence_url' },
  lastReminderAt: { type: DataTypes.DATE, allowNull: true, field: 'last_reminder_at' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' }
}, { tableName: 'store_branch_tasks', underscored: true, timestamps: true });

export const StoreIncident = sequelize.define('StoreIncident', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  warehouseId: { type: DataTypes.UUID, allowNull: false, field: 'warehouse_id' },
  category: { type: DataTypes.STRING(24), allowNull: false },
  severity: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'medium' },
  title: { type: DataTypes.STRING(160), allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: false },
  occurredAt: { type: DataTypes.DATE, allowNull: false, field: 'occurred_at' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'open' },
  assignedTo: { type: DataTypes.UUID, allowNull: true, field: 'assigned_to' },
  resolutionNote: { type: DataTypes.TEXT, allowNull: true, field: 'resolution_note' },
  evidenceUrl: { type: DataTypes.STRING(1000), allowNull: true, field: 'evidence_url' },
  reportedBy: { type: DataTypes.UUID, allowNull: true, field: 'reported_by' },
  resolvedAt: { type: DataTypes.DATE, allowNull: true, field: 'resolved_at' }
}, { tableName: 'store_incidents', underscored: true, timestamps: true });

export const EquipmentMaintenanceLog = sequelize.define('EquipmentMaintenanceLog', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  equipmentId: { type: DataTypes.UUID, allowNull: false, field: 'equipment_id' },
  warehouseId: { type: DataTypes.UUID, allowNull: false, field: 'warehouse_id' },
  serviceDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'service_date' },
  nextServiceDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'next_service_date' },
  maintenanceType: { type: DataTypes.STRING(16), allowNull: false, field: 'maintenance_type' },
  serviceProvider: { type: DataTypes.STRING(160), allowNull: true, field: 'service_provider' },
  cost: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
  notes: { type: DataTypes.TEXT, allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'equipment_maintenance_logs', underscored: true, timestamps: true });

export const StoreWasteEntry = sequelize.define('StoreWasteEntry', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  warehouseId: { type: DataTypes.UUID, allowNull: false, field: 'warehouse_id' },
  category: { type: DataTypes.STRING(16), allowNull: false },
  itemName: { type: DataTypes.STRING(160), allowNull: false, field: 'item_name' },
  quantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false },
  unit: { type: DataTypes.STRING(30), allowNull: false },
  estimatedCost: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0, field: 'estimated_cost' },
  occurredAt: { type: DataTypes.DATEONLY, allowNull: false, field: 'occurred_at' },
  notes: { type: DataTypes.TEXT, allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'store_waste_entries', underscored: true, timestamps: true });

export const StoreTemperatureLog = sequelize.define('StoreTemperatureLog', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  warehouseId: { type: DataTypes.UUID, allowNull: false, field: 'warehouse_id' },
  area: { type: DataTypes.STRING(120), allowNull: false },
  temperatureCelsius: { type: DataTypes.DECIMAL(5, 2), allowNull: false, field: 'temperature_celsius' },
  minimumCelsius: { type: DataTypes.DECIMAL(5, 2), allowNull: false, field: 'minimum_celsius' },
  maximumCelsius: { type: DataTypes.DECIMAL(5, 2), allowNull: false, field: 'maximum_celsius' },
  withinRange: { type: DataTypes.BOOLEAN, allowNull: false, field: 'within_range' },
  notes: { type: DataTypes.TEXT, allowNull: true },
  checkedBy: { type: DataTypes.UUID, allowNull: true, field: 'checked_by' }
}, { tableName: 'store_temperature_logs', underscored: true, timestamps: true });

export const StoreCleanlinessLog = sequelize.define('StoreCleanlinessLog', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  warehouseId: { type: DataTypes.UUID, allowNull: false, field: 'warehouse_id' },
  area: { type: DataTypes.STRING(120), allowNull: false },
  condition: { type: DataTypes.STRING(20), allowNull: false },
  notes: { type: DataTypes.TEXT, allowNull: true },
  checkedBy: { type: DataTypes.UUID, allowNull: true, field: 'checked_by' }
}, { tableName: 'store_cleanliness_logs', underscored: true, timestamps: true });

export const StoreAssetHandover = sequelize.define('StoreAssetHandover', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  warehouseId: { type: DataTypes.UUID, allowNull: false, field: 'warehouse_id' },
  assetType: { type: DataTypes.STRING(24), allowNull: false, field: 'asset_type' },
  assetLabel: { type: DataTypes.STRING(160), allowNull: false, field: 'asset_label' },
  handedTo: { type: DataTypes.UUID, allowNull: false, field: 'handed_to' },
  handedBy: { type: DataTypes.UUID, allowNull: false, field: 'handed_by' },
  handoverNote: { type: DataTypes.STRING(1000), allowNull: true, field: 'handover_note' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'out' },
  receivedAt: { type: DataTypes.DATE, allowNull: false, field: 'received_at' },
  returnedBy: { type: DataTypes.UUID, allowNull: true, field: 'returned_by' },
  returnedAt: { type: DataTypes.DATE, allowNull: true, field: 'returned_at' },
  returnNote: { type: DataTypes.STRING(1000), allowNull: true, field: 'return_note' }
}, { tableName: 'store_asset_handovers', underscored: true, timestamps: true });

export const ProductCategory = sequelize.define('ProductCategory', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  name: { type: DataTypes.STRING(100), allowNull: false, unique: true },
  description: { type: DataTypes.STRING(1000), allowNull: true },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'product_categories', underscored: true, timestamps: true });

export const Sale = sequelize.define('Sale', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  idempotencyKey: { type: DataTypes.STRING(120), allowNull: true, unique: true, field: 'idempotency_key' },
  requestHash: { type: DataTypes.STRING(64), allowNull: true, field: 'request_hash' },
  userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
  customerId: { type: DataTypes.UUID, allowNull: true, field: 'customer_id' },
  warehouseId: { type: DataTypes.UUID, allowNull: true, field: 'warehouse_id' },
  cashierShiftId: { type: DataTypes.UUID, allowNull: true, field: 'cashier_shift_id' },
  channel: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'in_store' },
  giftReceipt: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'gift_receipt' },
  businessInvoice: { type: DataTypes.JSONB, allowNull: true, field: 'business_invoice' },
  fulfillmentType: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'counter', field: 'fulfillment_type' },
  fulfillmentDetails: { type: DataTypes.JSONB, allowNull: true, field: 'fulfillment_details' },
  promotionId: { type: DataTypes.UUID, allowNull: true, field: 'promotion_id' },
  couponCode: { type: DataTypes.STRING(40), allowNull: true, field: 'coupon_code' },
  giftCardId: { type: DataTypes.UUID, allowNull: true, field: 'gift_card_id' },
  giftCardAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0, field: 'gift_card_amount' },
  storeCreditAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0, field: 'store_credit_amount' },
  paymentReference: { type: DataTypes.STRING(160), allowNull: true, field: 'payment_reference' },
  loyaltyPointsRedeemed: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'loyalty_points_redeemed' },
  loyaltyPointsEarned: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'loyalty_points_earned' },
  subtotal: { type: DataTypes.DECIMAL(19, 2), allowNull: false },
  discountType: { type: DataTypes.ENUM('percent', 'amount'), allowNull: false, field: 'discount_type' },
  discountValue: { type: DataTypes.DECIMAL(19, 2), allowNull: false, field: 'discount_value' },
  discountAmount: { type: DataTypes.DECIMAL(19, 2), allowNull: false, field: 'discount_amount' },
  taxRate: { type: DataTypes.DECIMAL(5, 2), allowNull: false, field: 'tax_rate' },
  taxAmount: { type: DataTypes.DECIMAL(19, 2), allowNull: false, field: 'tax_amount' },
  tipAmount: { type: DataTypes.DECIMAL(19, 2), allowNull: false, defaultValue: 0, field: 'tip_amount' },
  shippingAmount: { type: DataTypes.DECIMAL(19, 2), allowNull: false, defaultValue: 0, field: 'shipping_amount' },
  paymentMethod: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'cash', field: 'payment_method' },
  paymentBreakdown: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'payment_breakdown' },
  splitBillGroupId: { type: DataTypes.UUID, allowNull: true, field: 'split_bill_group_id' },
  splitBillLabel: { type: DataTypes.STRING(80), allowNull: true, field: 'split_bill_label' },
  total: { type: DataTypes.DECIMAL(19, 2), allowNull: false },
  amountPaid: { type: DataTypes.DECIMAL(19, 2), allowNull: false, field: 'amount_paid' },
  changeDue: { type: DataTypes.DECIMAL(19, 2), allowNull: false, field: 'change_due' },
  customerEmail: { type: DataTypes.STRING(254), allowNull: true, field: 'customer_email' },
  customerPhone: { type: DataTypes.STRING(20), allowNull: true, field: 'customer_phone' },
  customerWhatsappOptIn: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'customer_whatsapp_opt_in' },
  paymentUrl: { type: DataTypes.STRING(1000), allowNull: true, field: 'payment_url' },
  status: { type: DataTypes.ENUM('waiting', 'done', 'failed', 'voided'), allowNull: false, defaultValue: 'waiting' },
  finishedAt: { type: DataTypes.DATE, allowNull: true, field: 'finished_at' },
  failureReason: { type: DataTypes.STRING(300), allowNull: true, field: 'failure_reason' }
}, { tableName: 'sales', underscored: true, timestamps: true });

export const StoreShippingZone = sequelize.define('StoreShippingZone', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  name: { type: DataTypes.STRING(120), allowNull: false },
  postalPrefix: { type: DataTypes.STRING(12), allowNull: false, field: 'postal_prefix' },
  baseFee: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'base_fee' },
  perKgFee: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'per_kg_fee' },
  etaMinDays: { type: DataTypes.INTEGER, allowNull: false, field: 'eta_min_days' },
  etaMaxDays: { type: DataTypes.INTEGER, allowNull: false, field: 'eta_max_days' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'store_shipping_zones', underscored: true, timestamps: true });

export const FulfillmentOrder = sequelize.define('FulfillmentOrder', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  saleId: { type: DataTypes.UUID, allowNull: false, unique: true, field: 'sale_id' },
  fulfillmentType: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'delivery', field: 'fulfillment_type' },
  pickupLocation: { type: DataTypes.STRING(240), allowNull: true, field: 'pickup_location' },
  pickupWindowStart: { type: DataTypes.DATE, allowNull: true, field: 'pickup_window_start' },
  pickupWindowEnd: { type: DataTypes.DATE, allowNull: true, field: 'pickup_window_end' },
  pickupSlotId: { type: DataTypes.UUID, allowNull: true, field: 'pickup_slot_id' },
  status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'pending' },
  recipientName: { type: DataTypes.STRING(160), allowNull: true, field: 'recipient_name' },
  deliveryAddress: { type: DataTypes.STRING(1000), allowNull: true, field: 'delivery_address' },
  carrier: { type: DataTypes.STRING(120), allowNull: true },
  trackingNumber: { type: DataTypes.STRING(160), allowNull: true, field: 'tracking_number' },
  notes: { type: DataTypes.STRING(500), allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  pickedAt: { type: DataTypes.DATE, allowNull: true, field: 'picked_at' },
  packedAt: { type: DataTypes.DATE, allowNull: true, field: 'packed_at' },
  shippedAt: { type: DataTypes.DATE, allowNull: true, field: 'shipped_at' },
  deliveredAt: { type: DataTypes.DATE, allowNull: true, field: 'delivered_at' }
}, { tableName: 'fulfillment_orders', underscored: true, timestamps: true });

export const FulfillmentShipment = sequelize.define('FulfillmentShipment', {
  id: { type: DataTypes.UUID, primaryKey: true },
  fulfillmentOrderId: { type: DataTypes.UUID, allowNull: false, field: 'fulfillment_order_id' },
  carrier: { type: DataTypes.STRING(120), allowNull: false },
  trackingNumber: { type: DataTypes.STRING(160), allowNull: false, field: 'tracking_number' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'shipped' },
  shippedAt: { type: DataTypes.DATE, allowNull: false, field: 'shipped_at' },
  deliveredAt: { type: DataTypes.DATE, allowNull: true, field: 'delivered_at' },
  carrierProvider: { type: DataTypes.STRING(40), allowNull: true, field: 'carrier_provider' },
  providerShipmentId: { type: DataTypes.STRING(180), allowNull: true, field: 'provider_shipment_id' },
  providerTrackingId: { type: DataTypes.STRING(180), allowNull: true, field: 'provider_tracking_id' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'fulfillment_shipments', underscored: true, timestamps: true });

export const FulfillmentShipmentLine = sequelize.define('FulfillmentShipmentLine', {
  id: { type: DataTypes.UUID, primaryKey: true },
  shipmentId: { type: DataTypes.UUID, allowNull: false, field: 'shipment_id' },
  saleItemId: { type: DataTypes.UUID, allowNull: false, field: 'sale_item_id' },
  quantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false }
}, { tableName: 'fulfillment_shipment_lines', underscored: true, timestamps: false });

export const CashierShift = sequelize.define('CashierShift', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
  warehouseId: { type: DataTypes.UUID, allowNull: true, field: 'warehouse_id' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'open' },
  openingFloat: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'opening_float' },
  expectedCash: { type: DataTypes.DECIMAL(12, 2), allowNull: true, field: 'expected_cash' },
  countedCash: { type: DataTypes.DECIMAL(12, 2), allowNull: true, field: 'counted_cash' },
  cashDenominations: { type: DataTypes.JSONB, allowNull: true, field: 'cash_denominations' },
  cashDifference: { type: DataTypes.DECIMAL(12, 2), allowNull: true, field: 'cash_difference' },
  openingNote: { type: DataTypes.STRING(500), allowNull: true, field: 'opening_note' },
  closingNote: { type: DataTypes.STRING(500), allowNull: true, field: 'closing_note' },
  openedAt: { type: DataTypes.DATE, allowNull: false, field: 'opened_at' },
  closedAt: { type: DataTypes.DATE, allowNull: true, field: 'closed_at' }
}, { tableName: 'cashier_shifts', underscored: true, timestamps: true });

export const PosShiftNote = sequelize.define('PosShiftNote', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  cashierShiftId: { type: DataTypes.UUID, allowNull: false, field: 'cashier_shift_id' },
  userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
  note: { type: DataTypes.STRING(1000), allowNull: false },
  createdAt: { type: DataTypes.DATE, allowNull: false, field: 'created_at' }
}, { tableName: 'pos_shift_notes', underscored: true, timestamps: false });

export const PosPromotion = sequelize.define('PosPromotion', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  name: { type: DataTypes.STRING(120), allowNull: false },
  code: { type: DataTypes.STRING(40), allowNull: true },
  promotionType: { type: DataTypes.STRING(16), allowNull: false, field: 'promotion_type' },
  value: { type: DataTypes.DECIMAL(19, 2), allowNull: false },
  productId: { type: DataTypes.UUID, allowNull: true, field: 'product_id' },
  bundleItems: { type: DataTypes.JSONB, allowNull: true, field: 'bundle_items' },
  minimumSubtotal: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0, field: 'minimum_subtotal' },
  stackable: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  startsAt: { type: DataTypes.DATE, allowNull: false, field: 'starts_at' },
  endsAt: { type: DataTypes.DATE, allowNull: false, field: 'ends_at' },
  maxRedemptions: { type: DataTypes.INTEGER, allowNull: true, field: 'max_redemptions' },
  redemptionCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'redemption_count' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'pos_promotions', underscored: true, timestamps: true });

export const CrmCampaign = sequelize.define('CrmCampaign', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  name: { type: DataTypes.STRING(120), allowNull: false },
  segment: { type: DataTypes.STRING(20), allowNull: false },
  channel: { type: DataTypes.STRING(12), allowNull: false },
  message: { type: DataTypes.STRING(1000), allowNull: false },
  offerType: { type: DataTypes.STRING(12), allowNull: false, field: 'offer_type' },
  offerValue: { type: DataTypes.DECIMAL(19, 2), allowNull: false, field: 'offer_value' },
  minimumSubtotal: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0, field: 'minimum_subtotal' },
  couponCode: { type: DataTypes.STRING(40), allowNull: false, unique: true, field: 'coupon_code' },
  startsAt: { type: DataTypes.DATE, allowNull: false, field: 'starts_at' },
  endsAt: { type: DataTypes.DATE, allowNull: false, field: 'ends_at' },
  audienceCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'audience_count' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'draft' },
  promotionId: { type: DataTypes.UUID, allowNull: true, field: 'promotion_id' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'crm_campaigns', underscored: true, timestamps: true });

export const PosGiftCard = sequelize.define('PosGiftCard', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  codeHash: { type: DataTypes.STRING(64), allowNull: false, unique: true, field: 'code_hash' },
  lastFour: { type: DataTypes.STRING(4), allowNull: false, field: 'last_four' },
  initialBalance: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'initial_balance' },
  balance: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  customerId: { type: DataTypes.UUID, allowNull: true, field: 'customer_id' },
  expiresAt: { type: DataTypes.DATE, allowNull: true, field: 'expires_at' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'active' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'pos_gift_cards', underscored: true, timestamps: true });

export const PosGiftCardTransaction = sequelize.define('PosGiftCardTransaction', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  giftCardId: { type: DataTypes.UUID, allowNull: false, field: 'gift_card_id' },
  transactionType: { type: DataTypes.STRING(12), allowNull: false, field: 'transaction_type' },
  amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  balanceAfter: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'balance_after' },
  saleId: { type: DataTypes.UUID, allowNull: true, field: 'sale_id' },
  saleReturnId: { type: DataTypes.UUID, allowNull: true, field: 'sale_return_id' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  createdAt: { type: DataTypes.DATE, allowNull: false, field: 'created_at' }
}, { tableName: 'pos_gift_card_transactions', underscored: true, timestamps: false, updatedAt: false });

export const LoyaltyTransaction = sequelize.define('LoyaltyTransaction', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  customerId: { type: DataTypes.UUID, allowNull: false, field: 'customer_id' },
  saleId: { type: DataTypes.UUID, allowNull: true, field: 'sale_id' },
  points: { type: DataTypes.INTEGER, allowNull: false },
  transactionType: { type: DataTypes.STRING(12), allowNull: false, field: 'transaction_type' },
  description: { type: DataTypes.STRING(300), allowNull: false }
}, { tableName: 'loyalty_transactions', underscored: true, timestamps: true, updatedAt: false });

export const LoyaltyPointLot = sequelize.define('LoyaltyPointLot', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  customerId: { type: DataTypes.UUID, allowNull: false, field: 'customer_id' },
  sourceTransactionId: { type: DataTypes.UUID, allowNull: true, field: 'source_transaction_id' },
  earnedPoints: { type: DataTypes.INTEGER, allowNull: false, field: 'earned_points' },
  remainingPoints: { type: DataTypes.INTEGER, allowNull: false, field: 'remaining_points' },
  expiresAt: { type: DataTypes.DATE, allowNull: true, field: 'expires_at' },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' }
}, { tableName: 'loyalty_point_lots', underscored: true, timestamps: false });

export const LoyaltyPointRedemptionAllocation = sequelize.define('LoyaltyPointRedemptionAllocation', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  loyaltyTransactionId: { type: DataTypes.UUID, allowNull: false, field: 'loyalty_transaction_id' },
  lotId: { type: DataTypes.UUID, allowNull: false, field: 'lot_id' },
  points: { type: DataTypes.INTEGER, allowNull: false },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' }
}, { tableName: 'loyalty_point_redemption_allocations', underscored: true, timestamps: false });

export const LoyaltyReward = sequelize.define('LoyaltyReward', {
  id: { type: DataTypes.UUID, primaryKey: true },
  name: { type: DataTypes.STRING(120), allowNull: false },
  description: { type: DataTypes.STRING(1000), allowNull: true },
  pointsCost: { type: DataTypes.INTEGER, allowNull: false, field: 'points_cost' },
  quota: { type: DataTypes.INTEGER, allowNull: false },
  redemptionCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'redemption_count' },
  startsAt: { type: DataTypes.DATE, allowNull: false, field: 'starts_at' },
  expiresAt: { type: DataTypes.DATE, allowNull: true, field: 'expires_at' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'loyalty_rewards', underscored: true, timestamps: true });

export const LoyaltyRewardRedemption = sequelize.define('LoyaltyRewardRedemption', {
  id: { type: DataTypes.UUID, primaryKey: true },
  rewardId: { type: DataTypes.UUID, allowNull: false, field: 'reward_id' },
  customerId: { type: DataTypes.UUID, allowNull: false, field: 'customer_id' },
  loyaltyTransactionId: { type: DataTypes.UUID, allowNull: false, unique: true, field: 'loyalty_transaction_id' },
  idempotencyKey: { type: DataTypes.STRING(120), allowNull: false, field: 'idempotency_key' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' },
  fulfilledBy: { type: DataTypes.UUID, allowNull: true, field: 'fulfilled_by' },
  fulfilledAt: { type: DataTypes.DATE, allowNull: true, field: 'fulfilled_at' }
}, {
  tableName: 'loyalty_reward_redemptions',
  underscored: true,
  timestamps: true,
  indexes: [{ unique: true, fields: ['customer_id', 'idempotency_key'] }]
});

export const CustomerStoreCreditTransaction = sequelize.define('CustomerStoreCreditTransaction', {
  id: { type: DataTypes.UUID, primaryKey: true },
  customerId: { type: DataTypes.UUID, allowNull: false, field: 'customer_id' },
  transactionType: { type: DataTypes.STRING(12), allowNull: false, field: 'transaction_type' },
  amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  balanceAfter: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'balance_after' },
  saleId: { type: DataTypes.UUID, allowNull: true, field: 'sale_id' },
  saleReturnId: { type: DataTypes.UUID, allowNull: true, field: 'sale_return_id' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  createdAt: { type: DataTypes.DATE, allowNull: false, field: 'created_at' }
}, { tableName: 'customer_store_credit_transactions', underscored: true, timestamps: false, updatedAt: false });

export const PaymentSettlementImport = sequelize.define('PaymentSettlementImport', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  sourceName: { type: DataTypes.STRING(120), allowNull: false, field: 'source_name' },
  providerSyncKey: { type: DataTypes.STRING(120), allowNull: true, field: 'provider_sync_key' },
  providerSyncHash: { type: DataTypes.STRING(64), allowNull: true, field: 'provider_sync_hash' },
  importedBy: { type: DataTypes.UUID, allowNull: true, field: 'imported_by' },
  importedAt: { type: DataTypes.DATE, allowNull: false, field: 'imported_at' },
  rowCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'row_count' },
  matchedCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'matched_count' },
  unmatchedCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'unmatched_count' }
}, { tableName: 'payment_settlement_imports', underscored: true, timestamps: false });

export const PaymentSettlementRow = sequelize.define('PaymentSettlementRow', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  importId: { type: DataTypes.UUID, allowNull: false, field: 'import_id' },
  rowNumber: { type: DataTypes.INTEGER, allowNull: false, field: 'row_number' },
  externalReference: { type: DataTypes.STRING(160), allowNull: false, field: 'external_reference' },
  paymentMethod: { type: DataTypes.STRING(30), allowNull: false, field: 'payment_method' },
  amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  paidAt: { type: DataTypes.DATE, allowNull: true, field: 'paid_at' },
  saleId: { type: DataTypes.UUID, allowNull: true, field: 'sale_id' },
  status: { type: DataTypes.STRING(16), allowNull: false },
  note: { type: DataTypes.STRING(300), allowNull: true },
  providerTransactionId: { type: DataTypes.STRING(160), allowNull: true, field: 'provider_transaction_id' },
  providerStatus: { type: DataTypes.STRING(30), allowNull: true, field: 'provider_status' },
  providerSettlementStatus: { type: DataTypes.STRING(30), allowNull: true, field: 'provider_settlement_status' }
}, { tableName: 'payment_settlement_rows', underscored: true, timestamps: false });

export const PaymentDispute = sequelize.define('PaymentDispute', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  saleId: { type: DataTypes.UUID, allowNull: true, field: 'sale_id' },
  paymentReference: { type: DataTypes.STRING(160), allowNull: false, field: 'payment_reference' },
  providerReference: { type: DataTypes.STRING(160), allowNull: true, field: 'provider_reference' },
  paymentMethod: { type: DataTypes.STRING(30), allowNull: false, field: 'payment_method' },
  amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  reason: { type: DataTypes.STRING(500), allowNull: false },
  evidenceSummary: { type: DataTypes.STRING(2000), allowNull: false, field: 'evidence_summary' },
  responseDueAt: { type: DataTypes.DATE, allowNull: false, field: 'response_due_at' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'open' },
  resolutionNote: { type: DataTypes.STRING(1000), allowNull: true, field: 'resolution_note' },
  resolvedAt: { type: DataTypes.DATE, allowNull: true, field: 'resolved_at' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'payment_disputes', underscored: true, timestamps: true });

export const PaymentDisputeEvent = sequelize.define('PaymentDisputeEvent', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  disputeId: { type: DataTypes.UUID, allowNull: false, field: 'dispute_id' },
  eventType: { type: DataTypes.STRING(20), allowNull: false, field: 'event_type' },
  previousStatus: { type: DataTypes.STRING(12), allowNull: true, field: 'previous_status' },
  status: { type: DataTypes.STRING(12), allowNull: false },
  note: { type: DataTypes.STRING(1000), allowNull: true },
  actorId: { type: DataTypes.UUID, allowNull: true, field: 'actor_id' },
  createdAt: { type: DataTypes.DATE, allowNull: false, field: 'created_at' }
}, { tableName: 'payment_dispute_events', underscored: true, timestamps: false, updatedAt: false });

export const PosOfflineSubmission = sequelize.define('PosOfflineSubmission', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
  idempotencyKey: { type: DataTypes.STRING(120), allowNull: false, field: 'idempotency_key' },
  requestHash: { type: DataTypes.STRING(64), allowNull: false, field: 'request_hash' },
  payload: { type: DataTypes.JSONB, allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'queued' },
  saleId: { type: DataTypes.UUID, allowNull: true, field: 'sale_id' },
  errorCode: { type: DataTypes.STRING(80), allowNull: true, field: 'error_code' },
  errorMessage: { type: DataTypes.STRING(500), allowNull: true, field: 'error_message' },
  attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  lastAttemptAt: { type: DataTypes.DATE, allowNull: true, field: 'last_attempt_at' }
}, { tableName: 'pos_offline_submissions', underscored: true, timestamps: true });

export const PosBusinessPolicy = sequelize.define('PosBusinessPolicy', {
  id: { type: DataTypes.SMALLINT, primaryKey: true },
  currencyPerPoint: { type: DataTypes.DECIMAL(19, 2), allowNull: false, field: 'currency_per_point' },
  spendPerEarnedPoint: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'spend_per_earned_point' },
  silverTierPoints: { type: DataTypes.INTEGER, allowNull: false, field: 'silver_tier_points' },
  goldTierPoints: { type: DataTypes.INTEGER, allowNull: false, field: 'gold_tier_points' },
  platinumTierPoints: { type: DataTypes.INTEGER, allowNull: false, field: 'platinum_tier_points' },
  minimumMarginPercent: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0, field: 'minimum_margin_percent' },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
  updatedAt: { type: DataTypes.DATE, allowNull: false, field: 'updated_at' }
}, { tableName: 'pos_business_policies', underscored: true, timestamps: false });

export const PosPriceRule = sequelize.define('PosPriceRule', {
  id: { type: DataTypes.UUID, primaryKey: true },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  customerId: { type: DataTypes.UUID, allowNull: true, field: 'customer_id' },
  warehouseId: { type: DataTypes.UUID, allowNull: true, field: 'warehouse_id' },
  channel: { type: DataTypes.STRING(20), allowNull: false },
  unitPrice: { type: DataTypes.DECIMAL(19, 2), allowNull: false, field: 'unit_price' },
  minimumQuantity: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1, field: 'minimum_quantity' },
  effectiveFrom: { type: DataTypes.DATEONLY, allowNull: false, field: 'effective_from' },
  effectiveTo: { type: DataTypes.DATEONLY, allowNull: true, field: 'effective_to' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'pos_price_rules', underscored: true, timestamps: true });

export const AccountingAccount = sequelize.define('AccountingAccount', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  code: { type: DataTypes.STRING(20), allowNull: false, unique: true },
  name: { type: DataTypes.STRING(120), allowNull: false },
  type: { type: DataTypes.STRING(20), allowNull: false },
  normalBalance: { type: DataTypes.STRING(6), allowNull: false, field: 'normal_balance' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  system: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }
}, { tableName: 'accounting_accounts', underscored: true, timestamps: true });

export const AccountingJournal = sequelize.define('AccountingJournal', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' },
  entryDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'entry_date' },
  description: { type: DataTypes.STRING(500), allowNull: false },
  sourceType: { type: DataTypes.STRING(40), allowNull: true, field: 'source_type' },
  sourceId: { type: DataTypes.UUID, allowNull: true, field: 'source_id' },
  currencyCode: { type: DataTypes.STRING(3), allowNull: false, defaultValue: 'IDR', field: 'currency_code' },
  exchangeRate: { type: DataTypes.DECIMAL(18, 8), allowNull: false, defaultValue: 1, field: 'exchange_rate' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'accounting_journals', underscored: true, timestamps: true });

export const AccountingJournalLine = sequelize.define('AccountingJournalLine', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  journalId: { type: DataTypes.UUID, allowNull: false, field: 'journal_id' },
  accountId: { type: DataTypes.UUID, allowNull: false, field: 'account_id' },
  description: { type: DataTypes.STRING(300), allowNull: true },
  debit: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
  credit: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
  currencyDebit: { type: DataTypes.DECIMAL(16, 2), allowNull: false, defaultValue: 0, field: 'currency_debit' },
  currencyCredit: { type: DataTypes.DECIMAL(16, 2), allowNull: false, defaultValue: 0, field: 'currency_credit' },
  revaluationCurrency: { type: DataTypes.STRING(3), allowNull: true, field: 'revaluation_currency' }
}, { tableName: 'accounting_journal_lines', underscored: true, timestamps: true });

export const AccountingRecurringJournal = sequelize.define('AccountingRecurringJournal', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  name: { type: DataTypes.STRING(160), allowNull: false },
  description: { type: DataTypes.STRING(500), allowNull: false },
  startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
  endDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'end_date' },
  dayOfMonth: { type: DataTypes.SMALLINT, allowNull: false, field: 'day_of_month' },
  lines: { type: DataTypes.JSONB, allowNull: false },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'accounting_recurring_journals', underscored: true, timestamps: true });

export const AccountingRecurringJournalRun = sequelize.define('AccountingRecurringJournalRun', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  templateId: { type: DataTypes.UUID, allowNull: false, field: 'template_id' },
  periodDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_date' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' },
  journalId: { type: DataTypes.UUID, allowNull: true, field: 'journal_id' },
  errorMessage: { type: DataTypes.STRING(500), allowNull: true, field: 'error_message' }
}, {
  tableName: 'accounting_recurring_journal_runs',
  underscored: true,
  timestamps: true,
  indexes: [{ unique: true, fields: ['template_id', 'period_date'] }]
});

export const AccountingSetting = sequelize.define('AccountingSetting', {
  id: { type: DataTypes.STRING(40), primaryKey: true, defaultValue: 'default' },
  mappings: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  functionalCurrency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: 'IDR', field: 'functional_currency' }
}, { tableName: 'accounting_settings', underscored: true, timestamps: true });

export const AccountingPeriod = sequelize.define('AccountingPeriod', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
  endDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'end_date' },
  status: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'closed' },
  closedBy: { type: DataTypes.UUID, allowNull: true, field: 'closed_by' },
  closedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'closed_at' },
  reopenedBy: { type: DataTypes.UUID, allowNull: true, field: 'reopened_by' },
  reopenedAt: { type: DataTypes.DATE, allowNull: true, field: 'reopened_at' },
  reopenReason: { type: DataTypes.STRING(500), allowNull: true, field: 'reopen_reason' }
}, { tableName: 'accounting_periods', underscored: true, timestamps: true });

export const AccountingPeriodEvent = sequelize.define('AccountingPeriodEvent', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  accountingPeriodId: { type: DataTypes.UUID, allowNull: false, field: 'accounting_period_id' },
  eventType: { type: DataTypes.STRING(12), allowNull: false, field: 'event_type' },
  reason: { type: DataTypes.STRING(500), allowNull: true },
  actorId: { type: DataTypes.UUID, allowNull: true, field: 'actor_id' },
  occurredAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'occurred_at' }
}, { tableName: 'accounting_period_events', underscored: true, timestamps: false, updatedAt: false });

export const AccountingCloseChecklist = sequelize.define('AccountingCloseChecklist', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
  endDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'end_date' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'open' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, {
  tableName: 'accounting_close_checklists',
  underscored: true,
  timestamps: true,
  indexes: [{ unique: true, fields: ['start_date', 'end_date'] }]
});

export const AccountingCloseChecklistTask = sequelize.define('AccountingCloseChecklistTask', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  checklistId: { type: DataTypes.UUID, allowNull: false, field: 'checklist_id' },
  taskCode: { type: DataTypes.STRING(60), allowNull: false, field: 'task_code' },
  title: { type: DataTypes.STRING(180), allowNull: false },
  position: { type: DataTypes.INTEGER, allowNull: false },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' },
  ownerId: { type: DataTypes.UUID, allowNull: true, field: 'owner_id' },
  completedBy: { type: DataTypes.UUID, allowNull: true, field: 'completed_by' },
  completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' },
  completionNote: { type: DataTypes.STRING(1000), allowNull: true, field: 'completion_note' },
  reviewedBy: { type: DataTypes.UUID, allowNull: true, field: 'reviewed_by' },
  reviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'reviewed_at' },
  reviewNote: { type: DataTypes.STRING(1000), allowNull: true, field: 'review_note' }
}, {
  tableName: 'accounting_close_checklist_tasks',
  underscored: true,
  timestamps: true,
  indexes: [{ unique: true, fields: ['checklist_id', 'task_code'] }]
});

export const AccountingOpenItem = sequelize.define('AccountingOpenItem', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  kind: { type: DataTypes.STRING(12), allowNull: false },
  customerId: { type: DataTypes.UUID, allowNull: true, field: 'customer_id' },
  vendorId: { type: DataTypes.UUID, allowNull: true, field: 'vendor_id' },
  reference: { type: DataTypes.STRING(120), allowNull: false },
  description: { type: DataTypes.STRING(300), allowNull: false },
  issueDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'issue_date' },
  dueDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'due_date' },
  total: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  settledAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0, field: 'settled_amount' },
  status: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'open' },
  sourceType: { type: DataTypes.STRING(40), allowNull: true, field: 'source_type' },
  sourceId: { type: DataTypes.UUID, allowNull: true, field: 'source_id' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'accounting_open_items', underscored: true, timestamps: true });

export const AccountingOpenItemPayment = sequelize.define('AccountingOpenItemPayment', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  openItemId: { type: DataTypes.UUID, allowNull: false, field: 'open_item_id' },
  paidAt: { type: DataTypes.DATEONLY, allowNull: false, field: 'paid_at' },
  amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  paymentMethod: { type: DataTypes.STRING(30), allowNull: false, field: 'payment_method' },
  journalId: { type: DataTypes.UUID, allowNull: false, field: 'journal_id' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'accounting_open_item_payments', underscored: true, timestamps: true });
/** Creditable input VAT invoice (faktur pajak masukan) for the monthly VAT return (migration 187). */
export const VatInputInvoice = sequelize.define('VatInputInvoice', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  vendorId: { type: DataTypes.UUID, allowNull: false, field: 'vendor_id' },
  taxInvoiceNumber: { type: DataTypes.STRING(17), allowNull: false, field: 'tax_invoice_number' },
  taxInvoiceDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'tax_invoice_date' },
  dpp: { type: DataTypes.DECIMAL(16, 2), allowNull: false },
  vatAmount: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'vat_amount' },
  creditPeriod: { type: DataTypes.CHAR(7), allowNull: false, field: 'credit_period' },
  vendorNpwp: { type: DataTypes.STRING(16), allowNull: false, field: 'vendor_npwp' },
  vendorName: { type: DataTypes.STRING(160), allowNull: false, field: 'vendor_name' },
  reference: { type: DataTypes.STRING(120), allowNull: true },
  status: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'active' },
  voidReason: { type: DataTypes.STRING(300), allowNull: true, field: 'void_reason' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  voidedBy: { type: DataTypes.UUID, allowNull: true, field: 'voided_by' }
}, { tableName: 'vat_input_invoices', underscored: true, timestamps: true });
/** Periodic user-access certification campaign (migration 141). */
export const AccessReviewCampaign = sequelize.define('AccessReviewCampaign', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  name: { type: DataTypes.STRING(160), allowNull: false },
  status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'open' },
  dueAt: { type: DataTypes.DATE, allowNull: true, field: 'due_at' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' }
}, { tableName: 'access_review_campaigns', underscored: true, timestamps: true, updatedAt: false });
/** One user's access snapshot inside an access review campaign (migration 141). */
export const AccessReviewItem = sequelize.define('AccessReviewItem', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  campaignId: { type: DataTypes.UUID, allowNull: false, field: 'campaign_id' },
  userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
  roleCode: { type: DataTypes.STRING(40), allowNull: false, field: 'role_code' },
  branchIds: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'branch_ids' },
  decision: { type: DataTypes.STRING(16), allowNull: true },
  decisionNote: { type: DataTypes.STRING(500), allowNull: true, field: 'decision_note' },
  reviewedBy: { type: DataTypes.UUID, allowNull: true, field: 'reviewed_by' },
  reviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'reviewed_at' }
}, { tableName: 'access_review_items', underscored: true, timestamps: true, updatedAt: false });
/** Four-eyes request to export sensitive data (migration 141). expires_at defaults to 24 hours in the database. */
export const SensitiveExportRequest = sequelize.define('SensitiveExportRequest', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  requesterId: { type: DataTypes.UUID, allowNull: false, field: 'requester_id' },
  exportType: { type: DataTypes.STRING(80), allowNull: false, field: 'export_type' },
  filters: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  reason: { type: DataTypes.STRING(500), allowNull: false },
  status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'pending' },
  approverId: { type: DataTypes.UUID, allowNull: true, field: 'approver_id' },
  decisionNote: { type: DataTypes.STRING(500), allowNull: true, field: 'decision_note' },
  approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' },
  expiresAt: { type: DataTypes.DATE, allowNull: true, field: 'expires_at' },
  completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' }
}, { tableName: 'sensitive_export_requests', underscored: true, timestamps: true, updatedAt: false });
/** KPI card configured for the management dashboard (migration 141). */
export const ReportKpiDefinition = sequelize.define('ReportKpiDefinition', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  code: { type: DataTypes.STRING(60), allowNull: false, unique: true },
  label: { type: DataTypes.STRING(120), allowNull: false },
  metric: { type: DataTypes.STRING(40), allowNull: false },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  displayOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'display_order' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'report_kpi_definitions', underscored: true, timestamps: true });
/** Anonymous storefront funnel event, unique per (session_hash, event_id) (migration 141). */
export const StorefrontAnalyticsEvent = sequelize.define('StorefrontAnalyticsEvent', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  sessionHash: { type: DataTypes.CHAR(64), allowNull: false, field: 'session_hash' },
  eventId: { type: DataTypes.STRING(120), allowNull: false, field: 'event_id' },
  eventName: { type: DataTypes.STRING(24), allowNull: false, field: 'event_name' },
  productId: { type: DataTypes.UUID, allowNull: true, field: 'product_id' },
  saleId: { type: DataTypes.UUID, allowNull: true, field: 'sale_id' },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' },
  occurredAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'occurred_at' }
}, { tableName: 'storefront_analytics_events', underscored: true, timestamps: true, updatedAt: false });
/** Row written by the products_record_change_history trigger on every product update (migration 142). */
export const ProductChangeHistory = sequelize.define('ProductChangeHistory', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  actorId: { type: DataTypes.UUID, allowNull: true, field: 'actor_id' },
  changedFields: { type: DataTypes.JSONB, allowNull: false, defaultValue: {}, field: 'changed_fields' },
  beforeValues: { type: DataTypes.JSONB, allowNull: false, defaultValue: {}, field: 'before_values' },
  afterValues: { type: DataTypes.JSONB, allowNull: false, defaultValue: {}, field: 'after_values' },
  changedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'changed_at' }
}, { tableName: 'product_change_history', underscored: true, timestamps: false });
/** Two-person sale price change; at most one pending request per product (migration 142). */
export const ProductPriceChangeRequest = sequelize.define('ProductPriceChangeRequest', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  requestedPrice: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'requested_price' },
  previousPrice: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'previous_price' },
  reason: { type: DataTypes.STRING(500), allowNull: false },
  status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'pending' },
  requestedBy: { type: DataTypes.UUID, allowNull: false, field: 'requested_by' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' },
  decisionNote: { type: DataTypes.STRING(500), allowNull: true, field: 'decision_note' },
  decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' }
}, { tableName: 'product_price_change_requests', underscored: true, timestamps: true, updatedAt: false });
/** Successor of a discontinued product, one per product (migration 142). */
export const ProductReplacement = sequelize.define('ProductReplacement', {
  productId: { type: DataTypes.UUID, primaryKey: true, field: 'product_id' },
  replacementProductId: { type: DataTypes.UUID, allowNull: false, field: 'replacement_product_id' },
  reason: { type: DataTypes.STRING(400), allowNull: false },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'product_replacements', underscored: true, timestamps: true, updatedAt: false });
/** Internal notice targeted at roles and optionally one branch (migration 142). */
export const InternalAnnouncement = sequelize.define('InternalAnnouncement', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  title: { type: DataTypes.STRING(180), allowNull: false },
  body: { type: DataTypes.TEXT, allowNull: false },
  audienceRoles: { type: DataTypes.ARRAY(DataTypes.TEXT), allowNull: false, field: 'audience_roles' },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' },
  startsAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'starts_at' },
  endsAt: { type: DataTypes.DATE, allowNull: true, field: 'ends_at' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'internal_announcements', underscored: true, timestamps: true, updatedAt: false });
/** Per-user read receipt of an internal announcement (migration 142). */
export const InternalAnnouncementRead = sequelize.define('InternalAnnouncementRead', {
  announcementId: { type: DataTypes.UUID, primaryKey: true, field: 'announcement_id' },
  userId: { type: DataTypes.UUID, primaryKey: true, field: 'user_id' },
  readAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'read_at' }
}, { tableName: 'internal_announcement_reads', underscored: true, timestamps: false });
/** Customer complaint or service follow-up in a personal work queue (migration 142). */
export const CustomerServiceCase = sequelize.define('CustomerServiceCase', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  customerId: { type: DataTypes.UUID, allowNull: true, field: 'customer_id' },
  saleId: { type: DataTypes.UUID, allowNull: true, field: 'sale_id' },
  title: { type: DataTypes.STRING(180), allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: false },
  category: { type: DataTypes.STRING(40), allowNull: false },
  priority: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'normal' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'open' },
  assignedTo: { type: DataTypes.UUID, allowNull: true, field: 'assigned_to' },
  dueAt: { type: DataTypes.DATE, allowNull: true, field: 'due_at' },
  resolution: { type: DataTypes.TEXT, allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  resolvedAt: { type: DataTypes.DATE, allowNull: true, field: 'resolved_at' }
}, { tableName: 'customer_service_cases', underscored: true, timestamps: true });
/** Audit trail entry of a customer service case (migration 142). */
export const CustomerServiceCaseEvent = sequelize.define('CustomerServiceCaseEvent', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  caseId: { type: DataTypes.UUID, allowNull: false, field: 'case_id' },
  actorId: { type: DataTypes.UUID, allowNull: true, field: 'actor_id' },
  eventType: { type: DataTypes.STRING(30), allowNull: false, field: 'event_type' },
  note: { type: DataTypes.TEXT, allowNull: false }
}, { tableName: 'customer_service_case_events', underscored: true, timestamps: true, updatedAt: false });
/** Named list filter of one user; at most one default per resource (migration 142). */
export const UserSavedView = sequelize.define('UserSavedView', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
  resource: { type: DataTypes.STRING(80), allowNull: false },
  name: { type: DataTypes.STRING(120), allowNull: false },
  configuration: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  isDefault: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_default' }
}, { tableName: 'user_saved_views', underscored: true, timestamps: true });
/** Per-user UI preference stored as JSON (migration 142). */
export const UserUiPreference = sequelize.define('UserUiPreference', {
  userId: { type: DataTypes.UUID, primaryKey: true, field: 'user_id' },
  key: { type: DataTypes.STRING(100), primaryKey: true, field: 'preference_key' },
  value: { type: DataTypes.JSONB, allowNull: false, field: 'preference_value' }
}, { tableName: 'user_ui_preferences', underscored: true, timestamps: true, createdAt: false });
/** Competitor shelf price seen for one of our products (migration 170). */
export const CompetitorPriceObservation = sequelize.define('CompetitorPriceObservation', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' },
  competitorName: { type: DataTypes.STRING(160), allowNull: false, field: 'competitor_name' },
  competitorPrice: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'competitor_price' },
  observedOn: { type: DataTypes.DATEONLY, allowNull: false, field: 'observed_on' },
  source: { type: DataTypes.STRING(300), allowNull: true },
  notes: { type: DataTypes.STRING(1000), allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: false, field: 'created_by' }
}, { tableName: 'competitor_price_observations', underscored: true, timestamps: true, updatedAt: false });
/** Dock slot booked for a purchase order delivery; one active slot per order (migration 171). */
export const SupplierDeliveryAppointment = sequelize.define('SupplierDeliveryAppointment', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  purchaseOrderId: { type: DataTypes.UUID, allowNull: false, field: 'purchase_order_id' },
  warehouseId: { type: DataTypes.UUID, allowNull: false, field: 'warehouse_id' },
  dockCode: { type: DataTypes.STRING(40), allowNull: false, field: 'dock_code' },
  carrierName: { type: DataTypes.STRING(160), allowNull: true, field: 'carrier_name' },
  startsAt: { type: DataTypes.DATE, allowNull: false, field: 'starts_at' },
  endsAt: { type: DataTypes.DATE, allowNull: false, field: 'ends_at' },
  status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'scheduled' },
  notes: { type: DataTypes.STRING(1000), allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: false, field: 'created_by' }
}, { tableName: 'supplier_delivery_appointments', underscored: true, timestamps: true });
/** Customer price quotation with its lines stored as JSON (migration 172). */
export const SalesQuotation = sequelize.define('SalesQuotation', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  quoteNumber: { type: DataTypes.STRING(40), allowNull: false, unique: true, field: 'quote_number' },
  customerName: { type: DataTypes.STRING(160), allowNull: false, field: 'customer_name' },
  customerContact: { type: DataTypes.STRING(160), allowNull: true, field: 'customer_contact' },
  issuedOn: { type: DataTypes.DATEONLY, allowNull: false, field: 'issued_on' },
  validUntil: { type: DataTypes.DATEONLY, allowNull: true, field: 'valid_until' },
  status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'draft' },
  lines: { type: DataTypes.JSONB, allowNull: false },
  subtotal: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  discountAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0, field: 'discount_amount' },
  taxRate: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0, field: 'tax_rate' },
  taxAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0, field: 'tax_amount' },
  total: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  notes: { type: DataTypes.STRING(1000), allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: false, field: 'created_by' }
}, { tableName: 'sales_quotations', underscored: true, timestamps: true });
/** Calibration certificate of a piece of equipment (migration 173). */
export const EquipmentCalibration = sequelize.define('EquipmentCalibration', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  equipmentId: { type: DataTypes.UUID, allowNull: false, field: 'equipment_id' },
  certificateNumber: { type: DataTypes.STRING(120), allowNull: false, field: 'certificate_number' },
  provider: { type: DataTypes.STRING(160), allowNull: false },
  calibratedOn: { type: DataTypes.DATEONLY, allowNull: false, field: 'calibrated_on' },
  expiresOn: { type: DataTypes.DATEONLY, allowNull: false, field: 'expires_on' },
  result: { type: DataTypes.STRING(16), allowNull: false },
  documentReference: { type: DataTypes.STRING(500), allowNull: true, field: 'document_reference' },
  notes: { type: DataTypes.STRING(1000), allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: false, field: 'created_by' }
}, { tableName: 'equipment_calibrations', underscored: true, timestamps: true });
/** Generic reviewed record of one admin operational register module (migration 176). */
export const AdminOperationalRecord = sequelize.define('AdminOperationalRecord', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  moduleKey: { type: DataTypes.STRING(64), allowNull: false, field: 'module_key' },
  reference: { type: DataTypes.STRING(64), allowNull: false, unique: true },
  title: { type: DataTypes.STRING(180), allowNull: false },
  data: { type: DataTypes.JSONB, allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending_review' },
  reviewNote: { type: DataTypes.STRING(1000), allowNull: true, field: 'review_note' },
  createdBy: { type: DataTypes.UUID, allowNull: false, field: 'created_by' },
  reviewedBy: { type: DataTypes.UUID, allowNull: true, field: 'reviewed_by' },
  reviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'reviewed_at' }
}, { tableName: 'admin_operational_records', underscored: true, timestamps: true });
/** Tax filing done by hand on the DJP portal and tracked here (migration 162). */
export const ManualTaxSubmission = sequelize.define('ManualTaxSubmission', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  documentType: { type: DataTypes.STRING(20), allowNull: false, field: 'document_type' },
  periodStart: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_start' },
  periodEnd: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_end' },
  documentCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'document_count' },
  taxAmount: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'tax_amount' },
  externalReference: { type: DataTypes.STRING(120), allowNull: true, field: 'external_reference' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'draft' },
  notes: { type: DataTypes.STRING(1000), allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: false, field: 'created_by' },
  submittedAt: { type: DataTypes.DATE, allowNull: true, field: 'submitted_at' }
}, { tableName: 'manual_tax_submissions', underscored: true, timestamps: true });
/** Activity converted to kg CO2e with a documented emission factor (migration 175). */
export const SustainabilityEmissionActivity = sequelize.define('SustainabilityEmissionActivity', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  activityDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'activity_date' },
  category: { type: DataTypes.STRING(24), allowNull: false },
  description: { type: DataTypes.STRING(240), allowNull: false },
  quantity: { type: DataTypes.DECIMAL(16, 4), allowNull: false },
  unit: { type: DataTypes.STRING(24), allowNull: false },
  emissionFactor: { type: DataTypes.DECIMAL(16, 8), allowNull: false, field: 'emission_factor' },
  factorSource: { type: DataTypes.STRING(240), allowNull: false, field: 'factor_source' },
  kgCo2e: { type: DataTypes.DECIMAL(24, 8), allowNull: false, field: 'kg_co2e' },
  createdBy: { type: DataTypes.UUID, allowNull: false, field: 'created_by' }
}, { tableName: 'sustainability_emission_activities', underscored: true, timestamps: true, updatedAt: false });
/** Supplier invoice captured from an uploaded document, reviewed after a three-way match (migrations 168, 174). */
export const SupplierInvoiceCapture = sequelize.define('SupplierInvoiceCapture', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  supplierName: { type: DataTypes.STRING(180), allowNull: false, field: 'supplier_name' },
  invoiceNumber: { type: DataTypes.STRING(120), allowNull: false, field: 'invoice_number' },
  invoiceDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'invoice_date' },
  dueDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'due_date' },
  currency: { type: DataTypes.CHAR(3), allowNull: false, defaultValue: 'IDR' },
  subtotal: { type: DataTypes.DECIMAL(16, 2), allowNull: false },
  taxAmount: { type: DataTypes.DECIMAL(16, 2), allowNull: false, defaultValue: 0, field: 'tax_amount' },
  totalAmount: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'total_amount' },
  ocrText: { type: DataTypes.TEXT, allowNull: true, field: 'ocr_text' },
  ocrProvider: { type: DataTypes.STRING(40), allowNull: false, defaultValue: 'manual', field: 'ocr_provider' },
  ocrError: { type: DataTypes.STRING(300), allowNull: true, field: 'ocr_error' },
  documentName: { type: DataTypes.STRING(255), allowNull: false, field: 'document_name' },
  documentMime: { type: DataTypes.STRING(80), allowNull: false, field: 'document_mime' },
  documentData: { type: DataTypes.BLOB, allowNull: false, field: 'document_data' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending_review' },
  reviewNote: { type: DataTypes.STRING(1000), allowNull: true, field: 'review_note' },
  createdBy: { type: DataTypes.UUID, allowNull: false, field: 'created_by' },
  reviewedBy: { type: DataTypes.UUID, allowNull: true, field: 'reviewed_by' },
  reviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'reviewed_at' },
  purchaseOrderId: { type: DataTypes.UUID, allowNull: true, field: 'purchase_order_id' },
  matchStatus: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'unmatched', field: 'match_status' },
  matchResult: { type: DataTypes.JSONB, allowNull: false, defaultValue: {}, field: 'match_result' },
  matchedBy: { type: DataTypes.UUID, allowNull: true, field: 'matched_by' },
  matchedAt: { type: DataTypes.DATE, allowNull: true, field: 'matched_at' }
}, { tableName: 'supplier_invoice_captures', underscored: true, timestamps: true });
/** Machine-to-machine API key; only the SHA-256 of the secret is stored (migration 127). */
export const IntegrationApiKey = sequelize.define('IntegrationApiKey', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  name: { type: DataTypes.STRING(120), allowNull: false },
  keyPrefix: { type: DataTypes.STRING(16), allowNull: false, field: 'key_prefix' },
  secretHash: { type: DataTypes.CHAR(64), allowNull: false, unique: true, field: 'secret_hash' },
  scopes: { type: DataTypes.ARRAY(DataTypes.TEXT), allowNull: false, defaultValue: [] },
  rateLimitPerMinute: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 120, field: 'rate_limit_per_minute' },
  lastUsedAt: { type: DataTypes.DATE, allowNull: true, field: 'last_used_at' },
  expiresAt: { type: DataTypes.DATE, allowNull: true, field: 'expires_at' },
  revokedAt: { type: DataTypes.DATE, allowNull: true, field: 'revoked_at' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'integration_api_keys', underscored: true, timestamps: true });
/** Outgoing webhook subscription; payloads are signed with the shared secret (migration 127). */
export const IntegrationWebhookEndpoint = sequelize.define('IntegrationWebhookEndpoint', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  name: { type: DataTypes.STRING(120), allowNull: false },
  url: { type: DataTypes.STRING(2000), allowNull: false },
  secret: { type: DataTypes.STRING(160), allowNull: false },
  events: { type: DataTypes.ARRAY(DataTypes.TEXT), allowNull: false, defaultValue: [] },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'integration_webhook_endpoints', underscored: true, timestamps: true });
/** One webhook delivery and its retry state (migrations 127, 130). */
export const IntegrationWebhookDelivery = sequelize.define('IntegrationWebhookDelivery', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  endpointId: { type: DataTypes.UUID, allowNull: true, field: 'endpoint_id' },
  eventName: { type: DataTypes.STRING(120), allowNull: false, field: 'event_name' },
  payload: { type: DataTypes.JSONB, allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  responseStatus: { type: DataTypes.INTEGER, allowNull: true, field: 'response_status' },
  responseExcerpt: { type: DataTypes.STRING(1000), allowNull: true, field: 'response_excerpt' },
  nextAttemptAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'next_attempt_at' },
  deliveredAt: { type: DataTypes.DATE, allowNull: true, field: 'delivered_at' }
}, { tableName: 'integration_webhook_deliveries', underscored: true, timestamps: true });
/** Inbound courier status webhook, unique per provider and event key (migration 139). */
export const CourierWebhookEvent = sequelize.define('CourierWebhookEvent', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  provider: { type: DataTypes.STRING(40), allowNull: false },
  eventKey: { type: DataTypes.STRING(200), allowNull: false, field: 'event_key' },
  providerShipmentId: { type: DataTypes.STRING(180), allowNull: true, field: 'provider_shipment_id' },
  providerTrackingId: { type: DataTypes.STRING(180), allowNull: true, field: 'provider_tracking_id' },
  providerStatus: { type: DataTypes.STRING(80), allowNull: true, field: 'provider_status' },
  payload: { type: DataTypes.JSONB, allowNull: false },
  status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'received' },
  errorMessage: { type: DataTypes.STRING(1000), allowNull: true, field: 'error_message' },
  receivedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'received_at' },
  processedAt: { type: DataTypes.DATE, allowNull: true, field: 'processed_at' }
}, { tableName: 'courier_webhook_events', underscored: true, timestamps: false });
/** Sidebar menu entry; its path also names the API module it guards (migration 158). */
export const NavigationMenu = sequelize.define('NavigationMenu', {
  menuKey: { type: DataTypes.STRING(120), primaryKey: true, field: 'menu_key' },
  label: { type: DataTypes.STRING(120), allowNull: false },
  path: { type: DataTypes.STRING(240), allowNull: false },
  icon: { type: DataTypes.STRING(16), allowNull: false, defaultValue: '' },
  groupKey: { type: DataTypes.STRING(80), allowNull: false, field: 'group_key' },
  groupLabel: { type: DataTypes.STRING(120), allowNull: false, field: 'group_label' },
  groupOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'group_order' },
  sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'sort_order' },
  collapsible: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'navigation_menus', underscored: true, timestamps: true, createdAt: false });
/** Menu granted to a role with CRUD flags (migration 158 and later). */
export const RoleNavigationMenu = sequelize.define('RoleNavigationMenu', {
  roleId: { type: DataTypes.UUID, primaryKey: true, field: 'role_id' },
  menuKey: { type: DataTypes.STRING(120), primaryKey: true, field: 'menu_key' },
  allowRead: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'allow_read' },
  allowCreate: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'allow_create' },
  allowUpdate: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'allow_update' },
  allowDelete: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'allow_delete' }
}, { tableName: 'role_navigation_menus', underscored: true, timestamps: true, updatedAt: false });
/** Whether a notification event is sent on a channel (migration 163). */
export const NotificationDeliveryRule = sequelize.define('NotificationDeliveryRule', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  eventKey: { type: DataTypes.STRING(80), allowNull: false, field: 'event_key' },
  channel: { type: DataTypes.STRING(20), allowNull: false },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'notification_delivery_rules', underscored: true, timestamps: true, createdAt: false });
/** Parked cashier cart, kept for 24 hours and visible within the author's branches (migration 111). */
export const PosCashierDraft = sequelize.define('PosCashierDraft', {
  id: { type: DataTypes.UUID, primaryKey: true },
  userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
  name: { type: DataTypes.STRING(120), allowNull: false },
  warehouseId: { type: DataTypes.UUID, allowNull: false, field: 'warehouse_id' },
  draft: { type: DataTypes.JSONB, allowNull: false },
  expiresAt: { type: DataTypes.DATE, allowNull: false, field: 'expires_at' }
}, { tableName: 'pos_cashier_drafts', underscored: true, timestamps: true });
/** Symmetric "works with" pair shown to customers as recommendations (migration 076). */
export const ProductCompatibility = sequelize.define('ProductCompatibility', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  compatibleProductId: { type: DataTypes.UUID, allowNull: false, field: 'compatible_product_id' },
  note: { type: DataTypes.STRING(240), allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'product_compatibilities', underscored: true, timestamps: true, updatedAt: false });
/** PPh 23 withheld from a supplier payment (migration 186). Vendor identity is a snapshot at withholding time. */
export const AccountingTaxWithholding = sequelize.define('AccountingTaxWithholding', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  taxType: { type: DataTypes.STRING(10), allowNull: false, field: 'tax_type' },
  openItemPaymentId: { type: DataTypes.UUID, allowNull: false, unique: true, field: 'open_item_payment_id' },
  openItemId: { type: DataTypes.UUID, allowNull: false, field: 'open_item_id' },
  vendorId: { type: DataTypes.UUID, allowNull: false, field: 'vendor_id' },
  category: { type: DataTypes.STRING(20), allowNull: false, field: 'object_category' },
  objectCode: { type: DataTypes.STRING(12), allowNull: true, field: 'object_code' },
  baseAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'base_amount' },
  rate: { type: DataTypes.DECIMAL(5, 2), allowNull: false },
  amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  vendorNpwp: { type: DataTypes.STRING(16), allowNull: true, field: 'vendor_npwp' },
  vendorNitku: { type: DataTypes.STRING(22), allowNull: true, field: 'vendor_nitku' },
  vendorTaxName: { type: DataTypes.STRING(160), allowNull: false, field: 'vendor_tax_name' },
  withoutTaxId: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'without_tax_id' },
  taxPeriod: { type: DataTypes.CHAR(7), allowNull: false, field: 'tax_period' },
  withheldAt: { type: DataTypes.DATEONLY, allowNull: false, field: 'withheld_at' },
  certificateNumber: { type: DataTypes.STRING(40), allowNull: true, field: 'certificate_number' },
  journalId: { type: DataTypes.UUID, allowNull: false, field: 'journal_id' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'accounting_tax_withholdings', underscored: true, timestamps: true });

export const AccountingReceivableFollowUp = sequelize.define('AccountingReceivableFollowUp', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  openItemId: { type: DataTypes.UUID, allowNull: false, field: 'open_item_id' },
  contactMethod: { type: DataTypes.STRING(16), allowNull: false, field: 'contact_method' },
  note: { type: DataTypes.STRING(1000), allowNull: false },
  contactedAt: { type: DataTypes.DATE, allowNull: false, field: 'contacted_at' },
  nextFollowUpAt: { type: DataTypes.DATE, allowNull: true, field: 'next_follow_up_at' },
  reminderNotifiedAt: { type: DataTypes.DATE, allowNull: true, field: 'reminder_notified_at' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  createdAt: { type: DataTypes.DATE, allowNull: false, field: 'created_at' }
}, { tableName: 'accounting_receivable_followups', underscored: true, timestamps: false, updatedAt: false });

export const AccountingAssetSchedule = sequelize.define('AccountingAssetSchedule', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  equipmentId: { type: DataTypes.UUID, allowNull: false, unique: true, field: 'equipment_id' },
  residualValue: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0, field: 'residual_value' },
  usefulLifeMonths: { type: DataTypes.INTEGER, allowNull: false, field: 'useful_life_months' },
  startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'accounting_asset_schedules', underscored: true, timestamps: true });

export const AccountingAssetDepreciation = sequelize.define('AccountingAssetDepreciation', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  scheduleId: { type: DataTypes.UUID, allowNull: false, field: 'schedule_id' },
  periodDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_date' },
  amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  journalId: { type: DataTypes.UUID, allowNull: false, field: 'journal_id' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'accounting_asset_depreciations', underscored: true, timestamps: true });

export const InventoryWarehouse = sequelize.define('InventoryWarehouse', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  code: { type: DataTypes.STRING(40), allowNull: false, unique: true },
  name: { type: DataTypes.STRING(160), allowNull: false },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  capacityQuantity: { type: DataTypes.DECIMAL(14, 3), allowNull: true, field: 'capacity_quantity' },
  capacityAlertThreshold: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 90, field: 'capacity_alert_threshold' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  isPosDefault: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_pos_default' }
}, { tableName: 'inventory_warehouses', underscored: true, timestamps: true });

export const InventoryLocation = sequelize.define('InventoryLocation', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  warehouseId: { type: DataTypes.UUID, allowNull: false, field: 'warehouse_id' },
  parentLocationId: { type: DataTypes.UUID, allowNull: true, field: 'parent_location_id' },
  code: { type: DataTypes.STRING(40), allowNull: false },
  name: { type: DataTypes.STRING(160), allowNull: false },
  locationType: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'storage', field: 'location_type' },
  capacityQuantity: { type: DataTypes.DECIMAL(14, 3), allowNull: true, field: 'capacity_quantity' },
  capacityAlertThreshold: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 90, field: 'capacity_alert_threshold' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'inventory_locations', underscored: true, timestamps: true });

export const InventorySetting = sequelize.define('InventorySetting', {
  id: { type: DataTypes.STRING(40), primaryKey: true, defaultValue: 'default' },
  defaultWarehouseId: { type: DataTypes.UUID, allowNull: false, field: 'default_warehouse_id' },
  // Columns added by later migrations.
  updatedAt: { type: DataTypes.DATE, allowNull: true, field: 'updated_at' }
}, { tableName: 'inventory_settings', underscored: true, timestamps: false });

export const InventoryReorderSetting = sequelize.define('InventoryReorderSetting', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  warehouseId: { type: DataTypes.UUID, allowNull: false, field: 'warehouse_id' },
  itemType: { type: DataTypes.STRING(20), allowNull: false, field: 'item_type' },
  productId: { type: DataTypes.UUID, allowNull: true, field: 'product_id' },
  rawMaterialId: { type: DataTypes.UUID, allowNull: true, field: 'raw_material_id' },
  reorderPoint: { type: DataTypes.DECIMAL(14, 3), allowNull: false, field: 'reorder_point' },
  reorderQuantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false, field: 'reorder_quantity' }
}, { tableName: 'inventory_reorder_settings', underscored: true, timestamps: true });

export const InventoryEvent = sequelize.define('InventoryEvent', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  eventType: { type: DataTypes.STRING(30), allowNull: false, field: 'event_type' },
  reference: { type: DataTypes.STRING(120), allowNull: true },
  occurredAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'occurred_at' },
  notes: { type: DataTypes.STRING(500), allowNull: true },
  actorId: { type: DataTypes.UUID, allowNull: true, field: 'actor_id' },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' }
}, { tableName: 'inventory_events', underscored: true, timestamps: false });

export const InventoryBalance = sequelize.define('InventoryBalance', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  itemType: { type: DataTypes.STRING(20), allowNull: false, field: 'item_type' },
  productId: { type: DataTypes.UUID, allowNull: true, field: 'product_id' },
  rawMaterialId: { type: DataTypes.UUID, allowNull: true, field: 'raw_material_id' },
  locationId: { type: DataTypes.UUID, allowNull: false, field: 'location_id' },
  onHand: { type: DataTypes.DECIMAL(14, 3), allowNull: false, defaultValue: 0, field: 'on_hand' },
  reserved: { type: DataTypes.DECIMAL(14, 3), allowNull: false, defaultValue: 0 },
  averageCost: { type: DataTypes.DECIMAL(14, 4), allowNull: false, defaultValue: 0, field: 'average_cost' },
  updatedAt: { type: DataTypes.DATE, allowNull: true, field: 'updated_at' }
}, { tableName: 'inventory_balances', underscored: true, timestamps: false });

export const InventoryReservation = sequelize.define('InventoryReservation', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  itemType: { type: DataTypes.STRING(20), allowNull: false, field: 'item_type' },
  productId: { type: DataTypes.UUID, allowNull: true, field: 'product_id' },
  rawMaterialId: { type: DataTypes.UUID, allowNull: true, field: 'raw_material_id' },
  locationId: { type: DataTypes.UUID, allowNull: false, field: 'location_id' },
  quantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'reserved' },
  serialNumbers: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'serial_numbers' },
  reference: { type: DataTypes.STRING(120), allowNull: true },
  requestedBy: { type: DataTypes.UUID, allowNull: true, field: 'requested_by' },
  saleId: { type: DataTypes.UUID, allowNull: true, field: 'sale_id' },
  allocatedAt: { type: DataTypes.DATE, allowNull: true, field: 'allocated_at' },
  expiresAt: { type: DataTypes.DATE, allowNull: true, field: 'expires_at' },
  expiredAt: { type: DataTypes.DATE, allowNull: true, field: 'expired_at' },
  releasedAt: { type: DataTypes.DATE, allowNull: true, field: 'released_at' },
  fulfilledAt: { type: DataTypes.DATE, allowNull: true, field: 'fulfilled_at' }
}, { tableName: 'inventory_reservations', underscored: true, timestamps: true });

export const InventoryQualityInspection = sequelize.define('InventoryQualityInspection', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  purchaseOrderReceiptId: { type: DataTypes.UUID, allowNull: false, unique: true, field: 'purchase_order_receipt_id' },
  warehouseId: { type: DataTypes.UUID, allowNull: false, field: 'warehouse_id' },
  quarantineLocationId: { type: DataTypes.UUID, allowNull: false, field: 'quarantine_location_id' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' }
}, { tableName: 'inventory_quality_inspections', underscored: true, timestamps: true });

export const InventoryQualityInspectionLine = sequelize.define('InventoryQualityInspectionLine', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  inspectionId: { type: DataTypes.UUID, allowNull: false, field: 'inspection_id' },
  receiptLineId: { type: DataTypes.UUID, allowNull: false, unique: true, field: 'receipt_line_id' },
  itemType: { type: DataTypes.STRING(20), allowNull: false, field: 'item_type' },
  productId: { type: DataTypes.UUID, allowNull: true, field: 'product_id' },
  rawMaterialId: { type: DataTypes.UUID, allowNull: true, field: 'raw_material_id' },
  quantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false },
  serialNumbers: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'serial_numbers' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' },
  decisionNote: { type: DataTypes.STRING(500), allowNull: true, field: 'decision_note' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' },
  decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' }
}, { tableName: 'inventory_quality_inspection_lines', underscored: true, timestamps: false });

export const InventoryTransferOrder = sequelize.define('InventoryTransferOrder', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  sourceLocationId: { type: DataTypes.UUID, allowNull: false, field: 'source_location_id' },
  destinationLocationId: { type: DataTypes.UUID, allowNull: false, field: 'destination_location_id' },
  transitLocationId: { type: DataTypes.UUID, allowNull: true, field: 'transit_location_id' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending_approval' },
  requestedBy: { type: DataTypes.UUID, allowNull: false, field: 'requested_by' },
  decisionBy: { type: DataTypes.UUID, allowNull: true, field: 'decision_by' },
  notes: { type: DataTypes.STRING(500), allowNull: true },
  scheduledDispatchAt: { type: DataTypes.DATE, allowNull: true, field: 'scheduled_dispatch_at' },
  decisionNote: { type: DataTypes.STRING(500), allowNull: true, field: 'decision_note' },
  dispatchedAt: { type: DataTypes.DATE, allowNull: true, field: 'dispatched_at' },
  receivedAt: { type: DataTypes.DATE, allowNull: true, field: 'received_at' }
}, { tableName: 'inventory_transfer_orders', underscored: true, timestamps: true });

export const InventoryTransferOrderLine = sequelize.define('InventoryTransferOrderLine', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  transferOrderId: { type: DataTypes.UUID, allowNull: false, field: 'transfer_order_id' },
  itemType: { type: DataTypes.STRING(20), allowNull: false, field: 'item_type' },
  productId: { type: DataTypes.UUID, allowNull: true, field: 'product_id' },
  rawMaterialId: { type: DataTypes.UUID, allowNull: true, field: 'raw_material_id' },
  quantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false },
  serialNumbers: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'serial_numbers' }
}, { tableName: 'inventory_transfer_order_lines', underscored: true, timestamps: false });

export const InventoryPutawayTask = sequelize.define('InventoryPutawayTask', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  itemType: { type: DataTypes.STRING(20), allowNull: false, field: 'item_type' },
  productId: { type: DataTypes.UUID, allowNull: true, field: 'product_id' },
  rawMaterialId: { type: DataTypes.UUID, allowNull: true, field: 'raw_material_id' },
  fromLocationId: { type: DataTypes.UUID, allowNull: false, field: 'from_location_id' },
  binLocationId: { type: DataTypes.UUID, allowNull: false, field: 'bin_location_id' },
  quantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  reference: { type: DataTypes.STRING(120), allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  completedBy: { type: DataTypes.UUID, allowNull: true, field: 'completed_by' },
  completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' }
}, { tableName: 'inventory_putaway_tasks', underscored: true, timestamps: true });

export const InventoryLot = sequelize.define('InventoryLot', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  itemType: { type: DataTypes.STRING(20), allowNull: false, field: 'item_type' },
  productId: { type: DataTypes.UUID, allowNull: true, field: 'product_id' },
  rawMaterialId: { type: DataTypes.UUID, allowNull: true, field: 'raw_material_id' },
  locationId: { type: DataTypes.UUID, allowNull: false, field: 'location_id' },
  lotNumber: { type: DataTypes.STRING(100), allowNull: false, field: 'lot_number' },
  expiryDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'expiry_date' },
  receivedQuantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false, field: 'received_quantity' },
  onHand: { type: DataTypes.DECIMAL(14, 3), allowNull: false, field: 'on_hand' },
  unitCost: { type: DataTypes.DECIMAL(14, 4), allowNull: false, field: 'unit_cost' },
  receivedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'received_at' },
  isOnHold: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_on_hold' },
  // Columns added by later migrations.
  createdAt: { type: DataTypes.DATE, allowNull: true, field: 'created_at' }
}, { tableName: 'inventory_lots', underscored: true, timestamps: false });

export const InventorySerial = sequelize.define('InventorySerial', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  itemType: { type: DataTypes.STRING(20), allowNull: false, field: 'item_type' },
  productId: { type: DataTypes.UUID, allowNull: true, field: 'product_id' },
  rawMaterialId: { type: DataTypes.UUID, allowNull: true, field: 'raw_material_id' },
  locationId: { type: DataTypes.UUID, allowNull: false, field: 'location_id' },
  lotId: { type: DataTypes.UUID, allowNull: true, field: 'lot_id' },
  serialNumber: { type: DataTypes.STRING(160), allowNull: false, field: 'serial_number' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'available' },
  isOnHold: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_on_hold' },
  // Columns added by later migrations.
  createdAt: { type: DataTypes.DATE, allowNull: true, field: 'created_at' }
}, { tableName: 'inventory_serials', underscored: true, timestamps: false });

export const InventoryMovement = sequelize.define('InventoryMovement', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  eventId: { type: DataTypes.UUID, allowNull: false, field: 'event_id' },
  itemType: { type: DataTypes.STRING(20), allowNull: false, field: 'item_type' },
  productId: { type: DataTypes.UUID, allowNull: true, field: 'product_id' },
  rawMaterialId: { type: DataTypes.UUID, allowNull: true, field: 'raw_material_id' },
  locationId: { type: DataTypes.UUID, allowNull: false, field: 'location_id' },
  lotId: { type: DataTypes.UUID, allowNull: true, field: 'lot_id' },
  serialId: { type: DataTypes.UUID, allowNull: true, field: 'serial_id' },
  quantityDelta: { type: DataTypes.DECIMAL(14, 3), allowNull: false, field: 'quantity_delta' },
  unitCost: { type: DataTypes.DECIMAL(14, 4), allowNull: false, field: 'unit_cost' },
  valueDelta: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'value_delta' },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' }
}, { tableName: 'inventory_movements', underscored: true, timestamps: false });

export const ProductionRun = sequelize.define('ProductionRun', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  reference: { type: DataTypes.STRING(80), allowNull: false, unique: true },
  locationId: { type: DataTypes.UUID, allowNull: false, field: 'location_id' },
  recipeId: { type: DataTypes.UUID, allowNull: true, field: 'recipe_id' },
  recipeVersion: { type: DataTypes.INTEGER, allowNull: true, field: 'recipe_version' },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  quantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false },
  targetQuantity: { type: DataTypes.DECIMAL(14, 3), allowNull: true, field: 'target_quantity' },
  yieldVariancePercent: { type: DataTypes.DECIMAL(8, 3), allowNull: true, field: 'yield_variance_percent' },
  operatorId: { type: DataTypes.UUID, allowNull: true, field: 'operator_id' },
  startedAt: { type: DataTypes.DATE, allowNull: true, field: 'started_at' },
  completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' },
  actualMaterialUses: { type: DataTypes.JSONB, allowNull: false, defaultValue: {}, field: 'actual_material_uses' },
  byproducts: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'byproducts' },
  waste: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'waste' },
  notes: { type: DataTypes.STRING(500), allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  outputEventId: { type: DataTypes.UUID, allowNull: true, field: 'output_event_id' },
  outputLotId: { type: DataTypes.UUID, allowNull: true, field: 'output_lot_id' },
  qcStatus: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending', field: 'qc_status' },
  qcNote: { type: DataTypes.STRING(500), allowNull: true, field: 'qc_note' },
  qcBy: { type: DataTypes.UUID, allowNull: true, field: 'qc_by' },
  qcAt: { type: DataTypes.DATE, allowNull: true, field: 'qc_at' },
  // Columns added by later migrations.
  recipeName: { type: DataTypes.STRING(160), allowNull: true, field: 'recipe_name' }
}, { tableName: 'production_runs', underscored: true, timestamps: true });

export const ProductionRecipe = sequelize.define('ProductionRecipe', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  name: { type: DataTypes.STRING(160), allowNull: false },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  outputQuantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false, field: 'output_quantity' },
  version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  approvalStatus: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending', field: 'approval_status' },
  approvedBy: { type: DataTypes.UUID, allowNull: true, field: 'approved_by' },
  approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' },
  yieldTolerancePercent: { type: DataTypes.DECIMAL(6, 2), allowNull: false, defaultValue: 0, field: 'yield_tolerance_percent' },
  workInstructions: { type: DataTypes.TEXT, allowNull: true, field: 'work_instructions' },
  instructionAttachments: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'instruction_attachments' },
  steps: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  components: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  notes: { type: DataTypes.STRING(500), allowNull: true },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'production_recipes', underscored: true, timestamps: true });

export const ProductionRecipeMaterial = sequelize.define('ProductionRecipeMaterial', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  recipeId: { type: DataTypes.UUID, allowNull: false, field: 'recipe_id' },
  rawMaterialId: { type: DataTypes.UUID, allowNull: false, field: 'raw_material_id' },
  quantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false },
  substituteMaterialIds: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'substitute_material_ids' }
}, { tableName: 'production_recipe_materials', underscored: true, timestamps: false });

export const ProductionRecipeVersion = sequelize.define('ProductionRecipeVersion', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  recipeId: { type: DataTypes.UUID, allowNull: false, field: 'recipe_id' },
  version: { type: DataTypes.INTEGER, allowNull: false },
  snapshot: { type: DataTypes.JSONB, allowNull: false },
  approvalStatus: { type: DataTypes.STRING(12), allowNull: false, field: 'approval_status' },
  changedBy: { type: DataTypes.UUID, allowNull: true, field: 'changed_by' },
  reviewedBy: { type: DataTypes.UUID, allowNull: true, field: 'reviewed_by' },
  reviewNote: { type: DataTypes.STRING(500), allowNull: true, field: 'review_note' },
  reviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'reviewed_at' }
}, { tableName: 'production_recipe_versions', underscored: true, timestamps: true });

export const ProductionWorkOrder = sequelize.define('ProductionWorkOrder', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  reference: { type: DataTypes.STRING(80), allowNull: false, unique: true },
  recipeId: { type: DataTypes.UUID, allowNull: false, field: 'recipe_id' },
  recipeVersion: { type: DataTypes.INTEGER, allowNull: false, field: 'recipe_version' },
  recipeSnapshot: { type: DataTypes.JSONB, allowNull: false, field: 'recipe_snapshot' },
  locationId: { type: DataTypes.UUID, allowNull: false, field: 'location_id' },
  targetQuantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false, field: 'target_quantity' },
  scheduledAt: { type: DataTypes.DATE, allowNull: false, field: 'scheduled_at' },
  estimatedDurationMinutes: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 60, field: 'estimated_duration_minutes' },
  equipmentIds: { type: DataTypes.ARRAY(DataTypes.UUID), allowNull: false, defaultValue: [], field: 'equipment_ids' },
  operatorId: { type: DataTypes.UUID, allowNull: true, field: 'operator_id' },
  status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'scheduled' },
  startedAt: { type: DataTypes.DATE, allowNull: true, field: 'started_at' },
  completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' },
  productionRunId: { type: DataTypes.UUID, allowNull: true, field: 'production_run_id' },
  notes: { type: DataTypes.STRING(500), allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'production_work_orders', underscored: true, timestamps: true });

export const ProductionStageInspection = sequelize.define('ProductionStageInspection', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  workOrderId: { type: DataTypes.UUID, allowNull: false, field: 'work_order_id' },
  stageIndex: { type: DataTypes.INTEGER, allowNull: false, field: 'stage_index' },
  stageName: { type: DataTypes.STRING(160), allowNull: false, field: 'stage_name' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' },
  measurements: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  note: { type: DataTypes.STRING(500), allowNull: true },
  inspectedBy: { type: DataTypes.UUID, allowNull: true, field: 'inspected_by' },
  inspectedAt: { type: DataTypes.DATE, allowNull: true, field: 'inspected_at' }
}, { tableName: 'production_stage_inspections', underscored: true, timestamps: true });

export const ProductionMaterialLine = sequelize.define('ProductionMaterialLine', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  productionRunId: { type: DataTypes.UUID, allowNull: false, field: 'production_run_id' },
  rawMaterialId: { type: DataTypes.UUID, allowNull: false, field: 'raw_material_id' },
  quantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false },
  unitCost: { type: DataTypes.DECIMAL(14, 4), allowNull: false },
  sourceEventId: { type: DataTypes.UUID, allowNull: true, field: 'source_event_id' },
  sourceLots: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'source_lots' }
}, { tableName: 'production_material_lines', underscored: true, timestamps: false });

export const ProductionEquipmentLine = sequelize.define('ProductionEquipmentLine', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  productionRunId: { type: DataTypes.UUID, allowNull: false, field: 'production_run_id' },
  equipmentId: { type: DataTypes.UUID, allowNull: false, field: 'equipment_id' }
}, { tableName: 'production_equipment_lines', underscored: true, timestamps: false });

export const InventoryStocktake = sequelize.define('InventoryStocktake', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  locationId: { type: DataTypes.UUID, allowNull: false, field: 'location_id' },
  status: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'draft' },
  countDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'count_date' },
  notes: { type: DataTypes.STRING(500), allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  postedAt: { type: DataTypes.DATE, allowNull: true, field: 'posted_at' },
  cycleCountTaskId: { type: DataTypes.UUID, allowNull: true, unique: true, field: 'cycle_count_task_id' }
}, { tableName: 'inventory_stocktakes', underscored: true, timestamps: true });

export const InventoryCycleCountSchedule = sequelize.define('InventoryCycleCountSchedule', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  locationId: { type: DataTypes.UUID, allowNull: false, field: 'location_id' },
  name: { type: DataTypes.STRING(160), allowNull: false },
  frequencyDays: { type: DataTypes.INTEGER, allowNull: false, field: 'frequency_days' },
  nextDueDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'next_due_date' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'inventory_cycle_count_schedules', underscored: true, timestamps: true });

export const InventoryCycleCountTask = sequelize.define('InventoryCycleCountTask', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  scheduleId: { type: DataTypes.UUID, allowNull: false, field: 'schedule_id' },
  locationId: { type: DataTypes.UUID, allowNull: false, field: 'location_id' },
  dueDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'due_date' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'due' },
  riskScore: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'risk_score' },
  riskFactors: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'risk_factors' }
}, { tableName: 'inventory_cycle_count_tasks', underscored: true, timestamps: true });

export const InventoryStocktakeLine = sequelize.define('InventoryStocktakeLine', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  stocktakeId: { type: DataTypes.UUID, allowNull: false, field: 'stocktake_id' },
  itemType: { type: DataTypes.STRING(20), allowNull: false, field: 'item_type' },
  productId: { type: DataTypes.UUID, allowNull: true, field: 'product_id' },
  rawMaterialId: { type: DataTypes.UUID, allowNull: true, field: 'raw_material_id' },
  expectedQuantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false, field: 'expected_quantity' },
  countedQuantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false, field: 'counted_quantity' },
  unitCost: { type: DataTypes.DECIMAL(14, 4), allowNull: false, field: 'unit_cost' },
  lotNumber: { type: DataTypes.STRING(100), allowNull: true, field: 'lot_number' },
  expiryDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'expiry_date' },
  expectedSerialNumbers: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'expected_serial_numbers' },
  serialNumbers: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'serial_numbers' }
}, { tableName: 'inventory_stocktake_lines', underscored: true, timestamps: false });

export const InventoryApproval = sequelize.define('InventoryApproval', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  requestType: { type: DataTypes.STRING(20), allowNull: false, field: 'request_type' },
  payload: { type: DataTypes.JSONB, allowNull: false },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' },
  approvalStep: { type: DataTypes.SMALLINT, allowNull: false, defaultValue: 0, field: 'approval_step' },
  firstApprovedBy: { type: DataTypes.UUID, allowNull: true, field: 'first_approved_by' },
  firstApprovedAt: { type: DataTypes.DATE, allowNull: true, field: 'first_approved_at' },
  requestedBy: { type: DataTypes.UUID, allowNull: false, field: 'requested_by' },
  decisionBy: { type: DataTypes.UUID, allowNull: true, field: 'decision_by' },
  decisionAt: { type: DataTypes.DATE, allowNull: true, field: 'decision_at' },
  decisionNote: { type: DataTypes.STRING(500), allowNull: true, field: 'decision_note' },
  result: { type: DataTypes.JSONB, allowNull: true }
}, { tableName: 'inventory_approvals', underscored: true, timestamps: true });

export const InventoryApprovalStep = sequelize.define('InventoryApprovalStep', {
  id: { type: DataTypes.UUID, primaryKey: true },
  approvalId: { type: DataTypes.UUID, allowNull: false, field: 'approval_id' },
  step: { type: DataTypes.SMALLINT, allowNull: false },
  decision: { type: DataTypes.STRING(12), allowNull: false },
  actorId: { type: DataTypes.UUID, allowNull: true, field: 'actor_id' },
  note: { type: DataTypes.STRING(500), allowNull: true }
}, { tableName: 'inventory_approval_steps', underscored: true, timestamps: true, updatedAt: false });

export const InventoryRecallEvent = sequelize.define('InventoryRecallEvent', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  lotId: { type: DataTypes.UUID, allowNull: true, field: 'lot_id' },
  serialId: { type: DataTypes.UUID, allowNull: true, field: 'serial_id' },
  action: { type: DataTypes.STRING(10), allowNull: false },
  reason: { type: DataTypes.STRING(500), allowNull: false },
  actorId: { type: DataTypes.UUID, allowNull: true, field: 'actor_id' }
}, { tableName: 'inventory_recall_events', underscored: true, timestamps: true, updatedAt: false });

export const SaleItem = sequelize.define('SaleItem', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  saleId: { type: DataTypes.UUID, allowNull: false, field: 'sale_id' },
  productId: { type: DataTypes.UUID, allowNull: true, field: 'product_id' },
  promotionId: { type: DataTypes.UUID, allowNull: true, field: 'promotion_id' },
  priceRuleId: { type: DataTypes.UUID, allowNull: true, field: 'price_rule_id' },
  productName: { type: DataTypes.STRING(160), allowNull: false, field: 'product_name' },
  sku: { type: DataTypes.STRING(80), allowNull: false },
  warrantyDays: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'warranty_days' },
  itemNote: { type: DataTypes.STRING(500), allowNull: true, field: 'item_note' },
  unitPrice: { type: DataTypes.DECIMAL(19, 2), allowNull: false, field: 'unit_price' },
  costPrice: { type: DataTypes.DECIMAL(19, 2), allowNull: false, field: 'cost_price' },
  quantity: { type: DataTypes.INTEGER, allowNull: false },
  lineTotal: { type: DataTypes.DECIMAL(19, 2), allowNull: false, field: 'line_total' }
}, { tableName: 'sale_items', underscored: true, timestamps: true });

export const ProductWarrantyClaim = sequelize.define('ProductWarrantyClaim', {
  id: { type: DataTypes.UUID, primaryKey: true },
  saleId: { type: DataTypes.UUID, allowNull: false, field: 'sale_id' },
  saleItemId: { type: DataTypes.UUID, allowNull: false, field: 'sale_item_id' },
  customerId: { type: DataTypes.UUID, allowNull: false, field: 'customer_id' },
  quantity: { type: DataTypes.INTEGER, allowNull: false },
  idempotencyKey: { type: DataTypes.STRING(120), allowNull: false, unique: true, field: 'idempotency_key' },
  requestHash: { type: DataTypes.STRING(64), allowNull: false, field: 'request_hash' },
  issueDescription: { type: DataTypes.STRING(2000), allowNull: false, field: 'issue_description' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'submitted' },
  resolutionNotes: { type: DataTypes.STRING(1000), allowNull: true, field: 'resolution_notes' },
  resolvedAt: { type: DataTypes.DATE, allowNull: true, field: 'resolved_at' },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'product_warranty_claims', underscored: true, timestamps: true });

export const ProductWarrantyClaimEvent = sequelize.define('ProductWarrantyClaimEvent', {
  id: { type: DataTypes.UUID, primaryKey: true },
  claimId: { type: DataTypes.UUID, allowNull: false, field: 'claim_id' },
  fromStatus: { type: DataTypes.STRING(20), allowNull: true, field: 'from_status' },
  toStatus: { type: DataTypes.STRING(20), allowNull: false, field: 'to_status' },
  note: { type: DataTypes.STRING(1000), allowNull: true },
  actorId: { type: DataTypes.UUID, allowNull: true, field: 'actor_id' }
}, { tableName: 'product_warranty_claim_events', underscored: true, timestamps: true, updatedAt: false });

export const SaleReturn = sequelize.define('SaleReturn', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  saleId: { type: DataTypes.UUID, allowNull: false, field: 'sale_id' },
  idempotencyKey: { type: DataTypes.STRING(120), allowNull: true, unique: true, field: 'idempotency_key' },
  requestHash: { type: DataTypes.STRING(64), allowNull: true, field: 'request_hash' },
  reason: { type: DataTypes.STRING(500), allowNull: false },
  refundPaymentMethod: { type: DataTypes.STRING(30), allowNull: false, field: 'refund_payment_method' },
  refundAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'refund_amount' },
  giftCardRefundAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0, field: 'gift_card_refund_amount' },
  storeCreditRefundAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0, field: 'store_credit_refund_amount' },
  revenueAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'revenue_amount' },
  taxAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'tax_amount' },
  restockedCost: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'restocked_cost' },
  actorId: { type: DataTypes.UUID, allowNull: true, field: 'actor_id' }
}, { tableName: 'sale_returns', underscored: true, timestamps: true });

export const SaleExchange = sequelize.define('SaleExchange', {
  id: { type: DataTypes.UUID, primaryKey: true },
  sourceSaleId: { type: DataTypes.UUID, allowNull: false, field: 'source_sale_id' },
  saleReturnId: { type: DataTypes.UUID, allowNull: false, unique: true, field: 'sale_return_id' },
  replacementSaleId: { type: DataTypes.UUID, allowNull: false, unique: true, field: 'replacement_sale_id' },
  idempotencyKey: { type: DataTypes.STRING(120), allowNull: false, unique: true, field: 'idempotency_key' },
  requestHash: { type: DataTypes.STRING(64), allowNull: false, field: 'request_hash' },
  refundAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'refund_amount' },
  storeCreditUsed: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'store_credit_used' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'sale_exchanges', underscored: true, timestamps: true });

export const SaleVoidRequest = sequelize.define('SaleVoidRequest', {
  id: { type: DataTypes.UUID, primaryKey: true },
  saleId: { type: DataTypes.UUID, allowNull: false, field: 'sale_id' },
  reason: { type: DataTypes.STRING(500), allowNull: false },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' },
  approvalStep: { type: DataTypes.SMALLINT, allowNull: false, defaultValue: 0, field: 'approval_step' },
  firstApprovedBy: { type: DataTypes.UUID, allowNull: true, field: 'first_approved_by' },
  firstApprovedAt: { type: DataTypes.DATE, allowNull: true, field: 'first_approved_at' },
  requestedBy: { type: DataTypes.UUID, allowNull: true, field: 'requested_by' },
  decisionBy: { type: DataTypes.UUID, allowNull: true, field: 'decision_by' },
  decisionNote: { type: DataTypes.STRING(500), allowNull: true, field: 'decision_note' },
  decisionAt: { type: DataTypes.DATE, allowNull: true, field: 'decision_at' },
  saleReturnId: { type: DataTypes.UUID, allowNull: true, field: 'sale_return_id' }
}, { tableName: 'sale_void_requests', underscored: true, timestamps: true });

export const SaleVoidApprovalStep = sequelize.define('SaleVoidApprovalStep', {
  id: { type: DataTypes.UUID, primaryKey: true },
  requestId: { type: DataTypes.UUID, allowNull: false, field: 'request_id' },
  step: { type: DataTypes.SMALLINT, allowNull: false },
  decision: { type: DataTypes.STRING(12), allowNull: false },
  actorId: { type: DataTypes.UUID, allowNull: true, field: 'actor_id' },
  note: { type: DataTypes.STRING(500), allowNull: false }
}, { tableName: 'sale_void_approval_steps', underscored: true, timestamps: true, updatedAt: false });

export const PosTransactionReview = sequelize.define('PosTransactionReview', {
  id: { type: DataTypes.UUID, primaryKey: true },
  eventType: { type: DataTypes.STRING(12), allowNull: false, field: 'event_type' },
  eventId: { type: DataTypes.UUID, allowNull: false, field: 'event_id' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'reviewed' },
  note: { type: DataTypes.STRING(1000), allowNull: false },
  reviewedBy: { type: DataTypes.UUID, allowNull: true, field: 'reviewed_by' },
  reviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'reviewed_at' }
}, { tableName: 'pos_transaction_reviews', underscored: true, timestamps: true });

export const PosTransactionReviewEvent = sequelize.define('PosTransactionReviewEvent', {
  id: { type: DataTypes.UUID, primaryKey: true },
  reviewId: { type: DataTypes.UUID, allowNull: false, field: 'review_id' },
  status: { type: DataTypes.STRING(12), allowNull: false },
  note: { type: DataTypes.STRING(1000), allowNull: false },
  actorId: { type: DataTypes.UUID, allowNull: true, field: 'actor_id' }
}, { tableName: 'pos_transaction_review_events', underscored: true, timestamps: true, updatedAt: false });

export const CustomerReturnRequest = sequelize.define('CustomerReturnRequest', {
  id: { type: DataTypes.UUID, primaryKey: true },
  saleId: { type: DataTypes.UUID, allowNull: false, field: 'sale_id' },
  customerId: { type: DataTypes.UUID, allowNull: false, field: 'customer_id' },
  requestedBy: { type: DataTypes.UUID, allowNull: false, field: 'requested_by' },
  idempotencyKey: { type: DataTypes.STRING(120), allowNull: false, unique: true, field: 'idempotency_key' },
  requestData: { type: DataTypes.JSONB, allowNull: false, field: 'request_data' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' },
  decisionBy: { type: DataTypes.UUID, allowNull: true, field: 'decision_by' },
  decisionNote: { type: DataTypes.STRING(500), allowNull: true, field: 'decision_note' },
  decisionAt: { type: DataTypes.DATE, allowNull: true, field: 'decision_at' },
  saleReturnId: { type: DataTypes.UUID, allowNull: true, field: 'sale_return_id' }
}, { tableName: 'customer_return_requests', underscored: true, timestamps: true });

export const SaleReturnLine = sequelize.define('SaleReturnLine', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  returnId: { type: DataTypes.UUID, allowNull: false, field: 'return_id' },
  saleItemId: { type: DataTypes.UUID, allowNull: false, field: 'sale_item_id' },
  sourceMovementId: { type: DataTypes.UUID, allowNull: true, field: 'source_movement_id' },
  serialId: { type: DataTypes.UUID, allowNull: true, field: 'serial_id' },
  quantity: { type: DataTypes.INTEGER, allowNull: false },
  restocked: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  revenueAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'revenue_amount' },
  taxAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'tax_amount' },
  costAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'cost_amount' },
  // Columns added by later migrations.
  createdAt: { type: DataTypes.DATE, allowNull: true, field: 'created_at' }
}, { tableName: 'sale_return_lines', underscored: true, timestamps: false });

export const OutboxEvent = sequelize.define('OutboxEvent', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  aggregateId: { type: DataTypes.UUID, allowNull: false, field: 'aggregate_id' },
  eventType: { type: DataTypes.STRING(100), allowNull: false, field: 'event_type' },
  payload: { type: DataTypes.JSONB, allowNull: false },
  attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  nextAttemptAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'next_attempt_at' },
  publishedAt: { type: DataTypes.DATE, allowNull: true, field: 'published_at' },
  /** Set when publishing gave up after OUTBOX_MAX_ATTEMPTS; the event is no longer claimed. */
  deadAt: { type: DataTypes.DATE, allowNull: true, field: 'dead_at' },
  lastError: { type: DataTypes.STRING(1000), allowNull: true, field: 'last_error' }
}, { tableName: 'outbox_events', underscored: true, timestamps: true });

export const EmailOutbox = sequelize.define('EmailOutbox', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  saleId: { type: DataTypes.UUID, allowNull: false, unique: true, field: 'sale_id' },
  recipient: { type: DataTypes.STRING(254), allowNull: false },
  payload: { type: DataTypes.JSONB, allowNull: false },
  status: { type: DataTypes.ENUM('pending', 'sending', 'sent'), allowNull: false, defaultValue: 'pending' },
  attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  nextAttemptAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'next_attempt_at' },
  leaseUntil: { type: DataTypes.DATE, allowNull: true, field: 'lease_until' },
  lastError: { type: DataTypes.STRING(300), allowNull: true, field: 'last_error' },
  sentAt: { type: DataTypes.DATE, allowNull: true, field: 'sent_at' }
}, { tableName: 'email_outbox', underscored: true, timestamps: true });

export const PushDevice = sequelize.define('PushDevice', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
  token: { type: DataTypes.TEXT, allowNull: false, unique: true },
  platform: { type: DataTypes.ENUM('android', 'ios', 'web'), allowNull: false },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  lastUsedAt: { type: DataTypes.DATE, allowNull: true, field: 'last_used_at' }
}, { tableName: 'push_devices', underscored: true, timestamps: true });

export const NotificationOutbox = sequelize.define('NotificationOutbox', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  saleId: { type: DataTypes.UUID, allowNull: false, field: 'sale_id' },
  userId: { type: DataTypes.UUID, allowNull: true, field: 'user_id' },
  channel: { type: DataTypes.ENUM('whatsapp', 'push'), allowNull: false },
  recipient: { type: DataTypes.STRING(254), allowNull: true },
  payload: { type: DataTypes.JSONB, allowNull: false },
  status: { type: DataTypes.ENUM('pending', 'sending', 'sent'), allowNull: false, defaultValue: 'pending' },
  attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  nextAttemptAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'next_attempt_at' },
  leaseUntil: { type: DataTypes.DATE, allowNull: true, field: 'lease_until' },
  lastError: { type: DataTypes.STRING(300), allowNull: true, field: 'last_error' },
  sentAt: { type: DataTypes.DATE, allowNull: true, field: 'sent_at' }
}, { tableName: 'notification_outbox', underscored: true, timestamps: true, indexes: [
  { unique: true, fields: ['sale_id', 'channel'] },
  { fields: ['channel', 'next_attempt_at'] }
] });

export const UserNotification = sequelize.define('UserNotification', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
  category: { type: DataTypes.STRING(24), allowNull: false },
  title: { type: DataTypes.STRING(160), allowNull: false },
  body: { type: DataTypes.STRING(500), allowNull: false },
  data: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  readAt: { type: DataTypes.DATE, allowNull: true, field: 'read_at' }
}, { tableName: 'user_notifications', underscored: true, timestamps: true, indexes: [
  { fields: ['user_id', 'created_at'] },
  { fields: ['user_id', 'read_at'] }
] });

export const DailyReportRun = sequelize.define('DailyReportRun', {
  reportDate: { type: DataTypes.DATEONLY, primaryKey: true, field: 'report_date' },
  status: { type: DataTypes.STRING(20), allowNull: false },
  leaseUntil: { type: DataTypes.DATE, allowNull: false, field: 'lease_until' },
  sentAt: { type: DataTypes.DATE, allowNull: true, field: 'sent_at' },
  lastError: { type: DataTypes.STRING(300), allowNull: true, field: 'last_error' }
}, { tableName: 'daily_report_runs', underscored: true, timestamps: true });

export const ScheduledCustomReport = sequelize.define('ScheduledCustomReport', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' },
  name: { type: DataTypes.STRING(120), allowNull: false },
  createdBy: { type: DataTypes.UUID, allowNull: false, field: 'created_by' },
  recipientEmail: { type: DataTypes.STRING(254), allowNull: false, field: 'recipient_email' },
  reportTypes: { type: DataTypes.JSONB, allowNull: false, field: 'report_types' },
  frequency: { type: DataTypes.STRING(12), allowNull: false },
  sendHour: { type: DataTypes.INTEGER, allowNull: false, field: 'send_hour' },
  sendMinute: { type: DataTypes.INTEGER, allowNull: false, field: 'send_minute' },
  weekday: { type: DataTypes.INTEGER, allowNull: true },
  dayOfMonth: { type: DataTypes.INTEGER, allowNull: true, field: 'day_of_month' },
  timezone: { type: DataTypes.STRING(80), allowNull: false, defaultValue: 'Asia/Jakarta' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  lastRunPeriod: { type: DataTypes.STRING(40), allowNull: true, field: 'last_run_period' },
  lastRunAt: { type: DataTypes.DATE, allowNull: true, field: 'last_run_at' }
}, { tableName: 'scheduled_custom_reports', underscored: true, timestamps: true, indexes: [
  { fields: ['active', 'frequency'] }
] });

export const AuditLog = sequelize.define('AuditLog', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  userId: { type: DataTypes.UUID, allowNull: true, field: 'user_id' },
  actorRole: { type: DataTypes.STRING(50), allowNull: true, field: 'actor_role' },
  action: { type: DataTypes.STRING(120), allowNull: false },
  resourceType: { type: DataTypes.STRING(80), allowNull: false, field: 'resource_type' },
  resourceId: { type: DataTypes.STRING(120), allowNull: true, field: 'resource_id' },
  method: { type: DataTypes.STRING(10), allowNull: false },
  path: { type: DataTypes.STRING(500), allowNull: false },
  statusCode: { type: DataTypes.INTEGER, allowNull: false, field: 'status_code' },
  outcome: { type: DataTypes.STRING(10), allowNull: false },
  changedFields: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'changed_fields' },
  changeReason: { type: DataTypes.STRING(1000), allowNull: true, field: 'change_reason' },
  ipAddress: { type: DataTypes.STRING(64), allowNull: true, field: 'ip_address' },
  userAgent: { type: DataTypes.STRING(500), allowNull: true, field: 'user_agent' },
  requestId: { type: DataTypes.STRING(120), allowNull: true, field: 'request_id' }
}, { tableName: 'audit_logs', underscored: true, timestamps: true, updatedAt: false });

export const ChatMessage = sequelize.define('ChatMessage', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
  userName: { type: DataTypes.STRING(120), allowNull: false, field: 'user_name' },
  message: { type: DataTypes.STRING(2000), allowNull: false }
}, { tableName: 'chat_messages', underscored: true, timestamps: true, updatedAt: false });

export const HREmployee = sequelize.define('HREmployee', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  userId: { type: DataTypes.UUID, allowNull: true, unique: true, field: 'user_id' },
  employeeCode: { type: DataTypes.STRING(40), allowNull: false, unique: true, field: 'employee_code' },
  fullName: { type: DataTypes.STRING(160), allowNull: false, field: 'full_name' },
  email: { type: DataTypes.STRING(254), allowNull: true },
  phone: { type: DataTypes.STRING(30), allowNull: true },
  department: { type: DataTypes.STRING(100), allowNull: false },
  branchCode: { type: DataTypes.STRING(80), allowNull: true, field: 'branch_code' },
  costCenterCode: { type: DataTypes.STRING(80), allowNull: true, field: 'cost_center_code' },
  jobTitle: { type: DataTypes.STRING(120), allowNull: false, field: 'job_title' },
  employmentType: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'permanent', field: 'employment_type' },
  hireDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'hire_date' },
  terminationDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'termination_date' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'active' },
  monthlyBaseSalary: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0, field: 'monthly_base_salary' },
  monthlyFixedAllowance: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0, field: 'monthly_fixed_allowance' },
  taxStatus: { type: DataTypes.STRING(3), allowNull: false, defaultValue: 'TK0', field: 'tax_status' },
  bpjsHealthMember: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'bpjs_health_member' },
  bpjsEmploymentMember: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'bpjs_employment_member' },
  bpjsWorkRiskClass: { type: DataTypes.SMALLINT, allowNull: false, defaultValue: 1, field: 'bpjs_work_risk_class' },
  annualLeaveDays: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 12, field: 'annual_leave_days' },
  // Columns added by later migrations.
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' },
  employmentEndDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'employment_end_date' },
  profileData: { type: DataTypes.JSONB, allowNull: true, defaultValue: {}, field: 'profile_data' },
  workLocation: { type: DataTypes.STRING(120), allowNull: true, field: 'work_location' },
  probationEndDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'probation_end_date' },
  profileCompletionOverride: { type: DataTypes.SMALLINT, allowNull: true, field: 'profile_completion_override' }
}, { tableName: 'hr_employees', underscored: true, timestamps: true });

export const HRShiftTemplate = sequelize.define('HRShiftTemplate', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  name: { type: DataTypes.STRING(100), allowNull: false, unique: true },
  startTime: { type: DataTypes.TIME, allowNull: false, field: 'start_time' },
  endTime: { type: DataTypes.TIME, allowNull: false, field: 'end_time' },
  breakMinutes: { type: DataTypes.SMALLINT, allowNull: false, defaultValue: 0, field: 'break_minutes' },
  graceMinutes: { type: DataTypes.SMALLINT, allowNull: false, defaultValue: 0, field: 'grace_minutes' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'hr_shift_templates', underscored: true, timestamps: true });

export const HRShiftAssignment = sequelize.define('HRShiftAssignment', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  shiftId: { type: DataTypes.UUID, allowNull: false, field: 'shift_id' },
  workDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'work_date' },
  assignedBy: { type: DataTypes.UUID, allowNull: true, field: 'assigned_by' },
  notes: { type: DataTypes.STRING(500), allowNull: true },
  // Columns added by later migrations.
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' }
}, { tableName: 'hr_shift_assignments', underscored: true, timestamps: true, updatedAt: false });

export const HRAttendanceRecord = sequelize.define('HRAttendanceRecord', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  attendanceDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'attendance_date' },
  shiftAssignmentId: { type: DataTypes.UUID, allowNull: true, field: 'shift_assignment_id' },
  checkInAt: { type: DataTypes.DATE, allowNull: true, field: 'check_in_at' },
  checkOutAt: { type: DataTypes.DATE, allowNull: true, field: 'check_out_at' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'present' },
  source: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'self_service' },
  correctionNote: { type: DataTypes.STRING(500), allowNull: true, field: 'correction_note' },
  approvedBy: { type: DataTypes.UUID, allowNull: true, field: 'approved_by' }
}, { tableName: 'hr_attendance_records', underscored: true, timestamps: true });

export const HRLeavePolicy = sequelize.define('HRLeavePolicy', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  code: { type: DataTypes.STRING(40), allowNull: false, unique: true },
  name: { type: DataTypes.STRING(100), allowNull: false },
  annualQuotaDays: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0, field: 'annual_quota_days' },
  paid: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'hr_leave_policies', underscored: true, timestamps: true });

export const HRLeaveRequest = sequelize.define('HRLeaveRequest', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  policyId: { type: DataTypes.UUID, allowNull: false, field: 'policy_id' },
  startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
  endDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'end_date' },
  requestedDays: { type: DataTypes.DECIMAL(5, 2), allowNull: false, field: 'requested_days' },
  reason: { type: DataTypes.STRING(1000), allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' },
  decisionNote: { type: DataTypes.STRING(500), allowNull: true, field: 'decision_note' },
  decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' }
}, { tableName: 'hr_leave_requests', underscored: true, timestamps: true });

export const HROvertimeRequest = sequelize.define('HROvertimeRequest', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  workDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'work_date' },
  hours: { type: DataTypes.DECIMAL(5, 2), allowNull: false },
  multiplier: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 1.5 },
  reason: { type: DataTypes.STRING(500), allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' },
  decisionNote: { type: DataTypes.STRING(500), allowNull: true, field: 'decision_note' },
  decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' }
}, { tableName: 'hr_overtime_requests', underscored: true, timestamps: true });

export const HRPayrollRule = sequelize.define('HRPayrollRule', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  effectiveFrom: { type: DataTypes.DATEONLY, allowNull: false, unique: true, field: 'effective_from' },
  effectiveTo: { type: DataTypes.DATEONLY, allowNull: true, field: 'effective_to' },
  bpjsHealthEmployeeRate: { type: DataTypes.DECIMAL(7, 6), allowNull: false, field: 'bpjs_health_employee_rate' },
  bpjsHealthEmployerRate: { type: DataTypes.DECIMAL(7, 6), allowNull: false, field: 'bpjs_health_employer_rate' },
  bpjsHealthWageCap: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'bpjs_health_wage_cap' },
  bpjsJhtEmployeeRate: { type: DataTypes.DECIMAL(7, 6), allowNull: false, field: 'bpjs_jht_employee_rate' },
  bpjsJhtEmployerRate: { type: DataTypes.DECIMAL(7, 6), allowNull: false, field: 'bpjs_jht_employer_rate' },
  bpjsJpEmployeeRate: { type: DataTypes.DECIMAL(7, 6), allowNull: false, field: 'bpjs_jp_employee_rate' },
  bpjsJpEmployerRate: { type: DataTypes.DECIMAL(7, 6), allowNull: false, field: 'bpjs_jp_employer_rate' },
  bpjsJpWageCap: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'bpjs_jp_wage_cap' },
  bpjsJkkEmployerRate: { type: DataTypes.DECIMAL(7, 6), allowNull: false, field: 'bpjs_jkk_employer_rate' },
  bpjsJkmEmployerRate: { type: DataTypes.DECIMAL(7, 6), allowNull: false, field: 'bpjs_jkm_employer_rate' },
  pph21PtkpByStatus: { type: DataTypes.JSONB, allowNull: false, field: 'pph21_ptkp_by_status' },
  pph21Brackets: { type: DataTypes.JSONB, allowNull: false, field: 'pph21_brackets' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_payroll_rules', underscored: true, timestamps: true, updatedAt: false });

export const HRPayrollRun = sequelize.define('HRPayrollRun', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  payrollMonth: { type: DataTypes.DATEONLY, allowNull: false, unique: true, field: 'payroll_month' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'draft' },
  rulesSnapshot: { type: DataTypes.JSONB, allowNull: false, field: 'rules_snapshot' },
  employeeCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'employee_count' },
  grossTotal: { type: DataTypes.DECIMAL(16, 2), allowNull: false, defaultValue: 0, field: 'gross_total' },
  deductionTotal: { type: DataTypes.DECIMAL(16, 2), allowNull: false, defaultValue: 0, field: 'deduction_total' },
  netTotal: { type: DataTypes.DECIMAL(16, 2), allowNull: false, defaultValue: 0, field: 'net_total' },
  preparedBy: { type: DataTypes.UUID, allowNull: true, field: 'prepared_by' },
  approvedBy: { type: DataTypes.UUID, allowNull: true, field: 'approved_by' },
  approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' }
}, { tableName: 'hr_payroll_runs', underscored: true, timestamps: true });

export const HRPayrollLine = sequelize.define('HRPayrollLine', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  payrollRunId: { type: DataTypes.UUID, allowNull: false, field: 'payroll_run_id' },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  baseSalary: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'base_salary' },
  fixedAllowance: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'fixed_allowance' },
  overtimePay: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'overtime_pay' },
  unpaidAbsenceDeduction: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'unpaid_absence_deduction' },
  pph21: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  bpjsHealthEmployee: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'bpjs_health_employee' },
  bpjsJhtEmployee: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'bpjs_jht_employee' },
  bpjsJpEmployee: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'bpjs_jp_employee' },
  otherDeduction: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0, field: 'other_deduction' },
  bpjsEmployerTotal: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'bpjs_employer_total' },
  grossPay: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'gross_pay' },
  netPay: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'net_pay' },
  details: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} }
}, { tableName: 'hr_payroll_lines', underscored: true, timestamps: true, updatedAt: false });

export const HRKpiReview = sequelize.define('HRKpiReview', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  periodStart: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_start' },
  periodEnd: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_end' },
  metrics: { type: DataTypes.JSONB, allowNull: false },
  score: { type: DataTypes.DECIMAL(5, 2), allowNull: false },
  managerComment: { type: DataTypes.STRING(2000), allowNull: true, field: 'manager_comment' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'draft' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  approvedBy: { type: DataTypes.UUID, allowNull: true, field: 'approved_by' },
  approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' }
}, { tableName: 'hr_kpi_reviews', underscored: true, timestamps: true });

export const HRJobOpening = sequelize.define('HRJobOpening', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  title: { type: DataTypes.STRING(120), allowNull: false },
  department: { type: DataTypes.STRING(100), allowNull: false },
  employmentType: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'permanent', field: 'employment_type' },
  description: { type: DataTypes.STRING(3000), allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'open' },
  openingDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'opening_date' },
  closingDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'closing_date' },
  approvedBudget: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0, field: 'approved_budget' },
  actualCost: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0, field: 'actual_cost' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_job_openings', underscored: true, timestamps: true });

export const HRCandidate = sequelize.define('HRCandidate', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  openingId: { type: DataTypes.UUID, allowNull: true, field: 'opening_id' },
  fullName: { type: DataTypes.STRING(160), allowNull: false, field: 'full_name' },
  email: { type: DataTypes.STRING(254), allowNull: false },
  phone: { type: DataTypes.STRING(30), allowNull: true },
  source: { type: DataTypes.STRING(120), allowNull: true },
  sourceDetail: { type: DataTypes.STRING(160), allowNull: true, field: 'source_detail' },
  referredByEmployeeId: { type: DataTypes.UUID, allowNull: true, field: 'referred_by_employee_id' },
  stage: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'applied' },
  notes: { type: DataTypes.STRING(2000), allowNull: true },
  closureReason: { type: DataTypes.STRING(500), allowNull: true, field: 'closure_reason' },
  appliedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'applied_at' },
  hiredAt: { type: DataTypes.DATE, allowNull: true, field: 'hired_at' },
  publicApplicationReference: { type: DataTypes.STRING(40), allowNull: true, field: 'public_application_reference' },
  applicationTokenHash: { type: DataTypes.STRING(64), allowNull: true, field: 'application_token_hash' },
  privacyConsentAt: { type: DataTypes.DATE, allowNull: true, field: 'privacy_consent_at' }
}, { tableName: 'hr_candidates', underscored: true, timestamps: true });

export const HRLifecycleTask = sequelize.define('HRLifecycleTask', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  lifecycleType: { type: DataTypes.STRING(20), allowNull: false, field: 'lifecycle_type' },
  taskName: { type: DataTypes.STRING(160), allowNull: false, field: 'task_name' },
  dueDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'due_date' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  notes: { type: DataTypes.STRING(1000), allowNull: true },
  assignedTo: { type: DataTypes.UUID, allowNull: true, field: 'assigned_to' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' }
}, { tableName: 'hr_lifecycle_tasks', underscored: true, timestamps: true });

export const HREmployeeDocument = sequelize.define('HREmployeeDocument', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  category: { type: DataTypes.STRING(80), allowNull: false },
  title: { type: DataTypes.STRING(160), allowNull: false },
  storageKey: { type: DataTypes.STRING(500), allowNull: false, field: 'storage_key' },
  originalFileName: { type: DataTypes.STRING(255), allowNull: true, field: 'original_file_name' },
  contentType: { type: DataTypes.STRING(100), allowNull: true, field: 'content_type' },
  fileSize: { type: DataTypes.INTEGER, allowNull: true, field: 'file_size' },
  issueDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'issue_date' },
  expiryDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'expiry_date' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'active' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_employee_documents', underscored: true, timestamps: true });

export const HRTrainingProgram = sequelize.define('HRTrainingProgram', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  title: { type: DataTypes.STRING(160), allowNull: false },
  description: { type: DataTypes.STRING(2000), allowNull: true },
  provider: { type: DataTypes.STRING(160), allowNull: true },
  startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
  endDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'end_date' },
  mandatory: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  budgetAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0, field: 'budget_amount' },
  actualCost: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0, field: 'actual_cost' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_training_programs', underscored: true, timestamps: true });

export const HRTrainingEnrollment = sequelize.define('HRTrainingEnrollment', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  programId: { type: DataTypes.UUID, allowNull: false, field: 'program_id' },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'planned' },
  score: { type: DataTypes.DECIMAL(5, 2), allowNull: true },
  completionDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'completion_date' },
  notes: { type: DataTypes.STRING(1000), allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  // Columns added by later migrations.
  attendedHours: { type: DataTypes.DECIMAL(7, 2), allowNull: true, defaultValue: '0', field: 'attended_hours' },
  preScore: { type: DataTypes.DECIMAL(5, 2), allowNull: true, field: 'pre_score' },
  postScore: { type: DataTypes.DECIMAL(5, 2), allowNull: true, field: 'post_score' }
}, { tableName: 'hr_training_enrollments', underscored: true, timestamps: true });

User.hasMany(Sale, { foreignKey: 'userId' });
Sale.belongsTo(User, { foreignKey: 'userId' });
CashierShift.belongsTo(User, { foreignKey: 'userId', as: 'cashier' });
CashierShift.belongsTo(InventoryWarehouse, { foreignKey: 'warehouseId', as: 'warehouse' });
CashierShift.hasMany(Sale, { foreignKey: 'cashierShiftId', as: 'sales' });
Sale.belongsTo(CashierShift, { foreignKey: 'cashierShiftId', as: 'cashierShift' });
CashierShift.hasMany(PosShiftNote, { foreignKey: 'cashierShiftId', as: 'notes', onDelete: 'CASCADE' });
PosShiftNote.belongsTo(CashierShift, { foreignKey: 'cashierShiftId', as: 'shift' });
PosShiftNote.belongsTo(User, { foreignKey: 'userId', as: 'createdByUser' });
Sale.belongsTo(PosPromotion, { foreignKey: 'promotionId', as: 'promotion' });
CrmCampaign.belongsTo(PosPromotion, { foreignKey: 'promotionId', as: 'promotion' });
PosPromotion.hasOne(CrmCampaign, { foreignKey: 'promotionId', as: 'crmCampaign' });
Sale.belongsTo(PosGiftCard, { foreignKey: 'giftCardId', as: 'giftCard' });
PosGiftCard.hasMany(PosGiftCardTransaction, { foreignKey: 'giftCardId', as: 'transactions' });
PosGiftCardTransaction.belongsTo(PosGiftCard, { foreignKey: 'giftCardId', as: 'giftCard' });
PosGiftCardTransaction.belongsTo(Sale, { foreignKey: 'saleId', as: 'sale' });
PosGiftCardTransaction.belongsTo(SaleReturn, { foreignKey: 'saleReturnId', as: 'saleReturn' });
SaleReturn.hasMany(PosGiftCardTransaction, { foreignKey: 'saleReturnId', as: 'giftCardTransactions' });
PosGiftCard.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
PosPromotion.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
Customer.hasMany(LoyaltyTransaction, { foreignKey: 'customerId', as: 'loyaltyTransactions' });
LoyaltyTransaction.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
Sale.hasMany(LoyaltyTransaction, { foreignKey: 'saleId', as: 'loyaltyTransactions' });
LoyaltyTransaction.belongsTo(Sale, { foreignKey: 'saleId', as: 'sale' });
LoyaltyReward.hasMany(LoyaltyRewardRedemption, { foreignKey: 'rewardId', as: 'redemptions' });
LoyaltyRewardRedemption.belongsTo(LoyaltyReward, { foreignKey: 'rewardId', as: 'reward' });
LoyaltyRewardRedemption.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
LoyaltyRewardRedemption.belongsTo(LoyaltyTransaction, { foreignKey: 'loyaltyTransactionId', as: 'loyaltyTransaction' });
LoyaltyRewardRedemption.belongsTo(User, { foreignKey: 'fulfilledBy', as: 'fulfiller' });
PaymentSettlementImport.hasMany(PaymentSettlementRow, { foreignKey: 'importId', as: 'rows' });
PaymentSettlementRow.belongsTo(PaymentSettlementImport, { foreignKey: 'importId', as: 'import' });
PaymentSettlementRow.belongsTo(Sale, { foreignKey: 'saleId', as: 'sale' });
PaymentDispute.belongsTo(Sale, { foreignKey: 'saleId', as: 'sale' });
PaymentDispute.hasMany(PaymentDisputeEvent, { foreignKey: 'disputeId', as: 'history', onDelete: 'CASCADE' });
PaymentDisputeEvent.belongsTo(PaymentDispute, { foreignKey: 'disputeId', as: 'dispute' });
PosOfflineSubmission.belongsTo(Sale, { foreignKey: 'saleId', as: 'sale' });
UserRole.hasMany(User, { foreignKey: 'roleId', as: 'users' });
User.belongsTo(UserRole, { foreignKey: 'roleId', as: 'roleRecord' });
StoreBranch.belongsToMany(User, {
  through: UserBranchAccess,
  foreignKey: 'branchId',
  otherKey: 'userId',
  as: 'users'
});
User.belongsToMany(StoreBranch, {
  through: UserBranchAccess,
  foreignKey: 'userId',
  otherKey: 'branchId',
  as: 'branches'
});
UserBranchPermission.belongsTo(StoreBranch, { foreignKey: 'branchId', as: 'branch' });
StoreBranch.hasMany(UserBranchPermission, { foreignKey: 'branchId', as: 'userPermissions' });
StoreBranch.hasMany(InventoryWarehouse, { foreignKey: 'branchId', as: 'warehouses' });
InventoryWarehouse.belongsTo(StoreBranch, { foreignKey: 'branchId', as: 'branch' });
StoreBranch.hasMany(BranchOperatingExpense, { foreignKey: 'branchId', as: 'operatingExpenses' });
BranchOperatingExpense.belongsTo(StoreBranch, { foreignKey: 'branchId', as: 'branch' });
Sale.hasMany(SaleItem, { foreignKey: 'saleId', as: 'items', onDelete: 'CASCADE' });
SaleItem.belongsTo(Sale, { foreignKey: 'saleId' });
ProductWarrantyClaim.belongsTo(Sale, { foreignKey: 'saleId', as: 'sale' });
ProductWarrantyClaim.belongsTo(SaleItem, { foreignKey: 'saleItemId', as: 'saleItem' });
ProductWarrantyClaim.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
ProductWarrantyClaim.hasMany(ProductWarrantyClaimEvent, { foreignKey: 'claimId', as: 'history' });
ProductWarrantyClaimEvent.belongsTo(ProductWarrantyClaim, { foreignKey: 'claimId', as: 'claim' });
Sale.hasMany(SaleReturn, { foreignKey: 'saleId', as: 'returns' });
SaleReturn.belongsTo(Sale, { foreignKey: 'saleId', as: 'sale' });
Sale.hasMany(SaleVoidRequest, { foreignKey: 'saleId', as: 'voidRequests' });
SaleVoidRequest.belongsTo(Sale, { foreignKey: 'saleId', as: 'sale' });
SaleVoidRequest.belongsTo(User, { foreignKey: 'requestedBy', as: 'requester' });
SaleVoidRequest.belongsTo(User, { foreignKey: 'decisionBy', as: 'decider' });
SaleVoidRequest.belongsTo(User, { foreignKey: 'firstApprovedBy', as: 'firstApprover' });
SaleVoidRequest.hasMany(SaleVoidApprovalStep, { foreignKey: 'requestId', as: 'approvalSteps' });
SaleVoidApprovalStep.belongsTo(User, { foreignKey: 'actorId', as: 'actor' });
PosTransactionReview.belongsTo(User, { foreignKey: 'reviewedBy', as: 'reviewer' });
PosTransactionReview.hasMany(PosTransactionReviewEvent, { foreignKey: 'reviewId', as: 'history', onDelete: 'CASCADE' });
PosTransactionReviewEvent.belongsTo(PosTransactionReview, { foreignKey: 'reviewId', as: 'review' });
Sale.hasOne(FulfillmentOrder, { foreignKey: 'saleId', as: 'fulfillment' });
FulfillmentOrder.belongsTo(Sale, { foreignKey: 'saleId', as: 'sale' });
FulfillmentOrder.hasMany(FulfillmentShipment, { foreignKey: 'fulfillmentOrderId', as: 'shipments', onDelete: 'CASCADE' });
FulfillmentShipment.belongsTo(FulfillmentOrder, { foreignKey: 'fulfillmentOrderId', as: 'fulfillmentOrder' });
FulfillmentShipment.hasMany(FulfillmentShipmentLine, { foreignKey: 'shipmentId', as: 'items', onDelete: 'CASCADE' });
FulfillmentShipmentLine.belongsTo(FulfillmentShipment, { foreignKey: 'shipmentId', as: 'shipment' });
FulfillmentShipmentLine.belongsTo(SaleItem, { foreignKey: 'saleItemId', as: 'saleItem' });
SaleReturn.hasMany(SaleReturnLine, { foreignKey: 'returnId', as: 'lines', onDelete: 'CASCADE' });
SaleReturnLine.belongsTo(SaleReturn, { foreignKey: 'returnId', as: 'saleReturn' });
SaleReturnLine.belongsTo(SaleItem, { foreignKey: 'saleItemId', as: 'saleItem' });
SaleReturnLine.belongsTo(InventoryMovement, { foreignKey: 'sourceMovementId', as: 'sourceMovement' });
SaleReturnLine.belongsTo(InventorySerial, { foreignKey: 'serialId', as: 'serial' });
AccountingJournal.hasMany(AccountingJournalLine, { foreignKey: 'journalId', as: 'lines', onDelete: 'CASCADE' });
AccountingJournal.belongsTo(StoreBranch, { foreignKey: 'branchId', as: 'branch' });
StoreBranch.hasMany(AccountingJournal, { foreignKey: 'branchId', as: 'journals' });
AccountingJournalLine.belongsTo(AccountingAccount, { foreignKey: 'accountId', as: 'account' });
AccountingJournalLine.belongsTo(AccountingJournal, { foreignKey: 'journalId', as: 'journal' });
AccountingOpenItem.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
AccountingOpenItem.belongsTo(Vendor, { foreignKey: 'vendorId', as: 'vendor' });
AccountingOpenItem.hasMany(AccountingOpenItemPayment, { foreignKey: 'openItemId', as: 'payments' });
AccountingTaxWithholding.belongsTo(Vendor, { foreignKey: 'vendorId', as: 'vendor' });
AccountingTaxWithholding.belongsTo(AccountingOpenItem, { foreignKey: 'openItemId', as: 'openItem' });
AdminOperationalRecord.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });
AdminOperationalRecord.belongsTo(User, { foreignKey: 'reviewedBy', as: 'reviewer' });
ManualTaxSubmission.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });
SustainabilityEmissionActivity.belongsTo(StoreBranch, { foreignKey: 'branchId', as: 'branch' });
IntegrationWebhookDelivery.belongsTo(IntegrationWebhookEndpoint, { foreignKey: 'endpointId', as: 'endpoint' });
RoleNavigationMenu.belongsTo(NavigationMenu, { foreignKey: 'menuKey', targetKey: 'menuKey', as: 'menu' });
RoleNavigationMenu.belongsTo(UserRole, { foreignKey: 'roleId', as: 'role' });
PosCashierDraft.belongsTo(User, { foreignKey: 'userId', as: 'author' });
PosCashierDraft.belongsTo(InventoryWarehouse, { foreignKey: 'warehouseId', as: 'warehouse' });
CompetitorPriceObservation.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
CompetitorPriceObservation.belongsTo(StoreBranch, { foreignKey: 'branchId', as: 'branch' });
SupplierDeliveryAppointment.belongsTo(PurchaseOrder, { foreignKey: 'purchaseOrderId', as: 'purchaseOrder' });
SupplierDeliveryAppointment.belongsTo(InventoryWarehouse, { foreignKey: 'warehouseId', as: 'warehouse' });
EquipmentCalibration.belongsTo(Equipment, { foreignKey: 'equipmentId', as: 'equipment' });
ProductPriceChangeRequest.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
ProductPriceChangeRequest.belongsTo(User, { foreignKey: 'requestedBy', as: 'requester' });
ProductReplacement.belongsTo(Product, { foreignKey: 'replacementProductId', as: 'replacement' });
InternalAnnouncement.hasMany(InternalAnnouncementRead, { foreignKey: 'announcementId', as: 'reads', onDelete: 'CASCADE' });
CustomerServiceCase.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
CustomerServiceCase.belongsTo(User, { foreignKey: 'assignedTo', as: 'assignee' });
CustomerServiceCase.hasMany(CustomerServiceCaseEvent, { foreignKey: 'caseId', as: 'events', onDelete: 'CASCADE' });
AccessReviewCampaign.hasMany(AccessReviewItem, { foreignKey: 'campaignId', as: 'items', onDelete: 'CASCADE' });
AccessReviewItem.belongsTo(AccessReviewCampaign, { foreignKey: 'campaignId', as: 'campaign' });
AccessReviewItem.belongsTo(User, { foreignKey: 'userId', as: 'user' });
ProductCompatibility.belongsTo(Product, { foreignKey: 'compatibleProductId', as: 'compatibleProduct' });
ProductCompatibility.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
AccountingOpenItem.hasMany(AccountingReceivableFollowUp, { foreignKey: 'openItemId', as: 'followUps' });
AccountingReceivableFollowUp.belongsTo(AccountingOpenItem, { foreignKey: 'openItemId', as: 'openItem' });
AccountingOpenItemPayment.belongsTo(AccountingJournal, { foreignKey: 'journalId', as: 'journal' });
AccountingOpenItemPayment.belongsTo(AccountingOpenItem, { foreignKey: 'openItemId', as: 'openItem' });
Equipment.hasOne(AccountingAssetSchedule, { foreignKey: 'equipmentId', as: 'accountingSchedule' });
AccountingAssetSchedule.belongsTo(Equipment, { foreignKey: 'equipmentId', as: 'equipment' });
AccountingAssetSchedule.hasMany(AccountingAssetDepreciation, { foreignKey: 'scheduleId', as: 'depreciations' });
InventoryWarehouse.hasMany(StoreCloseChecklist, { foreignKey: 'warehouseId', as: 'closeChecklists' });
StoreCloseChecklist.belongsTo(InventoryWarehouse, { foreignKey: 'warehouseId', as: 'warehouse' });
InventoryWarehouse.hasMany(StoreBranchTask, { foreignKey: 'warehouseId', as: 'branchTasks' });
StoreBranchTask.belongsTo(InventoryWarehouse, { foreignKey: 'warehouseId', as: 'warehouse' });
StoreBranchTask.belongsTo(User, { foreignKey: 'assignedTo', as: 'assignee' });
StoreAssetHandover.belongsTo(User, { foreignKey: 'handedTo', as: 'recipient' });
StoreAssetHandover.belongsTo(User, { foreignKey: 'handedBy', as: 'issuer' });
StoreAssetHandover.belongsTo(User, { foreignKey: 'returnedBy', as: 'returner' });
InventoryWarehouse.hasMany(StoreIncident, { foreignKey: 'warehouseId', as: 'incidents' });
StoreIncident.belongsTo(InventoryWarehouse, { foreignKey: 'warehouseId', as: 'warehouse' });
StoreIncident.belongsTo(User, { foreignKey: 'assignedTo', as: 'assignee' });
Equipment.hasMany(EquipmentMaintenanceLog, { foreignKey: 'equipmentId', as: 'maintenanceLogs' });
EquipmentMaintenanceLog.belongsTo(Equipment, { foreignKey: 'equipmentId', as: 'equipment' });
InventoryWarehouse.hasMany(EquipmentMaintenanceLog, { foreignKey: 'warehouseId', as: 'maintenanceLogs' });
EquipmentMaintenanceLog.belongsTo(InventoryWarehouse, { foreignKey: 'warehouseId', as: 'warehouse' });
InventoryWarehouse.hasMany(StoreWasteEntry, { foreignKey: 'warehouseId', as: 'wasteEntries' });
StoreWasteEntry.belongsTo(InventoryWarehouse, { foreignKey: 'warehouseId', as: 'warehouse' });
InventoryWarehouse.hasMany(InventoryLocation, { foreignKey: 'warehouseId', as: 'locations' });
InventoryLocation.belongsTo(InventoryWarehouse, { foreignKey: 'warehouseId', as: 'warehouse' });
InventoryLocation.belongsTo(InventoryLocation, { foreignKey: 'parentLocationId', as: 'parentLocation' });
InventoryLocation.hasMany(InventoryLocation, { foreignKey: 'parentLocationId', as: 'childLocations' });
InventoryWarehouse.hasMany(Sale, { foreignKey: 'warehouseId', as: 'sales' });
Sale.belongsTo(InventoryWarehouse, { foreignKey: 'warehouseId', as: 'warehouse' });
InventoryEvent.hasMany(InventoryMovement, { foreignKey: 'eventId', as: 'movements' });
InventoryMovement.belongsTo(InventoryEvent, { foreignKey: 'eventId', as: 'event' });
InventoryLocation.hasMany(InventoryBalance, { foreignKey: 'locationId', as: 'balances' });
InventoryLocation.hasMany(InventoryLot, { foreignKey: 'locationId', as: 'lots' });
InventoryLocation.hasMany(InventorySerial, { foreignKey: 'locationId', as: 'serials' });
InventoryStocktake.hasMany(InventoryStocktakeLine, { foreignKey: 'stocktakeId', as: 'lines', onDelete: 'CASCADE' });
InventoryCycleCountSchedule.belongsTo(InventoryLocation, { foreignKey: 'locationId', as: 'location' });
InventoryCycleCountSchedule.hasMany(InventoryCycleCountTask, { foreignKey: 'scheduleId', as: 'tasks' });
InventoryCycleCountTask.belongsTo(InventoryCycleCountSchedule, { foreignKey: 'scheduleId', as: 'schedule' });
InventoryCycleCountTask.belongsTo(InventoryLocation, { foreignKey: 'locationId', as: 'location' });
InventoryCycleCountTask.hasOne(InventoryStocktake, { foreignKey: 'cycleCountTaskId', as: 'stocktake' });
InventoryStocktake.belongsTo(InventoryCycleCountTask, { foreignKey: 'cycleCountTaskId', as: 'cycleCountTask' });
InventoryRecallEvent.belongsTo(InventoryLot, { foreignKey: 'lotId', as: 'lot' });
InventoryRecallEvent.belongsTo(InventorySerial, { foreignKey: 'serialId', as: 'serial' });
InventoryLot.hasMany(InventoryRecallEvent, { foreignKey: 'lotId', as: 'recallEvents' });
InventorySerial.hasMany(InventoryRecallEvent, { foreignKey: 'serialId', as: 'recallEvents' });
User.hasMany(InventoryApproval, { foreignKey: 'requestedBy', as: 'inventoryApprovalRequests' });
User.hasMany(InventoryApproval, { foreignKey: 'decisionBy', as: 'inventoryApprovalDecisions' });
InventoryApproval.belongsTo(User, { foreignKey: 'requestedBy', as: 'requester' });
InventoryApproval.belongsTo(User, { foreignKey: 'decisionBy', as: 'decider' });
InventoryApproval.belongsTo(User, { foreignKey: 'firstApprovedBy', as: 'firstApprover' });
InventoryApproval.hasMany(InventoryApprovalStep, { foreignKey: 'approvalId', as: 'approvalSteps' });
InventoryApprovalStep.belongsTo(User, { foreignKey: 'actorId', as: 'actor' });
InventoryBalance.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
InventoryBalance.belongsTo(RawMaterial, { foreignKey: 'rawMaterialId', as: 'rawMaterial' });
InventoryBalance.belongsTo(InventoryLocation, { foreignKey: 'locationId', as: 'location' });
InventoryReservation.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
InventoryReservation.belongsTo(RawMaterial, { foreignKey: 'rawMaterialId', as: 'rawMaterial' });
InventoryReservation.belongsTo(InventoryLocation, { foreignKey: 'locationId', as: 'location' });
InventoryReservation.belongsTo(Sale, { foreignKey: 'saleId', as: 'sale' });
Sale.hasMany(InventoryReservation, { foreignKey: 'saleId', as: 'inventoryReservations' });
InventoryQualityInspection.belongsTo(PurchaseOrderReceipt, { foreignKey: 'purchaseOrderReceiptId', as: 'receipt' });
PurchaseOrderReceipt.hasOne(InventoryQualityInspection, { foreignKey: 'purchaseOrderReceiptId', as: 'qualityInspection' });
InventoryQualityInspection.hasMany(InventoryQualityInspectionLine, { foreignKey: 'inspectionId', as: 'items', onDelete: 'CASCADE' });
InventoryQualityInspectionLine.belongsTo(InventoryQualityInspection, { foreignKey: 'inspectionId', as: 'inspection' });
InventoryQualityInspectionLine.belongsTo(PurchaseOrderReceiptLine, { foreignKey: 'receiptLineId', as: 'receiptLine' });
InventoryQualityInspectionLine.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
InventoryQualityInspectionLine.belongsTo(RawMaterial, { foreignKey: 'rawMaterialId', as: 'rawMaterial' });
InventoryTransferOrder.hasMany(InventoryTransferOrderLine, { foreignKey: 'transferOrderId', as: 'items', onDelete: 'CASCADE' });
InventoryTransferOrderLine.belongsTo(InventoryTransferOrder, { foreignKey: 'transferOrderId', as: 'transferOrder' });
InventoryTransferOrderLine.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
InventoryTransferOrderLine.belongsTo(RawMaterial, { foreignKey: 'rawMaterialId', as: 'rawMaterial' });
InventoryTransferOrder.belongsTo(InventoryLocation, { foreignKey: 'sourceLocationId', as: 'sourceLocation' });
InventoryTransferOrder.belongsTo(InventoryLocation, { foreignKey: 'destinationLocationId', as: 'destinationLocation' });
InventoryTransferOrder.belongsTo(InventoryLocation, { foreignKey: 'transitLocationId', as: 'transitLocation' });
InventoryPutawayTask.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
InventoryPutawayTask.belongsTo(RawMaterial, { foreignKey: 'rawMaterialId', as: 'rawMaterial' });
InventoryPutawayTask.belongsTo(InventoryLocation, { foreignKey: 'fromLocationId', as: 'sourceLocation' });
InventoryPutawayTask.belongsTo(InventoryLocation, { foreignKey: 'binLocationId', as: 'binLocation' });
InventoryLot.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
InventoryLot.belongsTo(RawMaterial, { foreignKey: 'rawMaterialId', as: 'rawMaterial' });
InventoryLot.belongsTo(InventoryLocation, { foreignKey: 'locationId', as: 'location' });
InventorySerial.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
InventorySerial.belongsTo(RawMaterial, { foreignKey: 'rawMaterialId', as: 'rawMaterial' });
InventoryMovement.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
InventoryMovement.belongsTo(RawMaterial, { foreignKey: 'rawMaterialId', as: 'rawMaterial' });
InventoryMovement.belongsTo(InventoryLocation, { foreignKey: 'locationId', as: 'location' });
InventoryMovement.belongsTo(InventoryLot, { foreignKey: 'lotId', as: 'lot' });
InventoryMovement.belongsTo(InventorySerial, { foreignKey: 'serialId', as: 'serial' });
InventoryMovement.hasMany(SaleReturnLine, { foreignKey: 'sourceMovementId', as: 'saleReturnLines' });
InventoryStocktake.belongsTo(InventoryLocation, { foreignKey: 'locationId', as: 'location' });
Product.hasMany(SaleItem, { foreignKey: 'productId', onDelete: 'SET NULL' });
Product.hasMany(ProductBarcodeAlias, { foreignKey: 'productId', as: 'barcodeAliases', onDelete: 'CASCADE' });
ProductBarcodeAlias.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
Product.hasMany(ProductUnitConversion, { foreignKey: 'productId', as: 'unitConversions', onDelete: 'CASCADE' });
Product.hasMany(VendorProductPrice, { foreignKey: 'productId', as: 'vendorPrices', onDelete: 'CASCADE' });
VendorProductPrice.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
Vendor.hasMany(VendorProductPrice, { foreignKey: 'vendorId', as: 'productPrices', onDelete: 'CASCADE' });
VendorProductPrice.belongsTo(Vendor, { foreignKey: 'vendorId', as: 'vendor' });
ProductUnitConversion.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
Product.belongsTo(Product, { foreignKey: 'parentProductId', as: 'parentProduct' });
Product.hasMany(Product, { foreignKey: 'parentProductId', as: 'variants' });
Product.hasMany(ProductVariant, { foreignKey: 'productId', as: 'productVariants', onDelete: 'CASCADE' });
ProductVariant.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
ProductVariant.belongsTo(Product, { foreignKey: 'variantProductId', as: 'variantProduct' });
Product.hasOne(ProductVariant, { foreignKey: 'variantProductId', as: 'variantRecord', onDelete: 'CASCADE' });
SaleItem.belongsTo(PosPromotion, { foreignKey: 'promotionId', as: 'promotion' });
Customer.hasMany(Sale, { foreignKey: 'customerId' });
Sale.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
User.hasMany(Customer, { foreignKey: 'salesmanId', as: 'assignedCustomers' });
Customer.belongsTo(User, { foreignKey: 'salesmanId', as: 'salesman' });
Customer.belongsTo(User, { foreignKey: 'userId', as: 'account' });
User.hasOne(Customer, { foreignKey: 'userId', as: 'customerProfile' });
ProductCategory.hasMany(Product, { foreignKey: 'categoryId', as: 'products' });
Product.belongsTo(ProductCategory, { foreignKey: 'categoryId', as: 'productCategory' });
Vendor.hasMany(Product, { foreignKey: 'vendorId' });
Product.belongsTo(Vendor, { foreignKey: 'vendorId' });
Vendor.hasMany(RawMaterial, { foreignKey: 'preferredVendorId', as: 'preferredMaterials' });
RawMaterial.belongsTo(Vendor, { foreignKey: 'preferredVendorId', as: 'preferredVendor' });
Vendor.hasMany(SupplierContract, { foreignKey: 'vendorId', as: 'contracts' });
SupplierContract.belongsTo(Vendor, { foreignKey: 'vendorId', as: 'vendor' });
SupplierContract.hasMany(SupplierContractLine, { foreignKey: 'contractId', as: 'items', onDelete: 'CASCADE' });
SupplierContractLine.belongsTo(SupplierContract, { foreignKey: 'contractId', as: 'contract' });
SupplierContractLine.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
SupplierContractLine.belongsTo(RawMaterial, { foreignKey: 'rawMaterialId', as: 'rawMaterial' });
SupplierContract.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });
SupplierCostChangeRequest.belongsTo(RawMaterial, { foreignKey: 'rawMaterialId', as: 'rawMaterial' });
SupplierCostChangeRequest.belongsTo(Vendor, { foreignKey: 'vendorId', as: 'vendor' });
SupplierCostChangeRequest.belongsTo(User, { foreignKey: 'requestedBy', as: 'requester' });
SupplierCostChangeRequest.belongsTo(User, { foreignKey: 'reviewedBy', as: 'reviewer' });
Purchase.hasMany(PurchaseItem, { foreignKey: 'purchaseId', as: 'items', onDelete: 'CASCADE' });
PurchaseItem.belongsTo(Purchase, { foreignKey: 'purchaseId' });
Vendor.hasMany(Purchase, { foreignKey: 'vendorId' });
Purchase.belongsTo(Vendor, { foreignKey: 'vendorId' });
PurchaseOrder.hasMany(PurchaseOrderLine, { foreignKey: 'purchaseOrderId', as: 'items', onDelete: 'CASCADE' });
PurchaseOrderLine.belongsTo(PurchaseOrder, { foreignKey: 'purchaseOrderId', as: 'purchaseOrder' });
PurchaseOrderLine.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
PurchaseOrderLine.belongsTo(RawMaterial, { foreignKey: 'rawMaterialId', as: 'rawMaterial' });
PurchaseOrder.hasMany(PurchaseOrderReceipt, { foreignKey: 'purchaseOrderId', as: 'receipts' });
PurchaseOrderReceipt.belongsTo(PurchaseOrder, { foreignKey: 'purchaseOrderId', as: 'purchaseOrder' });
PurchaseOrder.hasOne(SupplierPortalResponse, { foreignKey: 'purchaseOrderId', as: 'supplierResponse' });
SupplierPortalResponse.belongsTo(PurchaseOrder, { foreignKey: 'purchaseOrderId', as: 'purchaseOrder' });
Vendor.hasMany(SupplierPortalResponse, { foreignKey: 'vendorId', as: 'portalResponses' });
SupplierPortalResponse.belongsTo(Vendor, { foreignKey: 'vendorId', as: 'vendor' });
BranchBudget.belongsTo(StoreBranch, { foreignKey: 'branchId', as: 'branch' });
StoreBranch.hasMany(BranchBudget, { foreignKey: 'branchId', as: 'budgets' });
AccountingPeriod.hasMany(AccountingPeriodEvent, { foreignKey: 'accountingPeriodId', as: 'events' });
AccountingPeriodEvent.belongsTo(AccountingPeriod, { foreignKey: 'accountingPeriodId', as: 'period' });
AccountingCloseChecklist.hasMany(AccountingCloseChecklistTask, { foreignKey: 'checklistId', as: 'tasks' });
AccountingCloseChecklistTask.belongsTo(AccountingCloseChecklist, { foreignKey: 'checklistId', as: 'checklist' });
AccountingCloseChecklistTask.belongsTo(User, { foreignKey: 'ownerId', as: 'owner' });
AccountingCloseChecklistTask.belongsTo(User, { foreignKey: 'completedBy', as: 'completedByUser' });
AccountingCloseChecklistTask.belongsTo(User, { foreignKey: 'reviewedBy', as: 'reviewedByUser' });
User.hasOne(Vendor, { foreignKey: 'portalUserId', as: 'supplierVendor' });
Vendor.belongsTo(User, { foreignKey: 'portalUserId', as: 'portalUser' });
PurchaseOrderReceipt.hasMany(PurchaseOrderReceiptLine, { foreignKey: 'receiptId', as: 'items', onDelete: 'CASCADE' });
PurchaseOrderReceiptLine.belongsTo(PurchaseOrderReceipt, { foreignKey: 'receiptId', as: 'receipt' });
PurchaseOrderLine.hasMany(PurchaseOrderReceiptLine, { foreignKey: 'purchaseOrderLineId', as: 'receipts' });
PurchaseOrderReceiptLine.belongsTo(PurchaseOrderLine, { foreignKey: 'purchaseOrderLineId', as: 'purchaseOrderLine' });
PurchaseOrderReceipt.belongsTo(InventoryLocation, { foreignKey: 'locationId', as: 'location' });
PurchaseOrder.belongsTo(Vendor, { foreignKey: 'vendorId', as: 'vendor' });
PurchaseOrder.belongsTo(InventoryWarehouse, { foreignKey: 'warehouseId', as: 'warehouse' });
PurchaseOrder.belongsTo(SupplierContract, { foreignKey: 'supplierContractId', as: 'supplierContract' });
Vendor.hasMany(PurchaseOrder, { foreignKey: 'vendorId', as: 'purchaseOrders' });
SupplierReturn.hasMany(SupplierReturnLine, { foreignKey: 'supplierReturnId', as: 'items', onDelete: 'CASCADE' });
SupplierReturnLine.belongsTo(SupplierReturn, { foreignKey: 'supplierReturnId', as: 'supplierReturn' });
SupplierReturn.belongsTo(Vendor, { foreignKey: 'vendorId', as: 'vendor' });
SupplierReturn.belongsTo(StoreBranch, { foreignKey: 'branchId', as: 'branch' });
StoreBranch.hasMany(SupplierReturn, { foreignKey: 'branchId', as: 'supplierReturns' });
SupplierReturnLine.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
SupplierReturnLine.belongsTo(RawMaterial, { foreignKey: 'rawMaterialId', as: 'rawMaterial' });
User.hasMany(PushDevice, { foreignKey: 'userId', as: 'pushDevices', onDelete: 'CASCADE' });
PushDevice.belongsTo(User, { foreignKey: 'userId' });
HREmployee.belongsTo(User, { foreignKey: 'userId', as: 'account' });
User.hasOne(HREmployee, { foreignKey: 'userId', as: 'hrEmployee' });
HREmployee.hasMany(HRShiftAssignment, { foreignKey: 'employeeId', as: 'shiftAssignments' });
HRShiftAssignment.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
ProductionRun.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
ProductionRun.belongsTo(ProductionRecipe, { foreignKey: 'recipeId', as: 'recipe' });
ProductionRecipe.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
ProductionRecipe.hasMany(ProductionRecipeMaterial, { foreignKey: 'recipeId', as: 'materials', onDelete: 'CASCADE' });
ProductionRecipeMaterial.belongsTo(ProductionRecipe, { foreignKey: 'recipeId', as: 'recipe' });
ProductionRecipeMaterial.belongsTo(RawMaterial, { foreignKey: 'rawMaterialId', as: 'rawMaterial' });
ProductionRecipe.hasMany(ProductionRecipeVersion, { foreignKey: 'recipeId', as: 'versions', onDelete: 'CASCADE' });
ProductionRecipeVersion.belongsTo(ProductionRecipe, { foreignKey: 'recipeId', as: 'recipe' });
ProductionWorkOrder.belongsTo(ProductionRecipe, { foreignKey: 'recipeId', as: 'recipe' });
ProductionWorkOrder.belongsTo(InventoryLocation, { foreignKey: 'locationId', as: 'location' });
ProductionWorkOrder.belongsTo(User, { foreignKey: 'operatorId', as: 'operator' });
ProductionWorkOrder.belongsTo(ProductionRun, { foreignKey: 'productionRunId', as: 'productionRun' });
ProductionWorkOrder.hasMany(ProductionStageInspection, { foreignKey: 'workOrderId', as: 'stageInspections', onDelete: 'CASCADE' });
ProductionStageInspection.belongsTo(ProductionWorkOrder, { foreignKey: 'workOrderId', as: 'workOrder' });
ProductionStageInspection.belongsTo(User, { foreignKey: 'inspectedBy', as: 'inspector' });
ProductionRun.belongsTo(User, { foreignKey: 'operatorId', as: 'operator' });
ProductionRun.belongsTo(InventoryLocation, { foreignKey: 'locationId', as: 'location' });
ProductionRun.belongsTo(InventoryEvent, { foreignKey: 'outputEventId', as: 'outputEvent' });
ProductionRun.belongsTo(InventoryLot, { foreignKey: 'outputLotId', as: 'outputLot' });
ProductionRun.belongsTo(User, { foreignKey: 'qcBy', as: 'qcInspector' });
ProductionRun.hasMany(ProductionMaterialLine, { foreignKey: 'productionRunId', as: 'materials', onDelete: 'CASCADE' });
ProductionMaterialLine.belongsTo(ProductionRun, { foreignKey: 'productionRunId', as: 'productionRun' });
ProductionMaterialLine.belongsTo(RawMaterial, { foreignKey: 'rawMaterialId', as: 'rawMaterial' });
ProductionRun.hasMany(ProductionEquipmentLine, { foreignKey: 'productionRunId', as: 'equipment', onDelete: 'CASCADE' });
ProductionEquipmentLine.belongsTo(ProductionRun, { foreignKey: 'productionRunId', as: 'productionRun' });
ProductionEquipmentLine.belongsTo(Equipment, { foreignKey: 'equipmentId', as: 'equipmentRecord' });
HRShiftAssignment.belongsTo(HRShiftTemplate, { foreignKey: 'shiftId', as: 'shift' });
HRShiftTemplate.hasMany(HRShiftAssignment, { foreignKey: 'shiftId', as: 'assignments' });
HREmployee.hasMany(HRAttendanceRecord, { foreignKey: 'employeeId', as: 'attendanceRecords' });
HRAttendanceRecord.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HRAttendanceRecord.belongsTo(HRShiftAssignment, { foreignKey: 'shiftAssignmentId', as: 'shiftAssignment' });
HREmployee.hasMany(HRLeaveRequest, { foreignKey: 'employeeId', as: 'leaveRequests' });
HRLeaveRequest.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HRLeaveRequest.belongsTo(HRLeavePolicy, { foreignKey: 'policyId', as: 'policy' });
HRLeavePolicy.hasMany(HRLeaveRequest, { foreignKey: 'policyId', as: 'requests' });
HREmployee.hasMany(HROvertimeRequest, { foreignKey: 'employeeId', as: 'overtimeRequests' });
HROvertimeRequest.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HRPayrollRun.hasMany(HRPayrollLine, { foreignKey: 'payrollRunId', as: 'lines', onDelete: 'CASCADE' });
HRPayrollLine.belongsTo(HRPayrollRun, { foreignKey: 'payrollRunId', as: 'run' });
HRPayrollLine.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HREmployee.hasMany(HRPayrollLine, { foreignKey: 'employeeId', as: 'payrollLines' });
HREmployee.hasMany(HRKpiReview, { foreignKey: 'employeeId', as: 'kpiReviews' });
HRKpiReview.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HRJobOpening.hasMany(HRCandidate, { foreignKey: 'openingId', as: 'candidates' });
HRCandidate.belongsTo(HRJobOpening, { foreignKey: 'openingId', as: 'opening' });
HREmployee.hasMany(HRLifecycleTask, { foreignKey: 'employeeId', as: 'lifecycleTasks' });
HRLifecycleTask.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HREmployee.hasMany(HREmployeeDocument, { foreignKey: 'employeeId', as: 'documents' });
HREmployeeDocument.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HRTrainingProgram.hasMany(HRTrainingEnrollment, { foreignKey: 'programId', as: 'enrollments' });
HRTrainingEnrollment.belongsTo(HRTrainingProgram, { foreignKey: 'programId', as: 'program' });
HREmployee.hasMany(HRTrainingEnrollment, { foreignKey: 'employeeId', as: 'trainingEnrollments' });
HRTrainingEnrollment.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });

// Models for tables that were only reachable through raw SQL. Generated from the migrated schema with
// scripts/dev/generate-models-from-db.cjs; regenerate rather than hand-edit when a migration changes a table.
export const AccountingBankReconciliationLine = sequelize.define('AccountingBankReconciliationLine', {
  id: { type: DataTypes.UUID, primaryKey: true },
  reconciliationId: { type: DataTypes.UUID, allowNull: false, field: 'reconciliation_id' },
  transactionDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'transaction_date' },
  description: { type: DataTypes.STRING(300), allowNull: false },
  reference: { type: DataTypes.STRING(120), allowNull: true },
  direction: { type: DataTypes.STRING(3), allowNull: false },
  amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  journalLineId: { type: DataTypes.UUID, allowNull: true, field: 'journal_line_id' },
  matchStatus: { type: DataTypes.STRING(12), allowNull: false, field: 'match_status' },
  matchedBy: { type: DataTypes.UUID, allowNull: true, field: 'matched_by' },
  matchedAt: { type: DataTypes.DATE, allowNull: true, field: 'matched_at' }
}, { tableName: 'accounting_bank_reconciliation_lines', underscored: true, timestamps: true, updatedAt: false });

export const AccountingBankReconciliation = sequelize.define('AccountingBankReconciliation', {
  id: { type: DataTypes.UUID, primaryKey: true },
  accountId: { type: DataTypes.UUID, allowNull: false, field: 'account_id' },
  statementReference: { type: DataTypes.STRING(120), allowNull: false, field: 'statement_reference' },
  statementDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'statement_date' },
  lineCount: { type: DataTypes.INTEGER, allowNull: false, field: 'line_count' },
  matchedCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'matched_count' },
  reviewCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'review_count' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'accounting_bank_reconciliations', underscored: true, timestamps: true, updatedAt: false });

export const AccountingFxRate = sequelize.define('AccountingFxRate', {
  id: { type: DataTypes.UUID, primaryKey: true },
  currencyCode: { type: DataTypes.STRING(3), allowNull: false, field: 'currency_code' },
  effectiveDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'effective_date' },
  functionalUnitsPerUnit: { type: DataTypes.DECIMAL(18, 8), allowNull: false, field: 'functional_units_per_unit' },
  source: { type: DataTypes.STRING(120), allowNull: false },
  recordedBy: { type: DataTypes.UUID, allowNull: true, field: 'recorded_by' }
}, { tableName: 'accounting_fx_rates', underscored: true, timestamps: true, updatedAt: false });

export const AccountingFxRevaluationRun = sequelize.define('AccountingFxRevaluationRun', {
  id: { type: DataTypes.UUID, primaryKey: true },
  asOfDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'as_of_date' },
  journalId: { type: DataTypes.UUID, allowNull: false, field: 'journal_id' },
  exchangeRates: { type: DataTypes.JSONB, allowNull: false, field: 'exchange_rates' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'accounting_fx_revaluation_runs', underscored: true, timestamps: true, updatedAt: false });

export const AccountingJournalDraftLine = sequelize.define('AccountingJournalDraftLine', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  draftId: { type: DataTypes.UUID, allowNull: false, field: 'draft_id' },
  accountId: { type: DataTypes.UUID, allowNull: false, field: 'account_id' },
  description: { type: DataTypes.STRING(300), allowNull: true },
  debit: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: '0' },
  credit: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: '0' },
  position: { type: DataTypes.INTEGER, allowNull: false }
}, { tableName: 'accounting_journal_draft_lines', underscored: true, timestamps: false });

export const AccountingJournalDraft = sequelize.define('AccountingJournalDraft', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' },
  entryDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'entry_date' },
  description: { type: DataTypes.STRING(500), allowNull: false },
  currencyCode: { type: DataTypes.STRING(3), allowNull: false, defaultValue: 'IDR', field: 'currency_code' },
  exchangeRate: { type: DataTypes.DECIMAL(18, 8), allowNull: true, field: 'exchange_rate' },
  status: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'draft' },
  postedJournalId: { type: DataTypes.UUID, allowNull: true, field: 'posted_journal_id' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  postedAt: { type: DataTypes.DATE, allowNull: true, field: 'posted_at' }
}, { tableName: 'accounting_journal_drafts', underscored: true, timestamps: true, updatedAt: false });

export const BusinessRiskRegister = sequelize.define('BusinessRiskRegister', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' },
  title: { type: DataTypes.STRING(180), allowNull: false },
  category: { type: DataTypes.STRING(32), allowNull: false },
  severity: { type: DataTypes.SMALLINT, allowNull: false },
  likelihood: { type: DataTypes.SMALLINT, allowNull: false },
  ownerUserId: { type: DataTypes.UUID, allowNull: true, field: 'owner_user_id' },
  mitigation: { type: DataTypes.TEXT, allowNull: false },
  reviewDueAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'review_due_at' },
  status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'open' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'business_risk_registers', underscored: true, timestamps: true });

export const BusinessRiskRegisterEvent = sequelize.define('BusinessRiskRegisterEvent', {
  id: { type: DataTypes.UUID, primaryKey: true },
  riskId: { type: DataTypes.UUID, allowNull: false, field: 'risk_id' },
  action: { type: DataTypes.STRING(16), allowNull: false },
  reason: { type: DataTypes.STRING(500), allowNull: true },
  snapshot: { type: DataTypes.JSONB, allowNull: false },
  changedBy: { type: DataTypes.UUID, allowNull: true, field: 'changed_by' }
}, { tableName: 'business_risk_register_events', underscored: true, timestamps: true, updatedAt: false });

export const BusinessPlanningScenario = sequelize.define('BusinessPlanningScenario', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' },
  name: { type: DataTypes.STRING(120), allowNull: false },
  baselineMonths: { type: DataTypes.SMALLINT, allowNull: false, field: 'baseline_months' },
  projectionMonths: { type: DataTypes.SMALLINT, allowNull: false, field: 'projection_months' },
  periodStart: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_start' },
  assumptions: { type: DataTypes.JSONB, allowNull: false },
  baseline: { type: DataTypes.JSONB, allowNull: false },
  projections: { type: DataTypes.JSONB, allowNull: false },
  snapshot: { type: DataTypes.JSONB, allowNull: false },
  riskSummary: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'risk_summary' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  reviewDueAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'review_due_at' },
  lastReviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'last_reviewed_at' },
  lastReviewedBy: { type: DataTypes.UUID, allowNull: true, field: 'last_reviewed_by' },
  reviewNote: { type: DataTypes.STRING(500), allowNull: true, field: 'review_note' },
  plannedOpeningDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'planned_opening_date' },
  actualOpeningDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'actual_opening_date' },
  openingStage: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'planning', field: 'opening_stage' },
  actualStartupCapital: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'actual_startup_capital' }
}, { tableName: 'business_planning_scenarios', underscored: true, timestamps: true, updatedAt: false });

export const CustomFieldDefinition = sequelize.define('CustomFieldDefinition', {
  id: { type: DataTypes.UUID, primaryKey: true },
  entityType: { type: DataTypes.STRING(20), allowNull: false, field: 'entity_type' },
  fieldKey: { type: DataTypes.STRING(80), allowNull: false, field: 'field_key' },
  label: { type: DataTypes.STRING(120), allowNull: false },
  fieldType: { type: DataTypes.STRING(20), allowNull: false, field: 'field_type' },
  required: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  options: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'custom_field_definitions', underscored: true, timestamps: true });

export const CustomerAddress = sequelize.define('CustomerAddress', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  customerId: { type: DataTypes.UUID, allowNull: false, field: 'customer_id' },
  label: { type: DataTypes.STRING(80), allowNull: false },
  recipientName: { type: DataTypes.STRING(160), allowNull: false, field: 'recipient_name' },
  phone: { type: DataTypes.STRING(30), allowNull: false },
  address: { type: DataTypes.STRING(500), allowNull: false },
  city: { type: DataTypes.STRING(120), allowNull: false },
  province: { type: DataTypes.STRING(120), allowNull: true },
  postalCode: { type: DataTypes.STRING(20), allowNull: true, field: 'postal_code' },
  notes: { type: DataTypes.STRING(300), allowNull: true },
  isDefault: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_default' }
}, { tableName: 'customer_addresses', underscored: true, timestamps: true });

export const CustomerMarketingConsentEvent = sequelize.define('CustomerMarketingConsentEvent', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  customerId: { type: DataTypes.UUID, allowNull: false, field: 'customer_id' },
  channel: { type: DataTypes.STRING(12), allowNull: false },
  previousConsent: { type: DataTypes.BOOLEAN, allowNull: false, field: 'previous_consent' },
  newConsent: { type: DataTypes.BOOLEAN, allowNull: false, field: 'new_consent' },
  source: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'customer_portal' },
  changedBy: { type: DataTypes.UUID, allowNull: true, field: 'changed_by' }
}, { tableName: 'customer_marketing_consent_events', underscored: true, timestamps: true, updatedAt: false });

export const CustomerMarketingPreference = sequelize.define('CustomerMarketingPreference', {
  customerId: { type: DataTypes.UUID, primaryKey: true, field: 'customer_id' },
  channel: { type: DataTypes.STRING(12), primaryKey: true },
  consent: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  source: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'customer_portal' },
  changedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'changed_at' }
}, { tableName: 'customer_marketing_preferences', underscored: true, timestamps: false });

export const CustomerPrivacyRequest = sequelize.define('CustomerPrivacyRequest', {
  id: { type: DataTypes.UUID, primaryKey: true },
  customerId: { type: DataTypes.UUID, allowNull: false, field: 'customer_id' },
  requesterId: { type: DataTypes.UUID, allowNull: false, field: 'requester_id' },
  requestType: { type: DataTypes.STRING(12), allowNull: false, field: 'request_type' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'submitted' },
  reason: { type: DataTypes.STRING(1000), allowNull: true },
  decisionNote: { type: DataTypes.STRING(1000), allowNull: true, field: 'decision_note' },
  reviewedBy: { type: DataTypes.UUID, allowNull: true, field: 'reviewed_by' },
  reviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'reviewed_at' },
  lastExportedAt: { type: DataTypes.DATE, allowNull: true, field: 'last_exported_at' },
  completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' }
}, { tableName: 'customer_privacy_requests', underscored: true, timestamps: true });

export const CustomerPrivacyRetentionAction = sequelize.define('CustomerPrivacyRetentionAction', {
  id: { type: DataTypes.UUID, primaryKey: true },
  dataCategory: { type: DataTypes.STRING(40), allowNull: false, field: 'data_category' },
  targetId: { type: DataTypes.UUID, allowNull: false, field: 'target_id' },
  action: { type: DataTypes.STRING(40), allowNull: false },
  reason: { type: DataTypes.STRING(1000), allowNull: false },
  reviewedBy: { type: DataTypes.UUID, allowNull: true, field: 'reviewed_by' }
}, { tableName: 'customer_privacy_retention_actions', underscored: true, timestamps: true, updatedAt: false });

export const CustomerPrivacyRetentionPolicy = sequelize.define('CustomerPrivacyRetentionPolicy', {
  dataCategory: { type: DataTypes.STRING(40), primaryKey: true, field: 'data_category' },
  retentionDays: { type: DataTypes.INTEGER, allowNull: false, field: 'retention_days' },
  legalBasis: { type: DataTypes.STRING(500), allowNull: false, field: 'legal_basis' },
  enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'customer_privacy_retention_policies', underscored: true, timestamps: true });

export const CustomerSaleSurvey = sequelize.define('CustomerSaleSurvey', {
  id: { type: DataTypes.UUID, primaryKey: true },
  customerId: { type: DataTypes.UUID, allowNull: false, field: 'customer_id' },
  saleId: { type: DataTypes.UUID, allowNull: false, field: 'sale_id' },
  rating: { type: DataTypes.SMALLINT, allowNull: false },
  reason: { type: DataTypes.STRING(1000), allowNull: true }
}, { tableName: 'customer_sale_surveys', underscored: true, timestamps: true, updatedAt: false });

export const CustomerStockSubscription = sequelize.define('CustomerStockSubscription', {
  id: { type: DataTypes.UUID, primaryKey: true },
  customerId: { type: DataTypes.UUID, allowNull: false, field: 'customer_id' },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  notifiedAt: { type: DataTypes.DATE, allowNull: true, field: 'notified_at' }
}, { tableName: 'customer_stock_subscriptions', underscored: true, timestamps: true, updatedAt: false });

export const CustomerWishlistShare = sequelize.define('CustomerWishlistShare', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  customerId: { type: DataTypes.UUID, allowNull: false, field: 'customer_id' },
  tokenHash: { type: DataTypes.CHAR(64), allowNull: false, field: 'token_hash' },
  expiresAt: { type: DataTypes.DATE, allowNull: true, field: 'expires_at' },
  revokedAt: { type: DataTypes.DATE, allowNull: true, field: 'revoked_at' }
}, { tableName: 'customer_wishlist_shares', underscored: true, timestamps: true, updatedAt: false });

export const CustomerWishlist = sequelize.define('CustomerWishlist', {
  id: { type: DataTypes.UUID, primaryKey: true },
  customerId: { type: DataTypes.UUID, allowNull: false, field: 'customer_id' },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  savedPrice: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'saved_price' }
}, { tableName: 'customer_wishlists', underscored: true, timestamps: true, updatedAt: false });

export const FulfillmentPickupSlot = sequelize.define('FulfillmentPickupSlot', {
  id: { type: DataTypes.UUID, primaryKey: true },
  warehouseId: { type: DataTypes.UUID, allowNull: false, field: 'warehouse_id' },
  startsAt: { type: DataTypes.DATE, allowNull: false, field: 'starts_at' },
  endsAt: { type: DataTypes.DATE, allowNull: false, field: 'ends_at' },
  capacity: { type: DataTypes.INTEGER, allowNull: false },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'fulfillment_pickup_slots', underscored: true, timestamps: true });

export const HRCompensationChangeRequest = sequelize.define('HRCompensationChangeRequest', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  oldSalary: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'old_salary' },
  newSalary: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'new_salary' },
  oldAllowance: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: '0', field: 'old_allowance' },
  newAllowance: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: '0', field: 'new_allowance' },
  effectiveDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'effective_date' },
  reason: { type: DataTypes.STRING(1000), allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  requestedBy: { type: DataTypes.UUID, allowNull: true, field: 'requested_by' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' },
  decisionNote: { type: DataTypes.STRING(1000), allowNull: true, field: 'decision_note' },
  decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' },
  appliedAt: { type: DataTypes.DATE, allowNull: true, field: 'applied_at' }
}, { tableName: 'hr_compensation_change_requests', underscored: true, timestamps: true });

export const HRCompensationHistory = sequelize.define('HRCompensationHistory', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  oldSalary: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'old_salary' },
  newSalary: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'new_salary' },
  oldAllowance: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'old_allowance' },
  newAllowance: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'new_allowance' },
  effectiveDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'effective_date' },
  reason: { type: DataTypes.STRING(1000), allowNull: false },
  approvedBy: { type: DataTypes.UUID, allowNull: true, field: 'approved_by' },
  sourceRequestId: { type: DataTypes.UUID, allowNull: true, field: 'source_request_id' }
}, { tableName: 'hr_compensation_history', underscored: true, timestamps: true, updatedAt: false });

export const HRExpenseApprovalStep = sequelize.define('HRExpenseApprovalStep', {
  id: { type: DataTypes.UUID, primaryKey: true },
  claimId: { type: DataTypes.UUID, allowNull: false, field: 'claim_id' },
  step: { type: DataTypes.SMALLINT, allowNull: false },
  approverId: { type: DataTypes.UUID, allowNull: true, field: 'approver_id' },
  decision: { type: DataTypes.STRING(20), allowNull: false },
  note: { type: DataTypes.STRING(500), allowNull: true },
  decidedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'decided_at' }
}, { tableName: 'hr_expense_approval_steps', underscored: true, timestamps: false });

export const HRExpenseClaim = sequelize.define('HRExpenseClaim', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  category: { type: DataTypes.STRING(80), allowNull: false },
  amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  expenseDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'expense_date' },
  description: { type: DataTypes.STRING(1000), allowNull: false },
  receiptStorageKey: { type: DataTypes.STRING(500), allowNull: true, field: 'receipt_storage_key' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' },
  decisionNote: { type: DataTypes.STRING(500), allowNull: true, field: 'decision_note' },
  decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' },
  paidAt: { type: DataTypes.DATE, allowNull: true, field: 'paid_at' },
  branchCode: { type: DataTypes.STRING(80), allowNull: true, field: 'branch_code' },
  costCenterCode: { type: DataTypes.STRING(80), allowNull: true, field: 'cost_center_code' },
  projectCode: { type: DataTypes.STRING(80), allowNull: true, field: 'project_code' },
  duplicateFingerprint: { type: DataTypes.STRING(64), allowNull: true, field: 'duplicate_fingerprint' },
  paymentReference: { type: DataTypes.STRING(160), allowNull: true, field: 'payment_reference' }
}, { tableName: 'hr_expense_claims', underscored: true, timestamps: true });

export const HRFinanceSetting = sequelize.define('HRFinanceSetting', {
  id: { type: DataTypes.STRING(40), primaryKey: true, defaultValue: 'default' },
  componentAccounts: { type: DataTypes.JSONB, allowNull: false, defaultValue: {"salary": "6000", "overtime": "6000", "allowance": "6000", "net_payable": "2000", "employee_deductions": "2100", "employer_contribution": "6000", "employer_contribution_payable": "2100"}, field: 'component_accounts' },
  allocationRules: { type: DataTypes.JSONB, allowNull: false, defaultValue: {}, field: 'allocation_rules' },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'hr_finance_settings', underscored: true, timestamps: true });

export const HRPayoutAccountChangeRequest = sequelize.define('HRPayoutAccountChangeRequest', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  bankName: { type: DataTypes.STRING(120), allowNull: false, field: 'bank_name' },
  accountHolder: { type: DataTypes.STRING(160), allowNull: false, field: 'account_holder' },
  encryptedAccountNumber: { type: DataTypes.TEXT, allowNull: false, field: 'encrypted_account_number' },
  encryptionIv: { type: DataTypes.STRING(32), allowNull: false, field: 'encryption_iv' },
  encryptionTag: { type: DataTypes.STRING(32), allowNull: false, field: 'encryption_tag' },
  accountFingerprint: { type: DataTypes.STRING(64), allowNull: false, field: 'account_fingerprint' },
  reason: { type: DataTypes.STRING(500), allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  requestedBy: { type: DataTypes.UUID, allowNull: true, field: 'requested_by' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' },
  decisionNote: { type: DataTypes.STRING(500), allowNull: true, field: 'decision_note' },
  decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' }
}, { tableName: 'hr_payout_account_change_requests', underscored: true, timestamps: true });

export const HRPayoutAccountHistory = sequelize.define('HRPayoutAccountHistory', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  bankName: { type: DataTypes.STRING(120), allowNull: false, field: 'bank_name' },
  accountHolder: { type: DataTypes.STRING(160), allowNull: false, field: 'account_holder' },
  maskedNumber: { type: DataTypes.STRING(8), allowNull: false, field: 'masked_number' },
  fingerprint: { type: DataTypes.STRING(64), allowNull: true },
  changedBy: { type: DataTypes.UUID, allowNull: true, field: 'changed_by' },
  changeReason: { type: DataTypes.STRING(500), allowNull: true, field: 'change_reason' }
}, { tableName: 'hr_payout_account_history', underscored: true, timestamps: true, updatedAt: false });

export const HRPayrollBankReconciliationLine = sequelize.define('HRPayrollBankReconciliationLine', {
  id: { type: DataTypes.UUID, primaryKey: true },
  reconciliationId: { type: DataTypes.UUID, allowNull: false, field: 'reconciliation_id' },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  expectedAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'expected_amount' },
  statementAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'statement_amount' },
  reference: { type: DataTypes.STRING(160), allowNull: true },
  status: { type: DataTypes.STRING(20), allowNull: false }
}, { tableName: 'hr_payroll_bank_reconciliation_lines', underscored: true, timestamps: true, updatedAt: false });

export const HRPayrollBankReconciliation = sequelize.define('HRPayrollBankReconciliation', {
  id: { type: DataTypes.UUID, primaryKey: true },
  payrollRunId: { type: DataTypes.UUID, allowNull: false, field: 'payroll_run_id' },
  reference: { type: DataTypes.STRING(160), allowNull: true },
  statementTotal: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'statement_total' },
  matchedTotal: { type: DataTypes.DECIMAL(16, 2), allowNull: false, defaultValue: '0', field: 'matched_total' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'open' },
  note: { type: DataTypes.STRING(1000), allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_payroll_bank_reconciliations', underscored: true, timestamps: true });

export const HRPayrollCloseChecklist = sequelize.define('HRPayrollCloseChecklist', {
  id: { type: DataTypes.UUID, primaryKey: true },
  payrollMonth: { type: DataTypes.DATEONLY, allowNull: false, field: 'payroll_month' },
  tasks: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'open' },
  lockedBy: { type: DataTypes.UUID, allowNull: true, field: 'locked_by' },
  lockedAt: { type: DataTypes.DATE, allowNull: true, field: 'locked_at' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_payroll_close_checklists', underscored: true, timestamps: true });

export const HRPayrollCorrection = sequelize.define('HRPayrollCorrection', {
  id: { type: DataTypes.UUID, primaryKey: true },
  payrollRunId: { type: DataTypes.UUID, allowNull: false, field: 'payroll_run_id' },
  description: { type: DataTypes.STRING(500), allowNull: false },
  lines: { type: DataTypes.JSONB, allowNull: false },
  reason: { type: DataTypes.STRING(1000), allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  journalId: { type: DataTypes.UUID, allowNull: true, field: 'journal_id' },
  requestedBy: { type: DataTypes.UUID, allowNull: true, field: 'requested_by' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' },
  decisionNote: { type: DataTypes.STRING(1000), allowNull: true, field: 'decision_note' },
  decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' }
}, { tableName: 'hr_payroll_corrections', underscored: true, timestamps: true });

export const HRPayrollFinanceEntry = sequelize.define('HRPayrollFinanceEntry', {
  id: { type: DataTypes.UUID, primaryKey: true },
  payrollRunId: { type: DataTypes.UUID, allowNull: false, field: 'payroll_run_id' },
  journalId: { type: DataTypes.UUID, allowNull: true, field: 'journal_id' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'preview' },
  preview: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  approvedBy: { type: DataTypes.UUID, allowNull: true, field: 'approved_by' },
  approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' },
  reversalJournalId: { type: DataTypes.UUID, allowNull: true, field: 'reversal_journal_id' },
  reversalReason: { type: DataTypes.STRING(1000), allowNull: true, field: 'reversal_reason' },
  reversedBy: { type: DataTypes.UUID, allowNull: true, field: 'reversed_by' },
  reversedAt: { type: DataTypes.DATE, allowNull: true, field: 'reversed_at' }
}, { tableName: 'hr_payroll_finance_entries', underscored: true, timestamps: true });

export const HRPayrollPaymentEvent = sequelize.define('HRPayrollPaymentEvent', {
  id: { type: DataTypes.UUID, primaryKey: true },
  payrollRunId: { type: DataTypes.UUID, allowNull: false, field: 'payroll_run_id' },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  previousStatus: { type: DataTypes.STRING(20), allowNull: true, field: 'previous_status' },
  status: { type: DataTypes.STRING(20), allowNull: false },
  reference: { type: DataTypes.STRING(160), allowNull: true },
  note: { type: DataTypes.STRING(500), allowNull: true },
  changedBy: { type: DataTypes.UUID, allowNull: true, field: 'changed_by' }
}, { tableName: 'hr_payroll_payment_events', underscored: true, timestamps: true, updatedAt: false });

export const HRPayrollPaymentStatus = sequelize.define('HRPayrollPaymentStatus', {
  payrollRunId: { type: DataTypes.UUID, primaryKey: true, field: 'payroll_run_id' },
  employeeId: { type: DataTypes.UUID, primaryKey: true, field: 'employee_id' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  reference: { type: DataTypes.STRING(160), allowNull: true },
  paidAt: { type: DataTypes.DATE, allowNull: true, field: 'paid_at' },
  note: { type: DataTypes.STRING(500), allowNull: true },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'hr_payroll_payment_status', underscored: true, timestamps: true, createdAt: false });

export const HRPayrollPeriodReopenRequest = sequelize.define('HRPayrollPeriodReopenRequest', {
  id: { type: DataTypes.UUID, primaryKey: true },
  payrollMonth: { type: DataTypes.DATEONLY, allowNull: false, field: 'payroll_month' },
  reason: { type: DataTypes.STRING(1000), allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  requestedBy: { type: DataTypes.UUID, allowNull: true, field: 'requested_by' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' },
  decisionNote: { type: DataTypes.STRING(1000), allowNull: true, field: 'decision_note' },
  decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' }
}, { tableName: 'hr_payroll_period_reopen_requests', underscored: true, timestamps: true, updatedAt: false });

export const HRShiftSwapRequest = sequelize.define('HRShiftSwapRequest', {
  id: { type: DataTypes.UUID, primaryKey: true },
  requesterEmployeeId: { type: DataTypes.UUID, allowNull: false, field: 'requester_employee_id' },
  requesterAssignmentId: { type: DataTypes.UUID, allowNull: false, field: 'requester_assignment_id' },
  targetAssignmentId: { type: DataTypes.UUID, allowNull: false, field: 'target_assignment_id' },
  reason: { type: DataTypes.STRING(500), allowNull: false },
  status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'pending' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' },
  decisionNote: { type: DataTypes.STRING(500), allowNull: true, field: 'decision_note' },
  decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' }
}, { tableName: 'hr_shift_swap_requests', underscored: true, timestamps: true });

export const LegalEntity = sequelize.define('LegalEntity', {
  id: { type: DataTypes.UUID, primaryKey: true },
  code: { type: DataTypes.STRING(40), allowNull: false },
  name: { type: DataTypes.STRING(160), allowNull: false },
  taxId: { type: DataTypes.STRING(40), allowNull: true, field: 'tax_id' },
  functionalCurrency: { type: DataTypes.CHAR(3), allowNull: false, defaultValue: 'IDR', field: 'functional_currency' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'legal_entities', underscored: true, timestamps: true });

export const AccountingIntercompanyElimination = sequelize.define('AccountingIntercompanyElimination', {
  id: { type: DataTypes.UUID, primaryKey: true },
  entityId: { type: DataTypes.UUID, allowNull: false, field: 'entity_id' },
  counterpartyEntityId: { type: DataTypes.UUID, allowNull: false, field: 'counterparty_entity_id' },
  entryDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'entry_date' },
  reference: { type: DataTypes.STRING(120), allowNull: false },
  description: { type: DataTypes.STRING(500), allowNull: false },
  amount: { type: DataTypes.DECIMAL(16, 2), allowNull: false },
  debitAccountId: { type: DataTypes.UUID, allowNull: false, field: 'debit_account_id' },
  creditAccountId: { type: DataTypes.UUID, allowNull: false, field: 'credit_account_id' },
  createdBy: { type: DataTypes.UUID, allowNull: false, field: 'created_by' }
}, { tableName: 'accounting_intercompany_eliminations', underscored: true, timestamps: true, updatedAt: false });

export const MarketplaceImportedOrder = sequelize.define('MarketplaceImportedOrder', {
  id: { type: DataTypes.UUID, primaryKey: true },
  channel: { type: DataTypes.STRING(24), allowNull: false },
  storeKey: { type: DataTypes.STRING(120), allowNull: false, defaultValue: 'default', field: 'store_key' },
  externalOrderId: { type: DataTypes.STRING(180), allowNull: false, field: 'external_order_id' },
  externalStatus: { type: DataTypes.STRING(40), allowNull: false, defaultValue: 'pending', field: 'external_status' },
  orderCreatedAt: { type: DataTypes.DATE, allowNull: true, field: 'order_created_at' },
  buyerPhoneHash: { type: DataTypes.CHAR(64), allowNull: true, field: 'buyer_phone_hash' },
  currency: { type: DataTypes.CHAR(3), allowNull: false, defaultValue: 'IDR' },
  orderTotal: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: '0', field: 'order_total' },
  lines: { type: DataTypes.JSONB, allowNull: false },
  rawPayload: { type: DataTypes.JSONB, allowNull: false, defaultValue: {}, field: 'raw_payload' },
  suspectedDuplicateOf: { type: DataTypes.UUID, allowNull: true, field: 'suspected_duplicate_of' },
  duplicateReviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'duplicate_reviewed_at' },
  localSaleId: { type: DataTypes.UUID, allowNull: true, field: 'local_sale_id' },
  importSource: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'api', field: 'import_source' },
  importedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'imported_at' }
}, { tableName: 'marketplace_imported_orders', underscored: true, timestamps: true, createdAt: false });

export const MarketplaceOauthState = sequelize.define('MarketplaceOauthState', {
  stateHash: { type: DataTypes.CHAR(64), primaryKey: true, field: 'state_hash' },
  channel: { type: DataTypes.STRING(24), allowNull: false },
  storeKey: { type: DataTypes.STRING(120), allowNull: false, field: 'store_key' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  expiresAt: { type: DataTypes.DATE, allowNull: false, field: 'expires_at' }
}, { tableName: 'marketplace_oauth_states', underscored: true, timestamps: true, updatedAt: false });

export const MarketplacePayoutImport = sequelize.define('MarketplacePayoutImport', {
  id: { type: DataTypes.UUID, primaryKey: true },
  channel: { type: DataTypes.STRING(24), allowNull: false },
  storeKey: { type: DataTypes.STRING(120), allowNull: false, defaultValue: 'default', field: 'store_key' },
  sourceName: { type: DataTypes.STRING(180), allowNull: false, field: 'source_name' },
  rowCount: { type: DataTypes.INTEGER, allowNull: false, field: 'row_count' },
  matchedCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'matched_count' },
  varianceCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'variance_count' },
  unmatchedCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'unmatched_count' },
  importedBy: { type: DataTypes.UUID, allowNull: true, field: 'imported_by' },
  importedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'imported_at' }
}, { tableName: 'marketplace_payout_imports', underscored: true, timestamps: false });

export const MarketplaceProviderConnection = sequelize.define('MarketplaceProviderConnection', {
  id: { type: DataTypes.UUID, primaryKey: true },
  channel: { type: DataTypes.STRING(24), allowNull: false },
  storeKey: { type: DataTypes.STRING(120), allowNull: false, field: 'store_key' },
  provider: { type: DataTypes.STRING(24), allowNull: false },
  externalStoreId: { type: DataTypes.STRING(180), allowNull: true, field: 'external_store_id' },
  accessTokenCiphertext: { type: DataTypes.TEXT, allowNull: false, field: 'access_token_ciphertext' },
  refreshTokenCiphertext: { type: DataTypes.TEXT, allowNull: true, field: 'refresh_token_ciphertext' },
  accessTokenExpiresAt: { type: DataTypes.DATE, allowNull: true, field: 'access_token_expires_at' },
  refreshTokenExpiresAt: { type: DataTypes.DATE, allowNull: true, field: 'refresh_token_expires_at' },
  grantedScopes: { type: DataTypes.ARRAY(DataTypes.TEXT), allowNull: false, defaultValue: [], field: 'granted_scopes' },
  status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'active' },
  lastError: { type: DataTypes.STRING(500), allowNull: true, field: 'last_error' },
  connectedBy: { type: DataTypes.UUID, allowNull: true, field: 'connected_by' },
  connectedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'connected_at' }
}, { tableName: 'marketplace_provider_connections', underscored: true, timestamps: true, createdAt: false });

export const MarketplaceSkuMapping = sequelize.define('MarketplaceSkuMapping', {
  id: { type: DataTypes.UUID, primaryKey: true },
  channel: { type: DataTypes.STRING(24), allowNull: false },
  storeKey: { type: DataTypes.STRING(120), allowNull: false, defaultValue: 'default', field: 'store_key' },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  externalSku: { type: DataTypes.STRING(160), allowNull: false, field: 'external_sku' },
  externalVariantId: { type: DataTypes.STRING(160), allowNull: true, field: 'external_variant_id' },
  priceMode: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'product', field: 'price_mode' },
  priceValue: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: '0', field: 'price_value' },
  commissionPercent: { type: DataTypes.DECIMAL(7, 4), allowNull: false, defaultValue: '0', field: 'commission_percent' },
  safetyStock: { type: DataTypes.DECIMAL(14, 3), allowNull: false, defaultValue: '0', field: 'safety_stock' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  lastSyncedAt: { type: DataTypes.DATE, allowNull: true, field: 'last_synced_at' }
}, { tableName: 'marketplace_sku_mappings', underscored: true, timestamps: true });

export const MarketplaceSyncJob = sequelize.define('MarketplaceSyncJob', {
  id: { type: DataTypes.UUID, primaryKey: true },
  channel: { type: DataTypes.STRING(24), allowNull: false },
  storeKey: { type: DataTypes.STRING(120), allowNull: false, defaultValue: 'default', field: 'store_key' },
  cursorValue: { type: DataTypes.TEXT, allowNull: true, field: 'cursor_value' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'idle' },
  nextRunAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'next_run_at' },
  lastSuccessAt: { type: DataTypes.DATE, allowNull: true, field: 'last_success_at' },
  lastError: { type: DataTypes.STRING(1000), allowNull: true, field: 'last_error' }
}, { tableName: 'marketplace_sync_jobs', underscored: true, timestamps: true });

export const PosBankStatementImport = sequelize.define('PosBankStatementImport', {
  id: { type: DataTypes.UUID, primaryKey: true },
  accountLabel: { type: DataTypes.STRING(120), allowNull: false, field: 'account_label' },
  statementReference: { type: DataTypes.STRING(120), allowNull: false, field: 'statement_reference' },
  statementHash: { type: DataTypes.CHAR(64), allowNull: false, field: 'statement_hash' },
  rowCount: { type: DataTypes.INTEGER, allowNull: false, field: 'row_count' },
  matchedCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'matched_count' },
  unmatchedCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'unmatched_count' },
  importedBy: { type: DataTypes.UUID, allowNull: true, field: 'imported_by' },
  importedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'imported_at' }
}, { tableName: 'pos_bank_statement_imports', underscored: true, timestamps: false });

export const PosBankStatementRow = sequelize.define('PosBankStatementRow', {
  id: { type: DataTypes.UUID, primaryKey: true },
  importId: { type: DataTypes.UUID, allowNull: false, field: 'import_id' },
  rowNumber: { type: DataTypes.INTEGER, allowNull: false, field: 'row_number' },
  transactionDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'transaction_date' },
  reference: { type: DataTypes.STRING(160), allowNull: false },
  description: { type: DataTypes.STRING(500), allowNull: true },
  direction: { type: DataTypes.STRING(6), allowNull: false },
  amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  matchType: { type: DataTypes.STRING(20), allowNull: false, field: 'match_type' },
  matchedId: { type: DataTypes.UUID, allowNull: true, field: 'matched_id' },
  expectedAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'expected_amount' }
}, { tableName: 'pos_bank_statement_rows', underscored: true, timestamps: true, updatedAt: false });

export const PosBlockedCheckoutEvent = sequelize.define('PosBlockedCheckoutEvent', {
  id: { type: DataTypes.UUID, primaryKey: true },
  attemptId: { type: DataTypes.UUID, allowNull: false, field: 'attempt_id' },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  attemptedBy: { type: DataTypes.UUID, allowNull: true, field: 'attempted_by' },
  quantity: { type: DataTypes.INTEGER, allowNull: false },
  channel: { type: DataTypes.STRING(30), allowNull: false },
  reason: { type: DataTypes.STRING(30), allowNull: false },
  attemptedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'attempted_at' }
}, { tableName: 'pos_blocked_checkout_events', underscored: true, timestamps: false });

export const PosBranchProductStatus = sequelize.define('PosBranchProductStatus', {
  branchId: { type: DataTypes.UUID, primaryKey: true, field: 'branch_id' },
  productId: { type: DataTypes.UUID, primaryKey: true, field: 'product_id' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'sellable' },
  markdownPrice: { type: DataTypes.DECIMAL(12, 2), allowNull: true, field: 'markdown_price' },
  note: { type: DataTypes.STRING(500), allowNull: true },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'pos_branch_product_status', underscored: true, timestamps: true, createdAt: false });

export const PosDisplayStock = sequelize.define('PosDisplayStock', {
  branchId: { type: DataTypes.UUID, primaryKey: true, field: 'branch_id' },
  productId: { type: DataTypes.UUID, primaryKey: true, field: 'product_id' },
  stockType: { type: DataTypes.STRING(16), primaryKey: true, defaultValue: 'display', field: 'stock_type' },
  quantity: { type: DataTypes.DECIMAL(12, 3), allowNull: false, defaultValue: '0' },
  note: { type: DataTypes.STRING(500), allowNull: true },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'pos_display_stock', underscored: true, timestamps: true, createdAt: false });

export const PosBranchProductStatusHistory = sequelize.define('PosBranchProductStatusHistory', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  previousStatus: { type: DataTypes.STRING(20), allowNull: true, field: 'previous_status' },
  newStatus: { type: DataTypes.STRING(20), allowNull: false, field: 'new_status' },
  markdownPrice: { type: DataTypes.DECIMAL(12, 2), allowNull: true, field: 'markdown_price' },
  reason: { type: DataTypes.STRING(500), allowNull: false },
  changedBy: { type: DataTypes.UUID, allowNull: true, field: 'changed_by' },
  changedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'changed_at' }
}, { tableName: 'pos_branch_product_status_history', underscored: true, timestamps: false });

export const PosCashFundTransaction = sequelize.define('PosCashFundTransaction', {
  id: { type: DataTypes.UUID, primaryKey: true },
  fundId: { type: DataTypes.UUID, allowNull: false, field: 'fund_id' },
  transactionType: { type: DataTypes.STRING(12), allowNull: false, field: 'transaction_type' },
  amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  reference: { type: DataTypes.STRING(120), allowNull: false },
  description: { type: DataTypes.STRING(500), allowNull: false },
  receiptReference: { type: DataTypes.STRING(240), allowNull: true, field: 'receipt_reference' },
  balanceAfter: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'balance_after' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'pos_cash_fund_transactions', underscored: true, timestamps: true, updatedAt: false });

export const PosCashFund = sequelize.define('PosCashFund', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' },
  code: { type: DataTypes.STRING(40), allowNull: false },
  name: { type: DataTypes.STRING(120), allowNull: false },
  fixedFloat: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'fixed_float' },
  balance: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  custodianId: { type: DataTypes.UUID, allowNull: true, field: 'custodian_id' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'pos_cash_funds', underscored: true, timestamps: true });

export const PosCashHandoff = sequelize.define('PosCashHandoff', {
  id: { type: DataTypes.UUID, primaryKey: true },
  fromUserId: { type: DataTypes.UUID, allowNull: false, field: 'from_user_id' },
  toUserId: { type: DataTypes.UUID, allowNull: true, field: 'to_user_id' },
  safeReference: { type: DataTypes.STRING(120), allowNull: true, field: 'safe_reference' },
  amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' },
  note: { type: DataTypes.STRING(500), allowNull: true },
  decisionNote: { type: DataTypes.STRING(500), allowNull: true, field: 'decision_note' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' },
  decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' }
}, { tableName: 'pos_cash_handoffs', underscored: true, timestamps: true });

export const PosLayawayLine = sequelize.define('PosLayawayLine', {
  id: { type: DataTypes.UUID, primaryKey: true },
  layawayId: { type: DataTypes.UUID, allowNull: false, field: 'layaway_id' },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  quantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false },
  unitPrice: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'unit_price' },
  lineTotal: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'line_total' }
}, { tableName: 'pos_layaway_lines', underscored: true, timestamps: false });

export const PosLayawayPayment = sequelize.define('PosLayawayPayment', {
  id: { type: DataTypes.UUID, primaryKey: true },
  layawayId: { type: DataTypes.UUID, allowNull: false, field: 'layaway_id' },
  amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  paymentMethod: { type: DataTypes.STRING(40), allowNull: false, field: 'payment_method' },
  reference: { type: DataTypes.STRING(120), allowNull: true },
  receivedBy: { type: DataTypes.UUID, allowNull: true, field: 'received_by' },
  receivedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'received_at' }
}, { tableName: 'pos_layaway_payments', underscored: true, timestamps: false });

export const PosLayawaySchedule = sequelize.define('PosLayawaySchedule', {
  id: { type: DataTypes.UUID, primaryKey: true },
  layawayId: { type: DataTypes.UUID, allowNull: false, field: 'layaway_id' },
  dueOn: { type: DataTypes.DATEONLY, allowNull: false, field: 'due_on' },
  amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  paidAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: '0', field: 'paid_amount' },
  status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'pending' },
  reminderNotifiedAt: { type: DataTypes.DATE, allowNull: true, field: 'reminder_notified_at' }
}, { tableName: 'pos_layaway_schedules', underscored: true, timestamps: true, updatedAt: false });

export const PosMarkdownPolicy = sequelize.define('PosMarkdownPolicy', {
  branchId: { type: DataTypes.UUID, primaryKey: true, field: 'branch_id' },
  maxMarkdownPercent: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: '30', field: 'max_markdown_percent' },
  minimumMarginPercent: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: '0', field: 'minimum_margin_percent' },
  approvalThresholdPercent: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: '0', field: 'approval_threshold_percent' },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'pos_markdown_policies', underscored: true, timestamps: true, createdAt: false });

export const PosProductReadiness = sequelize.define('PosProductReadiness', {
  branchId: { type: DataTypes.UUID, primaryKey: true, field: 'branch_id' },
  productId: { type: DataTypes.UUID, primaryKey: true, field: 'product_id' },
  checklist: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'pos_product_readiness', underscored: true, timestamps: true, createdAt: false });

export const PosProductSubstitute = sequelize.define('PosProductSubstitute', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  substituteProductId: { type: DataTypes.UUID, allowNull: false, field: 'substitute_product_id' },
  reason: { type: DataTypes.STRING(500), allowNull: false },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  approvedBy: { type: DataTypes.UUID, allowNull: true, field: 'approved_by' },
  approvedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'approved_at' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'pos_product_substitutes', underscored: true, timestamps: true, updatedAt: false });

export const PosQualityHold = sequelize.define('PosQualityHold', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  warehouseId: { type: DataTypes.UUID, allowNull: true, field: 'warehouse_id' },
  itemCondition: { type: DataTypes.STRING(20), allowNull: false, field: 'item_condition' },
  quantity: { type: DataTypes.DECIMAL(12, 3), allowNull: false },
  reason: { type: DataTypes.STRING(500), allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  expiresAt: { type: DataTypes.DATE, allowNull: true, field: 'expires_at' },
  requestedBy: { type: DataTypes.UUID, allowNull: true, field: 'requested_by' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' },
  decisionNote: { type: DataTypes.STRING(500), allowNull: true, field: 'decision_note' }
}, { tableName: 'pos_quality_holds', underscored: true, timestamps: true });

export const PosRegisterFavoriteCategory = sequelize.define('PosRegisterFavoriteCategory', {
  registerId: { type: DataTypes.UUID, primaryKey: true, field: 'register_id' },
  userId: { type: DataTypes.UUID, primaryKey: true, field: 'user_id' },
  categoryId: { type: DataTypes.UUID, primaryKey: true, field: 'category_id' }
}, { tableName: 'pos_register_favorite_categories', underscored: true, timestamps: true, updatedAt: false });

export const PosRegisterFavoriteProduct = sequelize.define('PosRegisterFavoriteProduct', {
  registerId: { type: DataTypes.UUID, primaryKey: true, field: 'register_id' },
  userId: { type: DataTypes.UUID, primaryKey: true, field: 'user_id' },
  productId: { type: DataTypes.UUID, primaryKey: true, field: 'product_id' }
}, { tableName: 'pos_register_favorite_products', underscored: true, timestamps: true, updatedAt: false });

export const PosRegisterUserPreference = sequelize.define('PosRegisterUserPreference', {
  registerId: { type: DataTypes.UUID, primaryKey: true, field: 'register_id' },
  userId: { type: DataTypes.UUID, primaryKey: true, field: 'user_id' },
  preferences: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} }
}, { tableName: 'pos_register_user_preferences', underscored: true, timestamps: true, createdAt: false });

export const PosRegister = sequelize.define('PosRegister', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  code: { type: DataTypes.STRING(40), allowNull: false },
  name: { type: DataTypes.STRING(120), allowNull: false },
  metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'pos_registers', underscored: true, timestamps: true });

export const PosSaleHandoff = sequelize.define('PosSaleHandoff', {
  id: { type: DataTypes.UUID, primaryKey: true },
  saleId: { type: DataTypes.UUID, allowNull: false, field: 'sale_id' },
  fromShiftId: { type: DataTypes.UUID, allowNull: true, field: 'from_shift_id' },
  toShiftId: { type: DataTypes.UUID, allowNull: false, field: 'to_shift_id' },
  transferredBy: { type: DataTypes.UUID, allowNull: false, field: 'transferred_by' },
  reason: { type: DataTypes.STRING(500), allowNull: false },
  transferredAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'transferred_at' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'accepted' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' },
  decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' },
  decisionNote: { type: DataTypes.STRING(500), allowNull: true, field: 'decision_note' }
}, { tableName: 'pos_sale_handoffs', underscored: true, timestamps: false });

export const PosServiceInstructionTemplateStep = sequelize.define('PosServiceInstructionTemplateStep', {
  id: { type: DataTypes.UUID, primaryKey: true },
  templateId: { type: DataTypes.UUID, allowNull: false, field: 'template_id' },
  position: { type: DataTypes.INTEGER, allowNull: false },
  componentName: { type: DataTypes.STRING(120), allowNull: false, field: 'component_name' },
  workDescription: { type: DataTypes.STRING(500), allowNull: false, field: 'work_description' },
  dueOffsetHours: { type: DataTypes.INTEGER, allowNull: true, field: 'due_offset_hours' }
}, { tableName: 'pos_service_instruction_template_steps', underscored: true, timestamps: false });

export const PosServiceTicketStep = sequelize.define('PosServiceTicketStep', {
  id: { type: DataTypes.UUID, primaryKey: true },
  ticketId: { type: DataTypes.UUID, allowNull: false, field: 'ticket_id' },
  componentName: { type: DataTypes.STRING(120), allowNull: false, field: 'component_name' },
  workDescription: { type: DataTypes.STRING(500), allowNull: false, field: 'work_description' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  scheduledDueAt: { type: DataTypes.DATE, allowNull: true, field: 'scheduled_due_at' },
  delayReason: { type: DataTypes.STRING(500), allowNull: true, field: 'delay_reason' },
  assignedTo: { type: DataTypes.UUID, allowNull: true, field: 'assigned_to' },
  notes: { type: DataTypes.TEXT, allowNull: true },
  completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' }
}, { tableName: 'pos_service_ticket_steps', underscored: true, timestamps: true });

export const PosShelfInspection = sequelize.define('PosShelfInspection', {
  id: { type: DataTypes.UUID, primaryKey: true },
  layoutId: { type: DataTypes.UUID, allowNull: false, field: 'layout_id' },
  checklist: { type: DataTypes.JSONB, allowNull: false },
  notes: { type: DataTypes.STRING(1000), allowNull: true },
  inspectedBy: { type: DataTypes.UUID, allowNull: true, field: 'inspected_by' },
  inspectedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'inspected_at' }
}, { tableName: 'pos_shelf_inspections', underscored: true, timestamps: false });

export const PosShelfLayout = sequelize.define('PosShelfLayout', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  name: { type: DataTypes.STRING(120), allowNull: false },
  zone: { type: DataTypes.STRING(120), allowNull: false },
  placements: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'pos_shelf_layouts', underscored: true, timestamps: true });

export const PurchaseRequisitionLine = sequelize.define('PurchaseRequisitionLine', {
  id: { type: DataTypes.UUID, primaryKey: true },
  requisitionId: { type: DataTypes.UUID, allowNull: false, field: 'requisition_id' },
  rawMaterialId: { type: DataTypes.UUID, allowNull: false, field: 'raw_material_id' },
  quantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false },
  estimatedUnitCost: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'estimated_unit_cost' },
  notes: { type: DataTypes.STRING(500), allowNull: true }
}, { tableName: 'purchase_requisition_lines', underscored: true, timestamps: true, updatedAt: false });

export const PurchaseRequisition = sequelize.define('PurchaseRequisition', {
  id: { type: DataTypes.UUID, primaryKey: true },
  reference: { type: DataTypes.STRING(40), allowNull: false },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' },
  requestedBy: { type: DataTypes.UUID, allowNull: false, field: 'requested_by' },
  neededBy: { type: DataTypes.DATEONLY, allowNull: true, field: 'needed_by' },
  purpose: { type: DataTypes.STRING(1000), allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  reviewedBy: { type: DataTypes.UUID, allowNull: true, field: 'reviewed_by' },
  reviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'reviewed_at' },
  reviewNote: { type: DataTypes.STRING(1000), allowNull: true, field: 'review_note' }
}, { tableName: 'purchase_requisitions', underscored: true, timestamps: true });

export const SsoLoginResult = sequelize.define('SsoLoginResult', {
  codeHash: { type: DataTypes.CHAR(64), primaryKey: true, field: 'code_hash' },
  encryptedResult: { type: DataTypes.TEXT, allowNull: false, field: 'encrypted_result' },
  expiresAt: { type: DataTypes.DATE, allowNull: false, field: 'expires_at' }
}, { tableName: 'sso_login_results', underscored: true, timestamps: true, updatedAt: false });

export const SsoLoginState = sequelize.define('SsoLoginState', {
  stateHash: { type: DataTypes.CHAR(64), primaryKey: true, field: 'state_hash' },
  provider: { type: DataTypes.STRING(40), allowNull: false },
  nonce: { type: DataTypes.STRING(100), allowNull: false },
  expiresAt: { type: DataTypes.DATE, allowNull: false, field: 'expires_at' }
}, { tableName: 'sso_login_states', underscored: true, timestamps: true, updatedAt: false });

export const SupplierPaymentBatchLine = sequelize.define('SupplierPaymentBatchLine', {
  id: { type: DataTypes.UUID, primaryKey: true },
  batchId: { type: DataTypes.UUID, allowNull: false, field: 'batch_id' },
  openItemId: { type: DataTypes.UUID, allowNull: false, field: 'open_item_id' },
  vendorId: { type: DataTypes.UUID, allowNull: false, field: 'vendor_id' },
  reference: { type: DataTypes.STRING(120), allowNull: false },
  grossAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'gross_amount' },
  discountPercent: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: '0', field: 'discount_percent' },
  discountDeadline: { type: DataTypes.DATEONLY, allowNull: true, field: 'discount_deadline' },
  discountAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: '0', field: 'discount_amount' },
  netAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'net_amount' }
}, { tableName: 'supplier_payment_batch_lines', underscored: true, timestamps: true, updatedAt: false });

export const SupplierPaymentBatch = sequelize.define('SupplierPaymentBatch', {
  id: { type: DataTypes.UUID, primaryKey: true },
  batchReference: { type: DataTypes.STRING(120), allowNull: false, field: 'batch_reference' },
  paymentDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'payment_date' },
  status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'draft' },
  itemCount: { type: DataTypes.INTEGER, allowNull: false, field: 'item_count' },
  grossTotal: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'gross_total' },
  discountTotal: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: '0', field: 'discount_total' },
  netTotal: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'net_total' },
  cashAvailable: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'cash_available' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  reviewedBy: { type: DataTypes.UUID, allowNull: true, field: 'reviewed_by' },
  reviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'reviewed_at' }
}, { tableName: 'supplier_payment_batches', underscored: true, timestamps: true });

export const SupplierStatementReconciliationLine = sequelize.define('SupplierStatementReconciliationLine', {
  id: { type: DataTypes.UUID, primaryKey: true },
  reconciliationId: { type: DataTypes.UUID, allowNull: false, field: 'reconciliation_id' },
  invoiceReference: { type: DataTypes.STRING(120), allowNull: false, field: 'invoice_reference' },
  statementAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'statement_amount' },
  openItemId: { type: DataTypes.UUID, allowNull: true, field: 'open_item_id' },
  systemAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'system_amount' },
  variance: { type: DataTypes.DECIMAL(14, 2), allowNull: true },
  result: { type: DataTypes.STRING(24), allowNull: false }
}, { tableName: 'supplier_statement_reconciliation_lines', underscored: true, timestamps: true, updatedAt: false });

export const SupplierStatementReconciliation = sequelize.define('SupplierStatementReconciliation', {
  id: { type: DataTypes.UUID, primaryKey: true },
  vendorId: { type: DataTypes.UUID, allowNull: false, field: 'vendor_id' },
  statementReference: { type: DataTypes.STRING(120), allowNull: false, field: 'statement_reference' },
  statementDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'statement_date' },
  status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'reviewed' },
  lineCount: { type: DataTypes.INTEGER, allowNull: false, field: 'line_count' },
  matchedCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'matched_count' },
  discrepancyCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'discrepancy_count' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'supplier_statement_reconciliations', underscored: true, timestamps: true });

export const SupportTicketMessage = sequelize.define('SupportTicketMessage', {
  id: { type: DataTypes.UUID, primaryKey: true },
  ticketId: { type: DataTypes.UUID, allowNull: false, field: 'ticket_id' },
  authorId: { type: DataTypes.UUID, allowNull: false, field: 'author_id' },
  message: { type: DataTypes.STRING(2000), allowNull: false },
  attachmentUrl: { type: DataTypes.STRING(500), allowNull: true, field: 'attachment_url' },
  attachmentName: { type: DataTypes.STRING(255), allowNull: true, field: 'attachment_name' },
  attachmentMime: { type: DataTypes.STRING(100), allowNull: true, field: 'attachment_mime' },
  attachmentSize: { type: DataTypes.INTEGER, allowNull: true, field: 'attachment_size' }
}, { tableName: 'support_ticket_messages', underscored: true, timestamps: true, updatedAt: false });

export const SupportTicket = sequelize.define('SupportTicket', {
  id: { type: DataTypes.UUID, primaryKey: true },
  requesterId: { type: DataTypes.UUID, allowNull: false, field: 'requester_id' },
  subject: { type: DataTypes.STRING(160), allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'open' },
  articleId: { type: DataTypes.UUID, allowNull: true, field: 'article_id' },
  assignedTo: { type: DataTypes.UUID, allowNull: true, field: 'assigned_to' },
  responseDueAt: { type: DataTypes.DATE, allowNull: true, field: 'response_due_at' },
  slaNotifiedAt: { type: DataTypes.DATE, allowNull: true, field: 'sla_notified_at' }
}, { tableName: 'support_tickets', underscored: true, timestamps: true });

export const HRShiftStaffingRequirement = sequelize.define('HRShiftStaffingRequirement', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  shiftId: { type: DataTypes.UUID, allowNull: false, field: 'shift_id' },
  dayOfWeek: { type: DataTypes.SMALLINT, allowNull: false, field: 'day_of_week' },
  requiredCount: { type: DataTypes.SMALLINT, allowNull: false, field: 'required_count' },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'hr_shift_staffing_requirements', underscored: true, timestamps: true });
export const HREmployeeAssignment = sequelize.define('HREmployeeAssignment', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  orgUnitId: { type: DataTypes.UUID, allowNull: false, field: 'org_unit_id' },
  positionId: { type: DataTypes.UUID, allowNull: false, field: 'position_id' },
  managerEmployeeId: { type: DataTypes.UUID, allowNull: true, field: 'manager_employee_id' },
  effectiveFrom: { type: DataTypes.DATEONLY, allowNull: false, field: 'effective_from' },
  effectiveTo: { type: DataTypes.DATEONLY, allowNull: true, field: 'effective_to' },
  assignedBy: { type: DataTypes.UUID, allowNull: true, field: 'assigned_by' },
  matrixManagerEmployeeId: { type: DataTypes.UUID, allowNull: true, field: 'matrix_manager_employee_id' }
}, { tableName: 'hr_employee_assignments', underscored: true, timestamps: true, updatedAt: false });
export const HROvertimeBudget = sequelize.define('HROvertimeBudget', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  budgetMonth: { type: DataTypes.DATEONLY, allowNull: false, field: 'budget_month' },
  hoursBudget: { type: DataTypes.DECIMAL(8, 2), allowNull: false, field: 'hours_budget' },
  amountBudget: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'amount_budget' },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'hr_overtime_budgets', underscored: true, timestamps: true });
export const HRPosition = sequelize.define('HRPosition', {
  id: { type: DataTypes.UUID, primaryKey: true },
  code: { type: DataTypes.STRING(40), allowNull: false },
  title: { type: DataTypes.STRING(120), allowNull: false },
  grade: { type: DataTypes.STRING(40), allowNull: true },
  description: { type: DataTypes.STRING(1000), allowNull: true },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  jobLevelId: { type: DataTypes.UUID, allowNull: true, field: 'job_level_id' },
  jobFamilyId: { type: DataTypes.UUID, allowNull: true, field: 'job_family_id' }
}, { tableName: 'hr_positions', underscored: true, timestamps: true });
export const HREmployeeHistory = sequelize.define('HREmployeeHistory', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  effectiveDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'effective_date' },
  changeType: { type: DataTypes.STRING(32), allowNull: false, field: 'change_type' },
  oldValue: { type: DataTypes.JSONB, allowNull: false, defaultValue: {}, field: 'old_value' },
  newValue: { type: DataTypes.JSONB, allowNull: false, defaultValue: {}, field: 'new_value' },
  reason: { type: DataTypes.TEXT, allowNull: false },
  recordedBy: { type: DataTypes.UUID, allowNull: true, field: 'recorded_by' }
}, { tableName: 'hr_employee_history', underscored: true, timestamps: true, updatedAt: false });
export const HREmployeeContract = sequelize.define('HREmployeeContract', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  contractType: { type: DataTypes.STRING(40), allowNull: false, field: 'contract_type' },
  startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
  endDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'end_date' },
  documentId: { type: DataTypes.UUID, allowNull: true, field: 'document_id' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'active' },
  reminderDays: { type: DataTypes.ARRAY(DataTypes.INTEGER), allowNull: true, field: 'reminder_days' },
  notes: { type: DataTypes.TEXT, allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_employee_contracts', underscored: true, timestamps: true, updatedAt: false });
export const HREmployeeContact = sequelize.define('HREmployeeContact', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  contactType: { type: DataTypes.STRING(24), allowNull: false, field: 'contact_type' },
  fullName: { type: DataTypes.STRING(160), allowNull: false, field: 'full_name' },
  relationship: { type: DataTypes.STRING(80), allowNull: false },
  phone: { type: DataTypes.STRING(30), allowNull: true },
  email: { type: DataTypes.STRING(254), allowNull: true },
  birthDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'birth_date' },
  isPrimary: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_primary' }
}, { tableName: 'hr_employee_contacts', underscored: true, timestamps: true, updatedAt: false });
export const HRProfileChangeRequest = sequelize.define('HRProfileChangeRequest', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  proposedData: { type: DataTypes.JSONB, allowNull: false, field: 'proposed_data' },
  reason: { type: DataTypes.TEXT, allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' },
  decisionNote: { type: DataTypes.TEXT, allowNull: true, field: 'decision_note' },
  decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' }
}, { tableName: 'hr_profile_change_requests', underscored: true, timestamps: true, updatedAt: false });
export const HRServiceRequest = sequelize.define('HRServiceRequest', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  category: { type: DataTypes.STRING(60), allowNull: false },
  subject: { type: DataTypes.STRING(180), allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'open' },
  assignedTo: { type: DataTypes.UUID, allowNull: true, field: 'assigned_to' },
  resolution: { type: DataTypes.TEXT, allowNull: true },
  priority: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'normal' },
  slaHours: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 72, field: 'sla_hours' },
  firstResponseAt: { type: DataTypes.DATE, allowNull: true, field: 'first_response_at' },
  dueAt: { type: DataTypes.DATE, allowNull: true, field: 'due_at' }
}, { tableName: 'hr_service_requests', underscored: true, timestamps: true });
export const HRServiceRequestHistory = sequelize.define('HRServiceRequestHistory', {
  id: { type: DataTypes.UUID, primaryKey: true },
  requestId: { type: DataTypes.UUID, allowNull: false, field: 'request_id' },
  actorId: { type: DataTypes.UUID, allowNull: true, field: 'actor_id' },
  action: { type: DataTypes.STRING(40), allowNull: false },
  note: { type: DataTypes.TEXT, allowNull: true },
  beforeData: { type: DataTypes.JSONB, allowNull: true, field: 'before_data' },
  afterData: { type: DataTypes.JSONB, allowNull: true, field: 'after_data' }
}, { tableName: 'hr_service_request_history', underscored: true, timestamps: true, updatedAt: false });
export const HREmployeeCustomField = sequelize.define('HREmployeeCustomField', {
  id: { type: DataTypes.UUID, primaryKey: true },
  fieldKey: { type: DataTypes.STRING(80), allowNull: false, field: 'field_key' },
  label: { type: DataTypes.STRING(120), allowNull: false },
  entityType: { type: DataTypes.STRING(24), allowNull: false, field: 'entity_type' },
  valueType: { type: DataTypes.STRING(20), allowNull: false, field: 'value_type' },
  options: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  isSensitive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_sensitive' },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_active' }
}, { tableName: 'hr_employee_custom_fields', underscored: true, timestamps: true, updatedAt: false });
export const HREmployeeDocumentRetention = sequelize.define('HREmployeeDocumentRetention', {
  id: { type: DataTypes.UUID, primaryKey: true },
  documentType: { type: DataTypes.STRING(80), allowNull: false, field: 'document_type' },
  retentionMonths: { type: DataTypes.INTEGER, allowNull: false, field: 'retention_months' },
  archiveAfterExit: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'archive_after_exit' },
  deleteAfterRetention: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'delete_after_retention' },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'hr_employee_document_retention', underscored: true, timestamps: true, createdAt: false });
export const HRPolicyAcknowledgement = sequelize.define('HRPolicyAcknowledgement', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  policyKey: { type: DataTypes.STRING(80), allowNull: false, field: 'policy_key' },
  version: { type: DataTypes.STRING(40), allowNull: false },
  acknowledgedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'acknowledged_at' }
}, { tableName: 'hr_policy_acknowledgements', underscored: true, timestamps: false });
export const HREmployeeRecognition = sequelize.define('HREmployeeRecognition', {
  id: { type: DataTypes.UUID, primaryKey: true },
  fromEmployeeId: { type: DataTypes.UUID, allowNull: false, field: 'from_employee_id' },
  toEmployeeId: { type: DataTypes.UUID, allowNull: false, field: 'to_employee_id' },
  title: { type: DataTypes.STRING(120), allowNull: false },
  message: { type: DataTypes.TEXT, allowNull: false },
  visibility: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'team' }
}, { tableName: 'hr_employee_recognitions', underscored: true, timestamps: true, updatedAt: false });
export const HRPayrollFinanceAudit = sequelize.define('HRPayrollFinanceAudit', {
  id: { type: DataTypes.UUID, primaryKey: true },
  payrollRunId: { type: DataTypes.UUID, allowNull: false, field: 'payroll_run_id' },
  actorId: { type: DataTypes.UUID, allowNull: true, field: 'actor_id' },
  action: { type: DataTypes.STRING(40), allowNull: false },
  reason: { type: DataTypes.STRING(1000), allowNull: true },
  snapshot: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} }
}, { tableName: 'hr_payroll_finance_audit', underscored: true, timestamps: true, updatedAt: false });
export const HRPayrollLiabilitySettlement = sequelize.define('HRPayrollLiabilitySettlement', {
  id: { type: DataTypes.UUID, primaryKey: true },
  payrollRunId: { type: DataTypes.UUID, allowNull: false, field: 'payroll_run_id' },
  liabilityType: { type: DataTypes.STRING(40), allowNull: false, field: 'liability_type' },
  amount: { type: DataTypes.DECIMAL(16, 2), allowNull: false },
  settledAmount: { type: DataTypes.DECIMAL(16, 2), allowNull: false, defaultValue: '0', field: 'settled_amount' },
  dueDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'due_date' },
  reference: { type: DataTypes.STRING(160), allowNull: true },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'open' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_payroll_liability_settlements', underscored: true, timestamps: true });
export const HRWorkforceBudget = sequelize.define('HRWorkforceBudget', {
  id: { type: DataTypes.UUID, primaryKey: true },
  periodStart: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_start' },
  periodEnd: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_end' },
  branchCode: { type: DataTypes.STRING(80), allowNull: false, defaultValue: 'UNASSIGNED', field: 'branch_code' },
  department: { type: DataTypes.STRING(100), allowNull: false, defaultValue: 'UNASSIGNED' },
  costCenterCode: { type: DataTypes.STRING(80), allowNull: false, defaultValue: 'UNASSIGNED', field: 'cost_center_code' },
  payrollBudget: { type: DataTypes.DECIMAL(16, 2), allowNull: false, defaultValue: '0', field: 'payroll_budget' },
  headcountBudget: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'headcount_budget' },
  trainingBudget: { type: DataTypes.DECIMAL(16, 2), allowNull: false, defaultValue: '0', field: 'training_budget' },
  recruitmentBudget: { type: DataTypes.DECIMAL(16, 2), allowNull: false, defaultValue: '0', field: 'recruitment_budget' },
  approved: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  approvedBy: { type: DataTypes.UUID, allowNull: true, field: 'approved_by' },
  approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_workforce_budgets', underscored: true, timestamps: true });
export const HREmployeePayoutAccount = sequelize.define('HREmployeePayoutAccount', {
  employeeId: { type: DataTypes.UUID, primaryKey: true, field: 'employee_id' },
  bankName: { type: DataTypes.STRING(120), allowNull: false, field: 'bank_name' },
  accountHolder: { type: DataTypes.STRING(160), allowNull: false, field: 'account_holder' },
  encryptedAccountNumber: { type: DataTypes.TEXT, allowNull: false, field: 'encrypted_account_number' },
  encryptionIv: { type: DataTypes.STRING(32), allowNull: false, field: 'encryption_iv' },
  encryptionTag: { type: DataTypes.STRING(32), allowNull: false, field: 'encryption_tag' },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
  accountFingerprint: { type: DataTypes.STRING(64), allowNull: true, field: 'account_fingerprint' }
}, { tableName: 'hr_employee_payout_accounts', underscored: true, timestamps: true });
export const HREmployeeTaxDocument = sequelize.define('HREmployeeTaxDocument', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  documentType: { type: DataTypes.STRING(60), allowNull: false, field: 'document_type' },
  documentNumber: { type: DataTypes.STRING(80), allowNull: true, field: 'document_number' },
  documentDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'document_date' },
  expiresAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'expires_at' },
  storageKey: { type: DataTypes.STRING(500), allowNull: true, field: 'storage_key' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'active' },
  uploadedBy: { type: DataTypes.UUID, allowNull: true, field: 'uploaded_by' }
}, { tableName: 'hr_employee_tax_documents', underscored: true, timestamps: true });
export const HREmployeeCredential = sequelize.define('HREmployeeCredential', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  credentialType: { type: DataTypes.STRING(80), allowNull: false, field: 'credential_type' },
  credentialName: { type: DataTypes.STRING(160), allowNull: false, field: 'credential_name' },
  reference: { type: DataTypes.STRING(120), allowNull: true },
  issuedAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'issued_at' },
  expiresAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'expires_at' },
  documentId: { type: DataTypes.UUID, allowNull: true, field: 'document_id' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'active' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_employee_credentials', underscored: true, timestamps: true });
export const HRExpensePolicy = sequelize.define('HRExpensePolicy', {
  id: { type: DataTypes.UUID, primaryKey: true },
  category: { type: DataTypes.STRING(80), allowNull: false },
  department: { type: DataTypes.STRING(100), allowNull: true },
  jobTitle: { type: DataTypes.STRING(120), allowNull: true, field: 'job_title' },
  maxAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'max_amount' },
  monthlyLimit: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'monthly_limit' },
  requiresReceipt: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'requires_receipt' },
  effectiveFrom: { type: DataTypes.DATEONLY, allowNull: false, field: 'effective_from' },
  effectiveTo: { type: DataTypes.DATEONLY, allowNull: true, field: 'effective_to' },
  expenseAccountCode: { type: DataTypes.STRING(20), allowNull: true, field: 'expense_account_code' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_expense_policies', underscored: true, timestamps: true });
export const HRExpenseApprovalTier = sequelize.define('HRExpenseApprovalTier', {
  id: { type: DataTypes.UUID, primaryKey: true },
  minAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: '0', field: 'min_amount' },
  maxAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'max_amount' },
  approverRole: { type: DataTypes.STRING(50), allowNull: false, field: 'approver_role' },
  step: { type: DataTypes.SMALLINT, allowNull: false },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'hr_expense_approval_tiers', underscored: true, timestamps: true });
export const HRTravelPolicy = sequelize.define('HRTravelPolicy', {
  id: { type: DataTypes.UUID, primaryKey: true },
  roleCode: { type: DataTypes.STRING(50), allowNull: true, field: 'role_code' },
  destinationRegion: { type: DataTypes.STRING(80), allowNull: true, field: 'destination_region' },
  dailyLimit: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'daily_limit' },
  requiresReceipts: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'requires_receipts' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  effectiveFrom: { type: DataTypes.DATEONLY, allowNull: false, field: 'effective_from' },
  effectiveTo: { type: DataTypes.DATEONLY, allowNull: true, field: 'effective_to' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_travel_policies', underscored: true, timestamps: true });
export const HRTravelAdvance = sequelize.define('HRTravelAdvance', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  purpose: { type: DataTypes.STRING(500), allowNull: false },
  destination: { type: DataTypes.STRING(160), allowNull: false },
  startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
  endDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'end_date' },
  amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  accountedAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: '0', field: 'accounted_amount' },
  returnedAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: '0', field: 'returned_amount' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  approvedBy: { type: DataTypes.UUID, allowNull: true, field: 'approved_by' },
  paidAt: { type: DataTypes.DATE, allowNull: true, field: 'paid_at' },
  notes: { type: DataTypes.STRING(1000), allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_travel_advances', underscored: true, timestamps: true });
export const HREmployeeLoan = sequelize.define('HREmployeeLoan', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  principal: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  balance: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  installmentAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'installment_amount' },
  startMonth: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_month' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  approvedBy: { type: DataTypes.UUID, allowNull: true, field: 'approved_by' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  reason: { type: DataTypes.STRING(500), allowNull: false }
}, { tableName: 'hr_employee_loans', underscored: true, timestamps: true });
export const HRBenefitPlan = sequelize.define('HRBenefitPlan', {
  id: { type: DataTypes.UUID, primaryKey: true },
  code: { type: DataTypes.STRING(50), allowNull: false },
  name: { type: DataTypes.STRING(120), allowNull: false },
  category: { type: DataTypes.STRING(40), allowNull: false },
  eligibility: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  employerCost: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: '0', field: 'employer_cost' },
  employeeCost: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: '0', field: 'employee_cost' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_benefit_plans', underscored: true, timestamps: true });
export const HREmployeeBenefit = sequelize.define('HREmployeeBenefit', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  benefitPlanId: { type: DataTypes.UUID, allowNull: false, field: 'benefit_plan_id' },
  dependentCount: { type: DataTypes.SMALLINT, allowNull: false, defaultValue: 0, field: 'dependent_count' },
  effectiveFrom: { type: DataTypes.DATEONLY, allowNull: false, field: 'effective_from' },
  effectiveTo: { type: DataTypes.DATEONLY, allowNull: true, field: 'effective_to' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'active' },
  metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_employee_benefits', underscored: true, timestamps: true });
export const HRBenefitInvoice = sequelize.define('HRBenefitInvoice', {
  id: { type: DataTypes.UUID, primaryKey: true },
  benefitPlanId: { type: DataTypes.UUID, allowNull: false, field: 'benefit_plan_id' },
  periodStart: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_start' },
  periodEnd: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_end' },
  vendorReference: { type: DataTypes.STRING(160), allowNull: false, field: 'vendor_reference' },
  expectedAmount: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'expected_amount' },
  billedAmount: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'billed_amount' },
  status: { type: DataTypes.STRING(20), allowNull: false },
  paid: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  paidReference: { type: DataTypes.STRING(160), allowNull: true, field: 'paid_reference' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_benefit_invoices', underscored: true, timestamps: true });
export const HRGovernanceAudit = sequelize.define('HRGovernanceAudit', {
  id: { type: DataTypes.UUID, primaryKey: true },
  actorId: { type: DataTypes.UUID, allowNull: true, field: 'actor_id' },
  action: { type: DataTypes.STRING(60), allowNull: false },
  recordType: { type: DataTypes.STRING(60), allowNull: false, field: 'record_type' },
  recordId: { type: DataTypes.UUID, allowNull: true, field: 'record_id' },
  beforeData: { type: DataTypes.JSONB, allowNull: true, field: 'before_data' },
  afterData: { type: DataTypes.JSONB, allowNull: true, field: 'after_data' },
  ipAddress: { type: DataTypes.INET, allowNull: true, field: 'ip_address' }
}, { tableName: 'hr_governance_audit', underscored: true, timestamps: true, updatedAt: false });
export const HRJobLevel = sequelize.define('HRJobLevel', {
  id: { type: DataTypes.UUID, primaryKey: true },
  code: { type: DataTypes.STRING(40), allowNull: false },
  name: { type: DataTypes.STRING(120), allowNull: false },
  rank: { type: DataTypes.SMALLINT, allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: true }
}, { tableName: 'hr_job_levels', underscored: true, timestamps: true, updatedAt: false });
export const HRJobFamily = sequelize.define('HRJobFamily', {
  id: { type: DataTypes.UUID, primaryKey: true },
  code: { type: DataTypes.STRING(40), allowNull: false },
  name: { type: DataTypes.STRING(120), allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: true }
}, { tableName: 'hr_job_families', underscored: true, timestamps: true, updatedAt: false });
export const HRCompetency = sequelize.define('HRCompetency', {
  id: { type: DataTypes.UUID, primaryKey: true },
  code: { type: DataTypes.STRING(60), allowNull: false },
  name: { type: DataTypes.STRING(160), allowNull: false },
  category: { type: DataTypes.STRING(80), allowNull: false, defaultValue: 'general' },
  description: { type: DataTypes.TEXT, allowNull: true }
}, { tableName: 'hr_competencies', underscored: true, timestamps: true, updatedAt: false });
export const HRPositionCompetency = sequelize.define('HRPositionCompetency', {
  positionId: { type: DataTypes.UUID, primaryKey: true, field: 'position_id' },
  competencyId: { type: DataTypes.UUID, primaryKey: true, field: 'competency_id' },
  requiredLevel: { type: DataTypes.SMALLINT, allowNull: false, field: 'required_level' }
}, { tableName: 'hr_position_competencies', underscored: true, timestamps: false });
export const HREmployeeCompetency = sequelize.define('HREmployeeCompetency', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  competencyId: { type: DataTypes.UUID, allowNull: false, field: 'competency_id' },
  assessedLevel: { type: DataTypes.SMALLINT, allowNull: false, field: 'assessed_level' },
  assessedBy: { type: DataTypes.UUID, allowNull: true, field: 'assessed_by' },
  assessedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'assessed_at' },
  evidence: { type: DataTypes.TEXT, allowNull: true }
}, { tableName: 'hr_employee_competencies', underscored: true, timestamps: false });
export const HRWorkCalendar = sequelize.define('HRWorkCalendar', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' },
  calendarDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'calendar_date' },
  name: { type: DataTypes.STRING(160), allowNull: false },
  isWorkingDay: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_working_day' },
  timezone: { type: DataTypes.STRING(80), allowNull: false, defaultValue: 'Asia/Jakarta' },
  startTime: { type: DataTypes.TIME, allowNull: true, field: 'start_time' },
  endTime: { type: DataTypes.TIME, allowNull: true, field: 'end_time' }
}, { tableName: 'hr_work_calendars', underscored: true, timestamps: false });
export const HRWorkPattern = sequelize.define('HRWorkPattern', {
  id: { type: DataTypes.UUID, primaryKey: true },
  code: { type: DataTypes.STRING(60), allowNull: false },
  name: { type: DataTypes.STRING(120), allowNull: false },
  rules: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  department: { type: DataTypes.STRING(120), allowNull: true },
  jobTitle: { type: DataTypes.STRING(120), allowNull: true, field: 'job_title' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_work_patterns', underscored: true, timestamps: true, updatedAt: false });
export const HREmployeeWorkPattern = sequelize.define('HREmployeeWorkPattern', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  workPatternId: { type: DataTypes.UUID, allowNull: false, field: 'work_pattern_id' },
  effectiveFrom: { type: DataTypes.DATEONLY, allowNull: false, field: 'effective_from' },
  effectiveTo: { type: DataTypes.DATEONLY, allowNull: true, field: 'effective_to' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_employee_work_patterns', underscored: true, timestamps: true, updatedAt: false });
export const HRAttendanceAdjustmentRequest = sequelize.define('HRAttendanceAdjustmentRequest', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  attendanceId: { type: DataTypes.UUID, allowNull: true, field: 'attendance_id' },
  proposedCheckIn: { type: DataTypes.DATE, allowNull: true, field: 'proposed_check_in' },
  proposedCheckOut: { type: DataTypes.DATE, allowNull: true, field: 'proposed_check_out' },
  reason: { type: DataTypes.TEXT, allowNull: false },
  status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'pending' },
  requestedBy: { type: DataTypes.UUID, allowNull: true, field: 'requested_by' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' },
  decisionNote: { type: DataTypes.TEXT, allowNull: true, field: 'decision_note' },
  decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' }
}, { tableName: 'hr_attendance_adjustment_requests', underscored: true, timestamps: true, updatedAt: false });
export const HRTeamLeaveBlock = sequelize.define('HRTeamLeaveBlock', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' },
  department: { type: DataTypes.STRING(120), allowNull: true },
  startsOn: { type: DataTypes.DATEONLY, allowNull: false, field: 'starts_on' },
  endsOn: { type: DataTypes.DATEONLY, allowNull: false, field: 'ends_on' },
  name: { type: DataTypes.STRING(160), allowNull: false },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_team_leave_blocks', underscored: true, timestamps: true, updatedAt: false });
export const HRLeaveCarryoverRule = sequelize.define('HRLeaveCarryoverRule', {
  id: { type: DataTypes.UUID, primaryKey: true },
  leavePolicyId: { type: DataTypes.UUID, allowNull: false, field: 'leave_policy_id' },
  maxDays: { type: DataTypes.DECIMAL(7, 2), allowNull: false, defaultValue: '0', field: 'max_days' },
  expiryMonths: { type: DataTypes.SMALLINT, allowNull: false, defaultValue: 3, field: 'expiry_months' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'hr_leave_carryover_rules', underscored: true, timestamps: false });
export const HROrgStructureVersion = sequelize.define('HROrgStructureVersion', {
  id: { type: DataTypes.UUID, primaryKey: true },
  versionName: { type: DataTypes.STRING(140), allowNull: false, field: 'version_name' },
  snapshot: { type: DataTypes.JSONB, allowNull: false },
  changeSummary: { type: DataTypes.TEXT, allowNull: false, field: 'change_summary' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'draft' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  approvedBy: { type: DataTypes.UUID, allowNull: true, field: 'approved_by' },
  approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' },
  appliedAt: { type: DataTypes.DATE, allowNull: true, field: 'applied_at' }
}, { tableName: 'hr_org_structure_versions', underscored: true, timestamps: true, updatedAt: false });
export const HRCandidateAssessment = sequelize.define('HRCandidateAssessment', {
  id: { type: DataTypes.UUID, primaryKey: true },
  candidateId: { type: DataTypes.UUID, allowNull: false, field: 'candidate_id' },
  stage: { type: DataTypes.STRING(40), allowNull: false },
  interviewerEmployeeId: { type: DataTypes.UUID, allowNull: true, field: 'interviewer_employee_id' },
  rubric: { type: DataTypes.JSONB, allowNull: false },
  totalScore: { type: DataTypes.DECIMAL(6, 2), allowNull: true, field: 'total_score' },
  recommendation: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'pending' },
  privateNotes: { type: DataTypes.TEXT, allowNull: true, field: 'private_notes' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_candidate_assessments', underscored: true, timestamps: true, updatedAt: false });
export const HRCandidateReference = sequelize.define('HRCandidateReference', {
  id: { type: DataTypes.UUID, primaryKey: true },
  candidateId: { type: DataTypes.UUID, allowNull: false, field: 'candidate_id' },
  referenceName: { type: DataTypes.STRING(160), allowNull: false, field: 'reference_name' },
  relationship: { type: DataTypes.STRING(120), allowNull: false },
  contactNote: { type: DataTypes.TEXT, allowNull: true, field: 'contact_note' },
  result: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'pending' },
  checkedBy: { type: DataTypes.UUID, allowNull: true, field: 'checked_by' },
  checkedAt: { type: DataTypes.DATE, allowNull: true, field: 'checked_at' },
  notes: { type: DataTypes.TEXT, allowNull: true }
}, { tableName: 'hr_candidate_references', underscored: true, timestamps: true, updatedAt: false });
export const HRInternalJobInterest = sequelize.define('HRInternalJobInterest', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  openingId: { type: DataTypes.UUID, allowNull: false, field: 'opening_id' },
  statement: { type: DataTypes.TEXT, allowNull: true },
  status: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'submitted' },
  reviewedBy: { type: DataTypes.UUID, allowNull: true, field: 'reviewed_by' }
}, { tableName: 'hr_internal_job_interests', underscored: true, timestamps: true, updatedAt: false });
export const HRRecruitmentOfferTemplate = sequelize.define('HRRecruitmentOfferTemplate', {
  id: { type: DataTypes.UUID, primaryKey: true },
  code: { type: DataTypes.STRING(60), allowNull: false },
  name: { type: DataTypes.STRING(140), allowNull: false },
  body: { type: DataTypes.TEXT, allowNull: false },
  fields: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_recruitment_offer_templates', underscored: true, timestamps: true, createdAt: false });
export const HRRecruitmentOffer = sequelize.define('HRRecruitmentOffer', {
  id: { type: DataTypes.UUID, primaryKey: true },
  candidateId: { type: DataTypes.UUID, allowNull: false, field: 'candidate_id' },
  templateId: { type: DataTypes.UUID, allowNull: true, field: 'template_id' },
  offerData: { type: DataTypes.JSONB, allowNull: false, field: 'offer_data' },
  status: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'draft' },
  requestedBy: { type: DataTypes.UUID, allowNull: true, field: 'requested_by' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' },
  decisionNote: { type: DataTypes.TEXT, allowNull: true, field: 'decision_note' }
}, { tableName: 'hr_recruitment_offers', underscored: true, timestamps: true });
export const HRPerformanceCycle = sequelize.define('HRPerformanceCycle', {
  id: { type: DataTypes.UUID, primaryKey: true },
  code: { type: DataTypes.STRING(60), allowNull: false },
  name: { type: DataTypes.STRING(140), allowNull: false },
  startsOn: { type: DataTypes.DATEONLY, allowNull: false, field: 'starts_on' },
  endsOn: { type: DataTypes.DATEONLY, allowNull: false, field: 'ends_on' },
  configuration: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'draft' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_performance_cycles', underscored: true, timestamps: true, updatedAt: false });
export const HRPerformanceGoal = sequelize.define('HRPerformanceGoal', {
  id: { type: DataTypes.UUID, primaryKey: true },
  cycleId: { type: DataTypes.UUID, allowNull: true, field: 'cycle_id' },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  parentGoalId: { type: DataTypes.UUID, allowNull: true, field: 'parent_goal_id' },
  title: { type: DataTypes.STRING(180), allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: true },
  measure: { type: DataTypes.STRING(120), allowNull: true },
  targetValue: { type: DataTypes.DECIMAL(16, 4), allowNull: true, field: 'target_value' },
  actualValue: { type: DataTypes.DECIMAL(16, 4), allowNull: true, field: 'actual_value' },
  weight: { type: DataTypes.DECIMAL(7, 4), allowNull: false, defaultValue: '1' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'draft' },
  history: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  approvedBy: { type: DataTypes.UUID, allowNull: true, field: 'approved_by' },
  dueDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'due_date' }
}, { tableName: 'hr_performance_goals', underscored: true, timestamps: true });
export const HRPerformanceCalibration = sequelize.define('HRPerformanceCalibration', {
  id: { type: DataTypes.UUID, primaryKey: true },
  cycleId: { type: DataTypes.UUID, allowNull: false, field: 'cycle_id' },
  department: { type: DataTypes.STRING(120), allowNull: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  originalScore: { type: DataTypes.DECIMAL(5, 2), allowNull: false, field: 'original_score' },
  calibratedScore: { type: DataTypes.DECIMAL(5, 2), allowNull: false, field: 'calibrated_score' },
  reason: { type: DataTypes.TEXT, allowNull: false },
  calibratedBy: { type: DataTypes.UUID, allowNull: true, field: 'calibrated_by' }
}, { tableName: 'hr_performance_calibrations', underscored: true, timestamps: true, updatedAt: false });
export const HRSurveyDefinition = sequelize.define('HRSurveyDefinition', {
  id: { type: DataTypes.UUID, primaryKey: true },
  code: { type: DataTypes.STRING(60), allowNull: false },
  title: { type: DataTypes.STRING(180), allowNull: false },
  questions: { type: DataTypes.JSONB, allowNull: false },
  anonymous: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  recurrence: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'once' },
  startsAt: { type: DataTypes.DATE, allowNull: true, field: 'starts_at' },
  endsAt: { type: DataTypes.DATE, allowNull: true, field: 'ends_at' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'draft' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_survey_definitions', underscored: true, timestamps: true, updatedAt: false });
export const HRSurveyResponse = sequelize.define('HRSurveyResponse', {
  id: { type: DataTypes.UUID, primaryKey: true },
  surveyId: { type: DataTypes.UUID, allowNull: false, field: 'survey_id' },
  employeeId: { type: DataTypes.UUID, allowNull: true, field: 'employee_id' },
  answers: { type: DataTypes.JSONB, allowNull: false },
  submittedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'submitted_at' }
}, { tableName: 'hr_survey_responses', underscored: true, timestamps: false });
export const HRSafetyIncident = sequelize.define('HRSafetyIncident', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: true, field: 'employee_id' },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' },
  occurredAt: { type: DataTypes.DATE, allowNull: false, field: 'occurred_at' },
  incidentType: { type: DataTypes.STRING(80), allowNull: false, field: 'incident_type' },
  severity: { type: DataTypes.STRING(20), allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'reported' },
  reportedBy: { type: DataTypes.UUID, allowNull: true, field: 'reported_by' },
  investigatorId: { type: DataTypes.UUID, allowNull: true, field: 'investigator_id' },
  correctiveActions: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'corrective_actions' }
}, { tableName: 'hr_safety_incidents', underscored: true, timestamps: true, updatedAt: false });
export const HREmployeeHealthCheck = sequelize.define('HREmployeeHealthCheck', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  checkType: { type: DataTypes.STRING(80), allowNull: false, field: 'check_type' },
  dueOn: { type: DataTypes.DATEONLY, allowNull: false, field: 'due_on' },
  completedOn: { type: DataTypes.DATEONLY, allowNull: true, field: 'completed_on' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'scheduled' },
  restrictionNote: { type: DataTypes.TEXT, allowNull: true, field: 'restriction_note' },
  reviewedBy: { type: DataTypes.UUID, allowNull: true, field: 'reviewed_by' }
}, { tableName: 'hr_employee_health_checks', underscored: true, timestamps: true, updatedAt: false });
export const HREmployeeCertification = sequelize.define('HREmployeeCertification', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  name: { type: DataTypes.STRING(180), allowNull: false },
  issuingBody: { type: DataTypes.STRING(160), allowNull: true, field: 'issuing_body' },
  certificateNumber: { type: DataTypes.STRING(120), allowNull: true, field: 'certificate_number' },
  issuedOn: { type: DataTypes.DATEONLY, allowNull: true, field: 'issued_on' },
  expiresOn: { type: DataTypes.DATEONLY, allowNull: true, field: 'expires_on' },
  documentId: { type: DataTypes.UUID, allowNull: true, field: 'document_id' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'active' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_employee_certifications', underscored: true, timestamps: true, updatedAt: false });
export const HRTrainingReimbursement = sequelize.define('HRTrainingReimbursement', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  courseName: { type: DataTypes.STRING(180), allowNull: false, field: 'course_name' },
  examName: { type: DataTypes.STRING(180), allowNull: true, field: 'exam_name' },
  amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  reason: { type: DataTypes.TEXT, allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' },
  paidAt: { type: DataTypes.DATE, allowNull: true, field: 'paid_at' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_training_reimbursements', underscored: true, timestamps: true, updatedAt: false });
export const HRInternalFormTemplate = sequelize.define('HRInternalFormTemplate', {
  id: { type: DataTypes.UUID, primaryKey: true },
  code: { type: DataTypes.STRING(60), allowNull: false },
  title: { type: DataTypes.STRING(180), allowNull: false },
  formSchema: { type: DataTypes.JSONB, allowNull: false, field: 'form_schema' },
  approvalSteps: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'approval_steps' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_internal_form_templates', underscored: true, timestamps: true, createdAt: false });
export const HREmployeeAsset = sequelize.define('HREmployeeAsset', {
  id: { type: DataTypes.UUID, primaryKey: true },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  assetType: { type: DataTypes.STRING(80), allowNull: false, field: 'asset_type' },
  assetTag: { type: DataTypes.STRING(100), allowNull: false, field: 'asset_tag' },
  description: { type: DataTypes.STRING(300), allowNull: true },
  issuedOn: { type: DataTypes.DATEONLY, allowNull: false, field: 'issued_on' },
  returnedOn: { type: DataTypes.DATEONLY, allowNull: true, field: 'returned_on' },
  conditionOnReturn: { type: DataTypes.STRING(30), allowNull: true, field: 'condition_on_return' },
  issuedBy: { type: DataTypes.UUID, allowNull: true, field: 'issued_by' },
  returnedTo: { type: DataTypes.UUID, allowNull: true, field: 'returned_to' },
  notes: { type: DataTypes.TEXT, allowNull: true }
}, { tableName: 'hr_employee_assets', underscored: true, timestamps: true, updatedAt: false });
export const HRGovernanceRecord = sequelize.define('HRGovernanceRecord', {
  id: { type: DataTypes.UUID, primaryKey: true },
  recordType: { type: DataTypes.STRING(60), allowNull: false, field: 'record_type' },
  employeeId: { type: DataTypes.UUID, allowNull: true, field: 'employee_id' },
  subjectEmployeeId: { type: DataTypes.UUID, allowNull: true, field: 'subject_employee_id' },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' },
  department: { type: DataTypes.STRING(120), allowNull: true },
  status: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'active' },
  title: { type: DataTypes.STRING(200), allowNull: true },
  payload: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  visibility: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'restricted' },
  dueAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'due_at' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' }
}, { tableName: 'hr_governance_records', underscored: true, timestamps: true });
export const HRTemporaryAccessGrant = sequelize.define('HRTemporaryAccessGrant', {
  id: { type: DataTypes.UUID, primaryKey: true },
  userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
  scope: { type: DataTypes.STRING(100), allowNull: false },
  startsAt: { type: DataTypes.DATE, allowNull: false, field: 'starts_at' },
  expiresAt: { type: DataTypes.DATE, allowNull: false, field: 'expires_at' },
  reason: { type: DataTypes.TEXT, allowNull: false },
  status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'pending' },
  requestedBy: { type: DataTypes.UUID, allowNull: true, field: 'requested_by' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' }
}, { tableName: 'hr_temporary_access_grants', underscored: true, timestamps: true, updatedAt: false });
export const HREmployeeLoanPayment = sequelize.define('HREmployeeLoanPayment', {
  id: { type: DataTypes.UUID, primaryKey: true },
  loanId: { type: DataTypes.UUID, allowNull: false, field: 'loan_id' },
  payrollRunId: { type: DataTypes.UUID, allowNull: true, field: 'payroll_run_id' },
  amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  paidAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'paid_at' }
}, { tableName: 'hr_employee_loan_payments', underscored: true, timestamps: false });
export const InventoryOperationRequest = sequelize.define('InventoryOperationRequest', {
  operation: { type: DataTypes.STRING(32), primaryKey: true },
  idempotencyKey: { type: DataTypes.UUID, primaryKey: true, field: 'idempotency_key' },
  requestHash: { type: DataTypes.CHAR(64), allowNull: false, field: 'request_hash' },
  entityId: { type: DataTypes.UUID, allowNull: true, field: 'entity_id' }
}, { tableName: 'inventory_operation_requests', underscored: true, timestamps: true, updatedAt: false });
export const PosLayaway = sequelize.define('PosLayaway', {
  id: { type: DataTypes.UUID, primaryKey: true },
  customerId: { type: DataTypes.UUID, allowNull: false, field: 'customer_id' },
  locationId: { type: DataTypes.UUID, allowNull: false, field: 'location_id' },
  totalAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'total_amount' },
  paidAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: '0', field: 'paid_amount' },
  status: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'active' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'pos_layaways', underscored: true, timestamps: true });
export const MarketplacePayoutRow = sequelize.define('MarketplacePayoutRow', {
  id: { type: DataTypes.UUID, primaryKey: true },
  importId: { type: DataTypes.UUID, allowNull: false, field: 'import_id' },
  channel: { type: DataTypes.STRING(24), allowNull: false },
  storeKey: { type: DataTypes.STRING(120), allowNull: false, defaultValue: 'default', field: 'store_key' },
  providerPayoutId: { type: DataTypes.STRING(180), allowNull: false, field: 'provider_payout_id' },
  externalOrderId: { type: DataTypes.STRING(180), allowNull: false, field: 'external_order_id' },
  localSaleId: { type: DataTypes.UUID, allowNull: true, field: 'local_sale_id' },
  grossAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'gross_amount' },
  commissionAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: '0', field: 'commission_amount' },
  shippingAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: '0', field: 'shipping_amount' },
  otherFeeAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: '0', field: 'other_fee_amount' },
  netAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'net_amount' },
  currency: { type: DataTypes.CHAR(3), allowNull: false, defaultValue: 'IDR' },
  settledAt: { type: DataTypes.DATE, allowNull: true, field: 'settled_at' },
  matchStatus: { type: DataTypes.STRING(16), allowNull: false, field: 'match_status' },
  expectedAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'expected_amount' },
  varianceAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'variance_amount' },
  rawData: { type: DataTypes.JSONB, allowNull: false, defaultValue: {}, field: 'raw_data' }
}, { tableName: 'marketplace_payout_rows', underscored: true, timestamps: true, updatedAt: false });

export const BranchFeatureFlag = sequelize.define('BranchFeatureFlag', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  featureKey: { type: DataTypes.STRING(100), allowNull: false, field: 'feature_key' },
  enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  rolloutPercent: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 100, field: 'rollout_percent' },
  notes: { type: DataTypes.STRING(500), allowNull: true },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'branch_feature_flags', underscored: true, timestamps: true });
export const CustomFieldValue = sequelize.define('CustomFieldValue', {
  fieldId: { type: DataTypes.UUID, primaryKey: true, field: 'field_id' },
  recordId: { type: DataTypes.UUID, primaryKey: true, field: 'record_id' },
  value: { type: DataTypes.JSONB, allowNull: false },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'custom_field_values', underscored: true, timestamps: true });
export const SchemaMigration = sequelize.define('SchemaMigration', {
  id: { type: DataTypes.STRING(100), primaryKey: true },
  appliedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'applied_at' }
}, { tableName: 'schema_migrations', underscored: true, timestamps: false });
export const PosSalesTarget = sequelize.define('PosSalesTarget', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  targetDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'target_date' },
  hourOfDay: { type: DataTypes.SMALLINT, allowNull: false, field: 'hour_of_day' },
  targetAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'target_amount' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'pos_sales_targets', underscored: true, timestamps: true });
export const PosCommissionRule = sequelize.define('PosCommissionRule', {
  id: { type: DataTypes.UUID, primaryKey: true },
  name: { type: DataTypes.STRING(120), allowNull: false },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' },
  ratePercent: { type: DataTypes.DECIMAL(7, 4), allowNull: false, field: 'rate_percent' },
  effectiveFrom: { type: DataTypes.DATEONLY, allowNull: false, field: 'effective_from' },
  effectiveTo: { type: DataTypes.DATEONLY, allowNull: true, field: 'effective_to' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'pos_commission_rules', underscored: true, timestamps: true });
export const PosCommissionCredit = sequelize.define('PosCommissionCredit', {
  id: { type: DataTypes.UUID, primaryKey: true },
  ruleId: { type: DataTypes.UUID, allowNull: false, field: 'rule_id' },
  saleId: { type: DataTypes.UUID, allowNull: false, field: 'sale_id' },
  userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
  saleAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'sale_amount' },
  sharePercent: { type: DataTypes.DECIMAL(7, 4), allowNull: false, field: 'share_percent' },
  commissionAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'commission_amount' },
  calculatedBy: { type: DataTypes.UUID, allowNull: true, field: 'calculated_by' },
  calculatedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'calculated_at' }
}, { tableName: 'pos_commission_credits', underscored: true, timestamps: false });
export const PosRegisterLogbook = sequelize.define('PosRegisterLogbook', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  registerId: { type: DataTypes.UUID, allowNull: true, field: 'register_id' },
  entryType: { type: DataTypes.STRING(40), allowNull: false, field: 'entry_type' },
  severity: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'normal' },
  note: { type: DataTypes.STRING(2000), allowNull: false },
  reference: { type: DataTypes.STRING(160), allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'pos_register_logbook', underscored: true, timestamps: true, updatedAt: false });
export const PosSupervisorReviewTask = sequelize.define('PosSupervisorReviewTask', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  taskType: { type: DataTypes.STRING(40), allowNull: false, field: 'task_type' },
  title: { type: DataTypes.STRING(160), allowNull: false },
  details: { type: DataTypes.TEXT, allowNull: true },
  subjectUserId: { type: DataTypes.UUID, allowNull: true, field: 'subject_user_id' },
  assignedTo: { type: DataTypes.UUID, allowNull: true, field: 'assigned_to' },
  dueAt: { type: DataTypes.DATE, allowNull: true, field: 'due_at' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'open' },
  decisionNote: { type: DataTypes.STRING(1000), allowNull: true, field: 'decision_note' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' },
  decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' }
}, { tableName: 'pos_supervisor_review_tasks', underscored: true, timestamps: true });
export const PosCashierCoaching = sequelize.define('PosCashierCoaching', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  cashierId: { type: DataTypes.UUID, allowNull: false, field: 'cashier_id' },
  authorId: { type: DataTypes.UUID, allowNull: false, field: 'author_id' },
  subject: { type: DataTypes.STRING(160), allowNull: false },
  privateNote: { type: DataTypes.TEXT, allowNull: false, field: 'private_note' },
  followUpAt: { type: DataTypes.DATE, allowNull: true, field: 'follow_up_at' }
}, { tableName: 'pos_cashier_coaching', underscored: true, timestamps: true });
export const PosStoreProcedureTemplate = sequelize.define('PosStoreProcedureTemplate', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' },
  code: { type: DataTypes.STRING(40), allowNull: false },
  title: { type: DataTypes.STRING(160), allowNull: false },
  category: { type: DataTypes.STRING(40), allowNull: false },
  steps: { type: DataTypes.JSONB, allowNull: false },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'pos_store_procedure_templates', underscored: true, timestamps: true });
export const PosCheckoutComplianceAudit = sequelize.define('PosCheckoutComplianceAudit', {
  id: { type: DataTypes.UUID, primaryKey: true },
  saleId: { type: DataTypes.UUID, allowNull: false, field: 'sale_id' },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  samplingRate: { type: DataTypes.DECIMAL(5, 4), allowNull: false, field: 'sampling_rate' },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'pending' },
  checklist: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  findings: { type: DataTypes.STRING(2000), allowNull: true },
  sampledBy: { type: DataTypes.UUID, allowNull: true, field: 'sampled_by' },
  reviewedBy: { type: DataTypes.UUID, allowNull: true, field: 'reviewed_by' },
  sampledAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'sampled_at' },
  reviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'reviewed_at' }
}, { tableName: 'pos_checkout_compliance_audits', underscored: true, timestamps: false });
export const PosCashierReviewSchedule = sequelize.define('PosCashierReviewSchedule', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  cashierId: { type: DataTypes.UUID, allowNull: false, field: 'cashier_id' },
  reviewerId: { type: DataTypes.UUID, allowNull: false, field: 'reviewer_id' },
  reviewDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'review_date' },
  reviewType: { type: DataTypes.STRING(40), allowNull: false, defaultValue: 'routine', field: 'review_type' },
  notes: { type: DataTypes.STRING(1000), allowNull: true },
  status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'scheduled' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'pos_cashier_review_schedules', underscored: true, timestamps: true });
export const PosShiftChecklistTemplate = sequelize.define('PosShiftChecklistTemplate', {
  id: { type: DataTypes.UUID, primaryKey: true },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' },
  phase: { type: DataTypes.STRING(8), allowNull: false },
  code: { type: DataTypes.STRING(40), allowNull: false },
  title: { type: DataTypes.STRING(160), allowNull: false },
  version: { type: DataTypes.INTEGER, allowNull: false },
  items: { type: DataTypes.JSONB, allowNull: false },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  effectiveFrom: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'effective_from' },
  effectiveTo: { type: DataTypes.DATE, allowNull: true, field: 'effective_to' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'pos_shift_checklist_templates', underscored: true, timestamps: true, updatedAt: false });
export const PosShiftChecklistCompletion = sequelize.define('PosShiftChecklistCompletion', {
  id: { type: DataTypes.UUID, primaryKey: true },
  shiftId: { type: DataTypes.UUID, allowNull: false, field: 'shift_id' },
  branchId: { type: DataTypes.UUID, allowNull: false, field: 'branch_id' },
  templateId: { type: DataTypes.UUID, allowNull: false, field: 'template_id' },
  templateVersion: { type: DataTypes.INTEGER, allowNull: false, field: 'template_version' },
  phase: { type: DataTypes.STRING(8), allowNull: false },
  itemKey: { type: DataTypes.STRING(80), allowNull: false, field: 'item_key' },
  itemLabel: { type: DataTypes.STRING(240), allowNull: false, field: 'item_label' },
  isRequired: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_required' },
  isCompleted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_completed' },
  note: { type: DataTypes.STRING(1000), allowNull: true },
  recordedBy: { type: DataTypes.UUID, allowNull: false, field: 'recorded_by' },
  completedBy: { type: DataTypes.UUID, allowNull: true, field: 'completed_by' },
  recordedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'recorded_at' },
  completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' }
}, { tableName: 'pos_shift_checklist_completions', underscored: true, timestamps: false });
export const PosTrainingPermissionGate = sequelize.define('PosTrainingPermissionGate', {
  permissionKey: { type: DataTypes.STRING(120), primaryKey: true, field: 'permission_key' },
  trainingKey: { type: DataTypes.STRING(80), allowNull: false, field: 'training_key' },
  title: { type: DataTypes.STRING(160), allowNull: false },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'pos_training_permission_gates', underscored: true, timestamps: true });
export const PosTrainingCompletion = sequelize.define('PosTrainingCompletion', {
  id: { type: DataTypes.UUID, primaryKey: true },
  userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
  trainingKey: { type: DataTypes.STRING(80), allowNull: false, field: 'training_key' },
  completedBy: { type: DataTypes.UUID, allowNull: true, field: 'completed_by' },
  completedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'completed_at' },
  expiresAt: { type: DataTypes.DATE, allowNull: true, field: 'expires_at' },
  note: { type: DataTypes.STRING(500), allowNull: true }
}, { tableName: 'pos_training_completions', underscored: true, timestamps: false });
export const PosProductivityAuditEvent = sequelize.define('PosProductivityAuditEvent', {
  id: { type: DataTypes.UUID, primaryKey: true },
  actorId: { type: DataTypes.UUID, allowNull: true, field: 'actor_id' },
  action: { type: DataTypes.STRING(12), allowNull: false },
  endpoint: { type: DataTypes.STRING(180), allowNull: false },
  statusCode: { type: DataTypes.SMALLINT, allowNull: false, field: 'status_code' },
  ipAddress: { type: DataTypes.INET, allowNull: true, field: 'ip_address' }
}, { tableName: 'pos_productivity_audit_events', underscored: true, timestamps: true, updatedAt: false });

export const PosServiceInstructionTemplate = sequelize.define('PosServiceInstructionTemplate', {
  id: { type: DataTypes.UUID, primaryKey: true },
  code: { type: DataTypes.STRING(40), allowNull: false },
  name: { type: DataTypes.STRING(160), allowNull: false },
  description: { type: DataTypes.STRING(1000), allowNull: true },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'pos_service_instruction_templates', underscored: true, timestamps: true });
export const PosServiceTicket = sequelize.define('PosServiceTicket', {
  id: { type: DataTypes.UUID, primaryKey: true },
  ticketNumber: { type: DataTypes.STRING(40), allowNull: false, field: 'ticket_number' },
  customerId: { type: DataTypes.UUID, allowNull: true, field: 'customer_id' },
  productId: { type: DataTypes.UUID, allowNull: true, field: 'product_id' },
  serialNumber: { type: DataTypes.STRING(120), allowNull: true, field: 'serial_number' },
  title: { type: DataTypes.STRING(180), allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: true },
  status: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'open' },
  scheduledDueAt: { type: DataTypes.DATE, allowNull: true, field: 'scheduled_due_at' },
  delayReason: { type: DataTypes.STRING(500), allowNull: true, field: 'delay_reason' },
  estimatedCost: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: '0', field: 'estimated_cost' },
  actualCost: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: '0', field: 'actual_cost' },
  customerConfiguration: { type: DataTypes.JSONB, allowNull: false, defaultValue: {}, field: 'customer_configuration' },
  configurationApprovalRequired: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'configuration_approval_required' },
  configurationApprovalStatus: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'not_required', field: 'configuration_approval_status' },
  configurationApprovedBy: { type: DataTypes.UUID, allowNull: true, field: 'configuration_approved_by' },
  configurationApprovedAt: { type: DataTypes.DATE, allowNull: true, field: 'configuration_approved_at' },
  configurationDecisionNote: { type: DataTypes.STRING(1000), allowNull: true, field: 'configuration_decision_note' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  instructionTemplateId: { type: DataTypes.UUID, allowNull: true, field: 'instruction_template_id' },
  branchId: { type: DataTypes.UUID, allowNull: true, field: 'branch_id' }
}, { tableName: 'pos_service_tickets', underscored: true, timestamps: true });
export const PosRental = sequelize.define('PosRental', {
  id: { type: DataTypes.UUID, primaryKey: true },
  customerId: { type: DataTypes.UUID, allowNull: false, field: 'customer_id' },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  locationId: { type: DataTypes.UUID, allowNull: false, field: 'location_id' },
  quantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false },
  depositAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'deposit_amount' },
  dueAt: { type: DataTypes.DATE, allowNull: false, field: 'due_at' },
  conditionBefore: { type: DataTypes.JSONB, allowNull: false, field: 'condition_before' },
  conditionAfter: { type: DataTypes.JSONB, allowNull: true, field: 'condition_after' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'rented' },
  returnNote: { type: DataTypes.STRING(500), allowNull: true, field: 'return_note' },
  checkedOutBy: { type: DataTypes.UUID, allowNull: true, field: 'checked_out_by' },
  returnedBy: { type: DataTypes.UUID, allowNull: true, field: 'returned_by' },
  checkedOutAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'checked_out_at' },
  returnedAt: { type: DataTypes.DATE, allowNull: true, field: 'returned_at' }
}, { tableName: 'pos_rentals', underscored: true, timestamps: false });
export const PosSpecialOrder = sequelize.define('PosSpecialOrder', {
  id: { type: DataTypes.UUID, primaryKey: true },
  customerId: { type: DataTypes.UUID, allowNull: true, field: 'customer_id' },
  productId: { type: DataTypes.UUID, allowNull: false, field: 'product_id' },
  vendorId: { type: DataTypes.UUID, allowNull: false, field: 'vendor_id' },
  quantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false },
  quotedPrice: { type: DataTypes.DECIMAL(14, 2), allowNull: true, field: 'quoted_price' },
  expectedAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'expected_at' },
  status: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'requested' },
  notes: { type: DataTypes.STRING(1000), allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'pos_special_orders', underscored: true, timestamps: true });
export const SalePublicTrackingLink = sequelize.define('SalePublicTrackingLink', {
  id: { type: DataTypes.UUID, primaryKey: true },
  saleId: { type: DataTypes.UUID, allowNull: false, field: 'sale_id' },
  tokenHash: { type: DataTypes.CHAR(64), allowNull: false, field: 'token_hash' },
  expiresAt: { type: DataTypes.DATE, allowNull: false, field: 'expires_at' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'sale_public_tracking_links', underscored: true, timestamps: true, updatedAt: false });
export const PurchaseRfqQuote = sequelize.define('PurchaseRfqQuote', {
  id: { type: DataTypes.UUID, primaryKey: true },
  requisitionId: { type: DataTypes.UUID, allowNull: false, field: 'requisition_id' },
  vendorId: { type: DataTypes.UUID, allowNull: false, field: 'vendor_id' },
  quoteReference: { type: DataTypes.STRING(120), allowNull: false, field: 'quote_reference' },
  quotedAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'quoted_amount' },
  validUntil: { type: DataTypes.DATEONLY, allowNull: true, field: 'valid_until' },
  notes: { type: DataTypes.STRING(1000), allowNull: true },
  attachmentUrl: { type: DataTypes.STRING(1000), allowNull: true, field: 'attachment_url' },
  recordedBy: { type: DataTypes.UUID, allowNull: false, field: 'recorded_by' }
}, { tableName: 'purchase_rfq_quotes', underscored: true, timestamps: true, updatedAt: false });

export const PosSaleInternalNote = sequelize.define('PosSaleInternalNote', {
  id: { type: DataTypes.UUID, primaryKey: true },
  saleId: { type: DataTypes.UUID, allowNull: false, field: 'sale_id' },
  note: { type: DataTypes.STRING(2000), allowNull: false },
  createdBy: { type: DataTypes.UUID, allowNull: false, field: 'created_by' }
}, { tableName: 'pos_sale_internal_notes', underscored: true, timestamps: true, updatedAt: false });
export const SupportTicketRead = sequelize.define('SupportTicketRead', {
  ticketId: { type: DataTypes.UUID, primaryKey: true, field: 'ticket_id' },
  userId: { type: DataTypes.UUID, primaryKey: true, field: 'user_id' },
  lastReadAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'last_read_at' }
}, { tableName: 'support_ticket_reads', underscored: true, timestamps: false });
export const SupportTicketEvent = sequelize.define('SupportTicketEvent', {
  id: { type: DataTypes.UUID, primaryKey: true },
  ticketId: { type: DataTypes.UUID, allowNull: false, field: 'ticket_id' },
  actorId: { type: DataTypes.UUID, allowNull: true, field: 'actor_id' },
  eventType: { type: DataTypes.STRING(32), allowNull: false, field: 'event_type' },
  details: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} }
}, { tableName: 'support_ticket_events', underscored: true, timestamps: true, updatedAt: false });

// Associations used by repositories whose raw SQL joins were rewritten as model includes.
PosLayawaySchedule.belongsTo(PosLayaway, { foreignKey: 'layawayId', as: 'layaway' });
PosLayaway.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
BranchDailyClosure.belongsTo(StoreBranch, { foreignKey: 'branchId', as: 'branch' });
InventorySerial.belongsTo(InventoryLot, { foreignKey: 'lotId', as: 'lot' });
MarketplaceSkuMapping.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
BranchFeatureFlag.belongsTo(StoreBranch, { foreignKey: 'branchId', as: 'branch' });
CustomFieldDefinition.hasMany(CustomFieldValue, { foreignKey: 'fieldId', as: 'values' });
FulfillmentPickupSlot.hasMany(FulfillmentOrder, { foreignKey: 'pickupSlotId', as: 'orders' });
Sale.hasOne(PosCheckoutComplianceAudit, { foreignKey: 'saleId', as: 'complianceAudit' });
PosRegister.belongsTo(StoreBranch, { foreignKey: 'branchId', as: 'branch' });
PurchaseRequisition.belongsTo(User, { foreignKey: 'requestedBy', as: 'requester' });
PurchaseRequisition.belongsTo(User, { foreignKey: 'reviewedBy', as: 'reviewer' });
PurchaseRequisitionLine.belongsTo(RawMaterial, { foreignKey: 'rawMaterialId', as: 'rawMaterial' });
PurchaseRfqQuote.belongsTo(Vendor, { foreignKey: 'vendorId', as: 'vendor' });
PosSaleInternalNote.belongsTo(User, { foreignKey: 'createdBy', as: 'author' });
SupportKnowledgeArticle.belongsTo(User, { foreignKey: 'authorId', as: 'author' });
SupportTicketMessage.belongsTo(User, { foreignKey: 'authorId', as: 'author' });
SupportTicketEvent.belongsTo(User, { foreignKey: 'actorId', as: 'actor' });
User.hasMany(SupportTicket, { foreignKey: 'requesterId', as: 'requestedTickets' });
HREmployeeWorkPattern.belongsTo(HRWorkPattern, { foreignKey: 'workPatternId', as: 'workPattern' });
HRLeaveCarryoverRule.belongsTo(HRLeavePolicy, { foreignKey: 'leavePolicyId', as: 'policy' });
HRCandidateAssessment.belongsTo(HREmployee, { foreignKey: 'interviewerEmployeeId', as: 'interviewer' });
HRInternalJobInterest.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HRInternalJobInterest.belongsTo(HRJobOpening, { foreignKey: 'openingId', as: 'opening' });
HRPerformanceGoal.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HRPerformanceGoal.belongsTo(HRPerformanceCycle, { foreignKey: 'cycleId', as: 'cycle' });
HRTemporaryAccessGrant.belongsTo(User, { foreignKey: 'userId', as: 'user' });
HRGovernanceRecord.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HRAttendanceAdjustmentRequest.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HRSafetyIncident.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HREmployeeHealthCheck.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HREmployeeCertification.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HRTrainingReimbursement.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HREmployeeAsset.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HRPayrollFinanceEntry.belongsTo(HRPayrollRun, { foreignKey: 'payrollRunId', as: 'run' });
HRPayrollLiabilitySettlement.belongsTo(HRPayrollRun, { foreignKey: 'payrollRunId', as: 'run' });
HRPayrollCorrection.belongsTo(HRPayrollRun, { foreignKey: 'payrollRunId', as: 'run' });
HRPayrollCorrection.belongsTo(User, { foreignKey: 'requestedBy', as: 'requester' });
HRPayrollCorrection.belongsTo(User, { foreignKey: 'decidedBy', as: 'decider' });
HRPayrollPeriodReopenRequest.belongsTo(User, { foreignKey: 'requestedBy', as: 'requester' });
HRPayrollPeriodReopenRequest.belongsTo(User, { foreignKey: 'decidedBy', as: 'decider' });
HREmployeeBenefit.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HREmployeeTaxDocument.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HRCompensationChangeRequest.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HRTravelAdvance.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HREmployeeLoan.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HREmployeeBenefit.belongsTo(HRBenefitPlan, { foreignKey: 'benefitPlanId', as: 'plan' });
HRBenefitInvoice.belongsTo(HRBenefitPlan, { foreignKey: 'benefitPlanId', as: 'plan' });
HREmployeePayoutAccount.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HRPayrollBankReconciliationLine.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HRPayrollRun.hasOne(HRPayrollFinanceEntry, { foreignKey: 'payrollRunId', as: 'financeEntry' });
HRShiftAssignment.belongsTo(StoreBranch, { foreignKey: 'branchId', as: 'branch' });
HRShiftStaffingRequirement.belongsTo(StoreBranch, { foreignKey: 'branchId', as: 'branch' });
HRShiftStaffingRequirement.belongsTo(HRShiftTemplate, { foreignKey: 'shiftId', as: 'shift' });
HREmployeeRecognition.belongsTo(HREmployee, { foreignKey: 'fromEmployeeId', as: 'sender' });
HREmployeeRecognition.belongsTo(HREmployee, { foreignKey: 'toEmployeeId', as: 'recipient' });
HREmployeeContract.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HREmployeeHistory.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HRProfileChangeRequest.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HRServiceRequest.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
BusinessRiskRegister.belongsTo(StoreBranch, { foreignKey: 'branchId', as: 'branch' });
BusinessRiskRegister.belongsTo(User, { foreignKey: 'ownerUserId', as: 'owner' });
BusinessRiskRegister.hasMany(BusinessRiskRegisterEvent, { foreignKey: 'riskId', as: 'events' });
BusinessRiskRegisterEvent.belongsTo(User, { foreignKey: 'changedBy', as: 'changedByUser' });
Product.hasOne(PosBranchProductStatus, { foreignKey: 'productId', as: 'branchStatus' });
Product.hasOne(PosDisplayStock, { foreignKey: 'productId', as: 'displayStock' });
Product.hasOne(PosProductReadiness, { foreignKey: 'productId', as: 'branchReadiness' });
PosDisplayStock.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
PosQualityHold.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
PosProductSubstitute.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
PosProductSubstitute.belongsTo(Product, { foreignKey: 'substituteProductId', as: 'substituteProduct' });
PosBlockedCheckoutEvent.belongsTo(StoreBranch, { foreignKey: 'branchId', as: 'branch' });
PosBlockedCheckoutEvent.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
PosBlockedCheckoutEvent.belongsTo(User, { foreignKey: 'attemptedBy', as: 'attemptedByUser' });
CustomerPrivacyRequest.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
SupportTicketMessage.belongsTo(SupportTicket, { foreignKey: 'ticketId', as: 'ticket' });
HRPositionCompetency.belongsTo(HRCompetency, { foreignKey: 'competencyId', as: 'competency' });
HRExpenseClaim.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HREmployeeCredential.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
AccountingJournalDraftLine.belongsTo(AccountingAccount, { foreignKey: 'accountId', as: 'account' });
InventoryLoss.belongsTo(InventoryLocation, { foreignKey: 'locationId', as: 'location' });
AccountingAssetDepreciation.belongsTo(AccountingAssetSchedule, { foreignKey: 'scheduleId', as: 'schedule' });
SaleItem.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
SaleItem.hasMany(SaleItem, { foreignKey: 'saleId', sourceKey: 'saleId', as: 'basketItems', constraints: false });
SaleExchange.belongsTo(Sale, { foreignKey: 'sourceSaleId', as: 'sourceSale' });
SaleExchange.belongsTo(Sale, { foreignKey: 'replacementSaleId', as: 'replacementSale' });
SaleExchange.belongsTo(SaleReturn, { foreignKey: 'saleReturnId', as: 'saleReturn' });
CustomerWishlist.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
CustomerStockSubscription.belongsTo(Product, { foreignKey: 'productId', as: 'product' });
Sale.hasOne(CustomerSaleSurvey, { foreignKey: 'saleId', as: 'survey' });
AccountingIntercompanyElimination.belongsTo(LegalEntity, { foreignKey: 'counterpartyEntityId', as: 'counterparty' });
AccountingIntercompanyElimination.belongsTo(AccountingAccount, { foreignKey: 'debitAccountId', as: 'debitAccount' });
AccountingIntercompanyElimination.belongsTo(AccountingAccount, { foreignKey: 'creditAccountId', as: 'creditAccount' });
AccountingBankReconciliation.belongsTo(AccountingAccount, { foreignKey: 'accountId', as: 'account' });
AccountingBankReconciliationLine.belongsTo(AccountingBankReconciliation, { foreignKey: 'reconciliationId', as: 'reconciliation' });
AccountingBankReconciliationLine.belongsTo(AccountingJournalLine, { foreignKey: 'journalLineId', as: 'journalLine' });
PosSaleHandoff.belongsTo(Sale, { foreignKey: 'saleId', as: 'sale' });
PosSaleHandoff.belongsTo(CashierShift, { foreignKey: 'fromShiftId', as: 'fromShift' });
PosSaleHandoff.belongsTo(CashierShift, { foreignKey: 'toShiftId', as: 'toShift' });
PosSaleHandoff.belongsTo(User, { foreignKey: 'transferredBy', as: 'transferrer' });
PosSaleHandoff.belongsTo(User, { foreignKey: 'decidedBy', as: 'decider' });
SupplierStatementReconciliation.belongsTo(Vendor, { foreignKey: 'vendorId', as: 'vendor' });
HRShiftSwapRequest.belongsTo(HREmployee, { foreignKey: 'requesterEmployeeId', as: 'requester' });
HRShiftSwapRequest.belongsTo(HRShiftAssignment, { foreignKey: 'requesterAssignmentId', as: 'requesterAssignment' });
HRShiftSwapRequest.belongsTo(HRShiftAssignment, { foreignKey: 'targetAssignmentId', as: 'targetAssignment' });
HRPayoutAccountChangeRequest.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
RawMaterial.hasMany(InventoryBalance, { foreignKey: 'rawMaterialId', as: 'inventoryBalances' });
HRRecruitmentOffer.belongsTo(HRCandidate, { foreignKey: 'candidateId', as: 'candidate' });
HRRecruitmentOffer.belongsTo(HRRecruitmentOfferTemplate, { foreignKey: 'templateId', as: 'template' });
HRRecruitmentOffer.belongsTo(User, { foreignKey: 'requestedBy', as: 'requester' });
HRRecruitmentOffer.belongsTo(User, { foreignKey: 'decidedBy', as: 'decider' });
HRPerformanceCalibration.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HRPerformanceCalibration.belongsTo(User, { foreignKey: 'calibratedBy', as: 'calibrator' });
