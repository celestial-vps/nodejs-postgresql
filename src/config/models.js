import { DataTypes } from 'sequelize';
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
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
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
  branchId: { type: DataTypes.UUID, primaryKey: true, field: 'branch_id' }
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
  salePrice: { type: DataTypes.DECIMAL(10, 2), allowNull: false, field: 'sale_price' },
  costPrice: { type: DataTypes.DECIMAL(10, 2), allowNull: false, field: 'cost_price' },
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
  unitCost: { type: DataTypes.DECIMAL(10, 2), allowNull: false, field: 'unit_cost' },
  trackingMode: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'none', field: 'tracking_mode' },
  storageLocation: { type: DataTypes.STRING(160), allowNull: true, field: 'storage_location' },
  preferredVendorId: { type: DataTypes.UUID, allowNull: true, field: 'preferred_vendor_id' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'raw_materials', underscored: true, timestamps: true });

export const SupplierCostChangeRequest = sequelize.define('SupplierCostChangeRequest', {
  id: { type: DataTypes.UUID, primaryKey: true },
  rawMaterialId: { type: DataTypes.UUID, allowNull: false, field: 'raw_material_id' },
  vendorId: { type: DataTypes.UUID, allowNull: false, field: 'vendor_id' },
  currentUnitCost: { type: DataTypes.DECIMAL(10, 2), allowNull: false, field: 'current_unit_cost' },
  proposedUnitCost: { type: DataTypes.DECIMAL(10, 2), allowNull: false, field: 'proposed_unit_cost' },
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
  unitCost: { type: DataTypes.DECIMAL(10, 2), allowNull: false, field: 'unit_cost' },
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
  receivedBy: { type: DataTypes.UUID, allowNull: true, field: 'received_by' }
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
  unitCost: { type: DataTypes.DECIMAL(10, 2), allowNull: false, field: 'unit_cost' },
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
  purchaseCost: { type: DataTypes.DECIMAL(10, 2), allowNull: false, field: 'purchase_cost' },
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
  subtotal: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  discountType: { type: DataTypes.ENUM('percent', 'amount'), allowNull: false, field: 'discount_type' },
  discountValue: { type: DataTypes.DECIMAL(10, 2), allowNull: false, field: 'discount_value' },
  discountAmount: { type: DataTypes.DECIMAL(10, 2), allowNull: false, field: 'discount_amount' },
  taxRate: { type: DataTypes.DECIMAL(5, 2), allowNull: false, field: 'tax_rate' },
  taxAmount: { type: DataTypes.DECIMAL(10, 2), allowNull: false, field: 'tax_amount' },
  tipAmount: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0, field: 'tip_amount' },
  shippingAmount: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0, field: 'shipping_amount' },
  paymentMethod: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'cash', field: 'payment_method' },
  paymentBreakdown: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'payment_breakdown' },
  splitBillGroupId: { type: DataTypes.UUID, allowNull: true, field: 'split_bill_group_id' },
  splitBillLabel: { type: DataTypes.STRING(80), allowNull: true, field: 'split_bill_label' },
  total: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  amountPaid: { type: DataTypes.DECIMAL(10, 2), allowNull: false, field: 'amount_paid' },
  changeDue: { type: DataTypes.DECIMAL(10, 2), allowNull: false, field: 'change_due' },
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
  value: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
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
  offerValue: { type: DataTypes.DECIMAL(10, 2), allowNull: false, field: 'offer_value' },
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
  currencyPerPoint: { type: DataTypes.DECIMAL(10, 2), allowNull: false, field: 'currency_per_point' },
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
  unitPrice: { type: DataTypes.DECIMAL(10, 2), allowNull: false, field: 'unit_price' },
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
  defaultWarehouseId: { type: DataTypes.UUID, allowNull: false, field: 'default_warehouse_id' }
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
  averageCost: { type: DataTypes.DECIMAL(14, 4), allowNull: false, defaultValue: 0, field: 'average_cost' }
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
  isOnHold: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_on_hold' }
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
  isOnHold: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_on_hold' }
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
  qcAt: { type: DataTypes.DATE, allowNull: true, field: 'qc_at' }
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
  unitPrice: { type: DataTypes.DECIMAL(10, 2), allowNull: false, field: 'unit_price' },
  costPrice: { type: DataTypes.DECIMAL(10, 2), allowNull: false, field: 'cost_price' },
  quantity: { type: DataTypes.INTEGER, allowNull: false },
  lineTotal: { type: DataTypes.DECIMAL(10, 2), allowNull: false, field: 'line_total' }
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
  costAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, field: 'cost_amount' }
}, { tableName: 'sale_return_lines', underscored: true, timestamps: false });

export const OutboxEvent = sequelize.define('OutboxEvent', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  aggregateId: { type: DataTypes.UUID, allowNull: false, field: 'aggregate_id' },
  eventType: { type: DataTypes.STRING(100), allowNull: false, field: 'event_type' },
  payload: { type: DataTypes.JSONB, allowNull: false },
  attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  nextAttemptAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'next_attempt_at' },
  publishedAt: { type: DataTypes.DATE, allowNull: true, field: 'published_at' }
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
  annualLeaveDays: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 12, field: 'annual_leave_days' }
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
  notes: { type: DataTypes.STRING(500), allowNull: true }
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
  hiredAt: { type: DataTypes.DATE, allowNull: true, field: 'hired_at' }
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
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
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
AccountingOpenItem.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
AccountingOpenItem.belongsTo(Vendor, { foreignKey: 'vendorId', as: 'vendor' });
AccountingOpenItem.hasMany(AccountingOpenItemPayment, { foreignKey: 'openItemId', as: 'payments' });
AccountingOpenItem.hasMany(AccountingReceivableFollowUp, { foreignKey: 'openItemId', as: 'followUps' });
AccountingReceivableFollowUp.belongsTo(AccountingOpenItem, { foreignKey: 'openItemId', as: 'openItem' });
AccountingOpenItemPayment.belongsTo(AccountingJournal, { foreignKey: 'journalId', as: 'journal' });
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
