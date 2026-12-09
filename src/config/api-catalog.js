export const apiCatalog = {
  openapi: '3.1.0',
  info: {
    title: 'Retail POS API Catalog',
    version: '1.0.0',
    description: 'Endpoint, permission, and request examples for POS registers, customer engagement, supplier finance, platform governance, and HR workforce planning.'
  },
  servers: [{ url: '/api/v1' }],
  security: [{ bearerAuth: [] }],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      SupplierStatementLine: {
        type: 'object', required: ['invoiceReference', 'amount'],
        properties: { invoiceReference: { type: 'string', maxLength: 120 }, amount: { type: 'number', exclusiveMinimum: 0 } }
      },
      SupplierStatement: {
        type: 'object', required: ['vendorId', 'statementReference', 'statementDate', 'lines'],
        properties: {
          vendorId: { type: 'string', format: 'uuid' }, statementReference: { type: 'string', maxLength: 120 },
          statementDate: { type: 'string', format: 'date' }, lines: { type: 'array', minItems: 1, items: { $ref: '#/components/schemas/SupplierStatementLine' } }
        }
      },
      FeatureFlag: {
        type: 'object', required: ['branchId', 'featureKey', 'enabled'],
        properties: {
          branchId: { type: 'string', format: 'uuid' }, featureKey: { type: 'string', pattern: '^[a-z][a-z0-9_.-]{1,99}$' },
          enabled: { type: 'boolean' }, rolloutPercent: { type: 'integer', minimum: 0, maximum: 100 }, notes: { type: 'string', maxLength: 500 }
        }
      }
    }
  },
  paths: {
    '/pos/registers': {
      get: { summary: 'List active registers in branches accessible to the authenticated cashier, or all registers in the admin scope', 'x-permissions': ['admin', 'cashier', 'kasir', 'salesman'], responses: { 200: { description: 'Physical POS registers' } } },
      post: { summary: 'Create a physical POS register for an active branch', 'x-permissions': ['admin'], requestBody: { required: true, content: { 'application/json': { example: { branchId: 'e3600000-0000-4000-8000-000000000001', code: 'COUNTER-01', name: 'Kasir Utama', metadata: { terminal: 'front' } } } } }, responses: { 201: { description: 'Created register' } } }
    },
    '/pos/registers/{id}': {
      patch: { summary: 'Update register branch, code, name, or metadata', 'x-permissions': ['admin'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: { required: true, content: { 'application/json': { example: { name: 'Kasir Utama - Rev 2' } } } }, responses: { 200: { description: 'Updated register' } } }
    },
    '/pos/registers/{id}/deactivate': {
      post: { summary: 'Deactivate a physical POS register', 'x-permissions': ['admin'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Deactivated register' } } }
    },
    '/pos/registers/{id}/preferences': {
      get: { summary: 'Read the authenticated user preferences for a selected register', 'x-permissions': ['admin', 'cashier', 'kasir', 'salesman'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Register preferences' } } },
      put: { summary: 'Replace the authenticated user preferences for a selected register', 'x-permissions': ['admin', 'cashier', 'kasir', 'salesman'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: { required: true, content: { 'application/json': { example: { preferences: { compactMode: true, defaultCategoryId: 'b32c2029-d2d3-4419-a9fb-f759b4320b4a' } } } } }, responses: { 200: { description: 'Saved register preferences' } } }
    },
    '/pos/registers/{id}/favorites': {
      get: { summary: 'List the authenticated user product and category favorites for a selected register', 'x-permissions': ['admin', 'cashier', 'kasir', 'salesman'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Register favorites' } } },
      put: { summary: 'Replace the authenticated user product and category favorites for a selected register', 'x-permissions': ['admin', 'cashier', 'kasir', 'salesman'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: { required: true, content: { 'application/json': { example: { productIds: ['b32c2029-d2d3-4419-a9fb-f759b4320b4a'], categoryIds: ['e3600000-0000-4000-8000-000000000001'] } } } }, responses: { 200: { description: 'Saved register favorites' } } }
    },
    '/customer-engagement/wishlist': {
      get: { summary: 'List the authenticated customer wishlist and current price changes', 'x-permissions': ['customer'], responses: { 200: { description: 'Wishlist entries' } } },
      post: { summary: 'Save a product to the authenticated customer wishlist', 'x-permissions': ['customer'], requestBody: { required: true, content: { 'application/json': { example: { productId: 'b32c2029-d2d3-4419-a9fb-f759b4320b4a' } } } }, responses: { 201: { description: 'Saved wishlist entry' } } }
    },
    '/customer-engagement/stock-subscriptions': {
      get: { summary: 'List stock availability subscriptions', 'x-permissions': ['customer'], responses: { 200: { description: 'Subscriptions' } } },
      post: { summary: 'Subscribe to a product that is out of stock', 'x-permissions': ['customer'], requestBody: { required: true, content: { 'application/json': { example: { productId: 'b32c2029-d2d3-4419-a9fb-f759b4320b4a' } } } }, responses: { 201: { description: 'Stock subscription' } } }
    },
    '/customer-engagement/products/{productId}/recommendations': {
      get: { summary: 'List compatible products', 'x-permissions': ['customer'], parameters: [{ name: 'productId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Compatible products' } } }
    },
    '/customer-engagement/surveys': {
      post: { summary: 'Submit a rating and optional reason for a completed transaction', 'x-permissions': ['customer'], requestBody: { required: true, content: { 'application/json': { example: { saleId: 'a8762008-8a8e-41b7-a8ba-d9a81c1771a3', rating: 4, reason: 'Pengiriman tepat waktu' } } } }, responses: { 201: { description: 'Survey recorded' } } }
    },
    '/supplier-finance/reconciliations/preview': {
      post: { summary: 'Match supplier statement lines to open invoices and flag duplicate candidates', 'x-permissions': ['admin'], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/SupplierStatement' } } } }, responses: { 200: { description: 'Matched, mismatched, duplicate, and unmatched statement lines' } } }
    },
    '/supplier-finance/reconciliations': {
      get: { summary: 'List recent supplier reconciliations', 'x-permissions': ['admin'], responses: { 200: { description: 'Reconciliation history' } } },
      post: { summary: 'Save supplier statement reconciliation results', 'x-permissions': ['admin'], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/SupplierStatement' } } } }, responses: { 201: { description: 'Saved reconciliation' } } }
    },
    '/supplier-finance/payment-batches': {
      post: { summary: 'Prepare a supplier payment batch and compare early discount with available cash', 'x-permissions': ['admin'], requestBody: { required: true, content: { 'application/json': { example: { batchReference: 'PAY-20261209-01', paymentDate: '2026-12-09', cashAvailable: 25000000, items: [{ openItemId: '71f98cd8-cfd8-4277-bbc8-f24710f477ac', discountPercent: 2, discountDeadline: '2026-12-12' }] } } } }, responses: { 201: { description: 'Draft batch with gross, savings, net, and cash shortfall totals' } } }
    },
    '/platform/feature-flags': {
      get: { summary: 'List branch-scoped feature flags', 'x-permissions': ['admin'], responses: { 200: { description: 'Feature flags' } } },
      put: { summary: 'Create or update a branch feature flag', 'x-permissions': ['admin'], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/FeatureFlag' } } } }, responses: { 200: { description: 'Saved feature flag' } } }
    },
    '/platform/feature-flags/evaluate': {
      post: { summary: 'Evaluate a branch feature flag with a stable rollout bucket for the authenticated branch user', 'x-permissions': ['authenticated user with branch access'], requestBody: { required: true, content: { 'application/json': { example: { branchId: 'e3600000-0000-4000-8000-000000000001', featureKey: 'new-checkout' } } } }, responses: { 200: { description: 'Stable feature availability result' } } }
    },
    '/platform/custom-fields': {
      get: { summary: 'List configurable product or customer field definitions', 'x-permissions': ['admin'], responses: { 200: { description: 'Field definitions' } } },
      post: { summary: 'Create a configurable product or customer field', 'x-permissions': ['admin'], requestBody: { required: true, content: { 'application/json': { example: { entityType: 'product', fieldKey: 'warranty_grade', label: 'Kelas garansi', fieldType: 'select', required: false, options: ['standard', 'premium'] } } } }, responses: { 201: { description: 'Created custom field definition' } } }
    },
    '/platform/schema-drift': {
      get: { summary: 'Compare available migration files with database migration records', 'x-permissions': ['admin'], responses: { 200: { description: 'Pending migrations and applied migrations without repository files' } } }
    },
    '/hris-workforce/coverage': {
      get: { summary: 'Compare required staffing, schedules, approved leave, and actual attendance by branch and shift', 'x-permissions': ['admin'], parameters: [{ name: 'from', in: 'query', required: true, schema: { type: 'string', format: 'date' } }, { name: 'to', in: 'query', required: true, schema: { type: 'string', format: 'date' } }, { name: 'branchId', in: 'query', schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Schedule gap, leave coverage gap, and attendance gap' } } }
    },
    '/hris-workforce/me/swaps': {
      get: { summary: 'List shift swap requests involving the authenticated employee', 'x-permissions': ['employee'], responses: { 200: { description: 'Employee shift swap requests' } } },
      post: { summary: 'Request a swap between two same-branch, same-date shift assignments', 'x-permissions': ['employee'], requestBody: { required: true, content: { 'application/json': { example: { requesterAssignmentId: '71f98cd8-cfd8-4277-bbc8-f24710f477ac', targetAssignmentId: 'b32c2029-d2d3-4419-a9fb-f759b4320b4a', reason: 'Ada kebutuhan keluarga' } } } }, responses: { 201: { description: 'Pending manager approval' } } }
    },
    '/hris-workforce/overtime-budget': {
      get: { summary: 'Show approved overtime hours and estimated cost against monthly branch budgets', 'x-permissions': ['admin'], parameters: [{ name: 'month', in: 'query', required: true, schema: { type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])-01$' } }], responses: { 200: { description: 'Within-budget, warning, and over-budget status per branch' } } },
      put: { summary: 'Set the monthly overtime hour and cost budget for a branch', 'x-permissions': ['admin'], requestBody: { required: true, content: { 'application/json': { example: { branchId: 'e3600000-0000-4000-8000-000000000001', month: '2026-12-01', hoursBudget: 120, amountBudget: 15000000 } } } }, responses: { 200: { description: 'Saved overtime budget' } } }
    }
  }
};
