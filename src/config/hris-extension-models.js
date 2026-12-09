import { DataTypes } from 'sequelize';
import { sequelize } from './database.js';
import { HREmployee } from './models.js';

export const HROrgUnit = sequelize.define('HROrgUnit', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  code: { type: DataTypes.STRING(40), allowNull: false, unique: true },
  name: { type: DataTypes.STRING(120), allowNull: false },
  parentId: { type: DataTypes.UUID, allowNull: true, field: 'parent_id' },
  managerEmployeeId: { type: DataTypes.UUID, allowNull: true, field: 'manager_employee_id' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'hr_org_units', underscored: true, timestamps: true });

export const HRPosition = sequelize.define('HRPosition', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  code: { type: DataTypes.STRING(40), allowNull: false, unique: true },
  title: { type: DataTypes.STRING(120), allowNull: false },
  grade: { type: DataTypes.STRING(40), allowNull: true },
  description: { type: DataTypes.STRING(1000), allowNull: true },
  jobLevelId: { type: DataTypes.UUID, allowNull: true, field: 'job_level_id' },
  jobFamilyId: { type: DataTypes.UUID, allowNull: true, field: 'job_family_id' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'hr_positions', underscored: true, timestamps: true });

export const HREmployeeAssignment = sequelize.define('HREmployeeAssignment', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  orgUnitId: { type: DataTypes.UUID, allowNull: false, field: 'org_unit_id' },
  positionId: { type: DataTypes.UUID, allowNull: false, field: 'position_id' },
  managerEmployeeId: { type: DataTypes.UUID, allowNull: true, field: 'manager_employee_id' },
  matrixManagerEmployeeId: { type: DataTypes.UUID, allowNull: true, field: 'matrix_manager_employee_id' },
  effectiveFrom: { type: DataTypes.DATEONLY, allowNull: false, field: 'effective_from' },
  effectiveTo: { type: DataTypes.DATEONLY, allowNull: true, field: 'effective_to' },
  assignedBy: { type: DataTypes.UUID, allowNull: true, field: 'assigned_by' }
}, { tableName: 'hr_employee_assignments', underscored: true, timestamps: true, updatedAt: false });

export const HRExpenseClaim = sequelize.define('HRExpenseClaim', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  category: { type: DataTypes.STRING(80), allowNull: false },
  amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  expenseDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'expense_date' },
  description: { type: DataTypes.STRING(1000), allowNull: false },
  receiptStorageKey: { type: DataTypes.STRING(500), allowNull: true, field: 'receipt_storage_key' },
  branchCode: { type: DataTypes.STRING(80), allowNull: true, field: 'branch_code' },
  costCenterCode: { type: DataTypes.STRING(80), allowNull: true, field: 'cost_center_code' },
  projectCode: { type: DataTypes.STRING(80), allowNull: true, field: 'project_code' },
  duplicateFingerprint: { type: DataTypes.STRING(64), allowNull: true, field: 'duplicate_fingerprint' },
  paymentReference: { type: DataTypes.STRING(160), allowNull: true, field: 'payment_reference' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  decidedBy: { type: DataTypes.UUID, allowNull: true, field: 'decided_by' },
  decisionNote: { type: DataTypes.STRING(500), allowNull: true, field: 'decision_note' },
  decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' },
  paidAt: { type: DataTypes.DATE, allowNull: true, field: 'paid_at' }
}, { tableName: 'hr_expense_claims', underscored: true, timestamps: true });

export const HRKpiTemplate = sequelize.define('HRKpiTemplate', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  name: { type: DataTypes.STRING(120), allowNull: false },
  department: { type: DataTypes.STRING(100), allowNull: true },
  jobTitle: { type: DataTypes.STRING(120), allowNull: true, field: 'job_title' },
  metrics: { type: DataTypes.JSONB, allowNull: false },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_kpi_templates', underscored: true, timestamps: true });

export const HRDevelopmentPlan = sequelize.define('HRDevelopmentPlan', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  title: { type: DataTypes.STRING(160), allowNull: false },
  objective: { type: DataTypes.STRING(1000), allowNull: false },
  action: { type: DataTypes.STRING(2000), allowNull: false },
  dueDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'due_date' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'planned' },
  managerNote: { type: DataTypes.STRING(1000), allowNull: true, field: 'manager_note' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_development_plans', underscored: true, timestamps: true });

export const HREmployeePayrollComponent = sequelize.define('HREmployeePayrollComponent', {
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
  name: { type: DataTypes.STRING(120), allowNull: false },
  componentType: { type: DataTypes.STRING(20), allowNull: false, field: 'component_type' },
  amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  taxable: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  includedInBpjsBase: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'included_in_bpjs_base' },
  effectiveFrom: { type: DataTypes.DATEONLY, allowNull: false, field: 'effective_from' },
  effectiveTo: { type: DataTypes.DATEONLY, allowNull: true, field: 'effective_to' },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' }
}, { tableName: 'hr_employee_payroll_components', underscored: true, timestamps: true });

export const HREmployeePayoutAccount = sequelize.define('HREmployeePayoutAccount', {
  employeeId: { type: DataTypes.UUID, primaryKey: true, field: 'employee_id' },
  bankName: { type: DataTypes.STRING(120), allowNull: false, field: 'bank_name' },
  accountHolder: { type: DataTypes.STRING(160), allowNull: false, field: 'account_holder' },
  encryptedAccountNumber: { type: DataTypes.TEXT, allowNull: false, field: 'encrypted_account_number' },
  encryptionIv: { type: DataTypes.STRING(32), allowNull: false, field: 'encryption_iv' },
  encryptionTag: { type: DataTypes.STRING(32), allowNull: false, field: 'encryption_tag' },
  accountFingerprint: { type: DataTypes.STRING(64), allowNull: true, field: 'account_fingerprint' },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' }
}, { tableName: 'hr_employee_payout_accounts', underscored: true, timestamps: true });

HROrgUnit.belongsTo(HROrgUnit, { foreignKey: 'parentId', as: 'parent' });
HROrgUnit.belongsTo(HREmployee, { foreignKey: 'managerEmployeeId', as: 'manager' });
HREmployeeAssignment.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HREmployeeAssignment.belongsTo(HROrgUnit, { foreignKey: 'orgUnitId', as: 'orgUnit' });
HREmployeeAssignment.belongsTo(HRPosition, { foreignKey: 'positionId', as: 'position' });
HREmployeeAssignment.belongsTo(HREmployee, { foreignKey: 'managerEmployeeId', as: 'manager' });
HRExpenseClaim.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HRDevelopmentPlan.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HREmployeePayrollComponent.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HREmployeePayoutAccount.belongsTo(HREmployee, { foreignKey: 'employeeId', as: 'employee' });
HREmployee.hasMany(HRExpenseClaim, { foreignKey: 'employeeId', as: 'expenseClaims' });
HREmployee.hasMany(HRDevelopmentPlan, { foreignKey: 'employeeId', as: 'developmentPlans' });
HREmployee.hasMany(HREmployeeAssignment, { foreignKey: 'employeeId', as: 'assignments' });
HREmployee.hasMany(HREmployeePayrollComponent, { foreignKey: 'employeeId', as: 'payrollComponents' });
HREmployee.hasOne(HREmployeePayoutAccount, { foreignKey: 'employeeId', as: 'payoutAccount' });
