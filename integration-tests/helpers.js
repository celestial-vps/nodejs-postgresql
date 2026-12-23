import { randomUUID } from 'node:crypto';
import { mock } from 'node:test';
import express from 'express';
import { sequelize } from '../src/config/database.js';

/**
 * Replaces the authentication middleware so routes can be exercised without Redis sessions.
 * The caller chooses the user with the x-test-user header (a JSON object with id and role).
 * Must run before the route module is imported.
 */
export async function mockAuthentication() {
  const real = await import('../src/middleware/auth.js');
  mock.module('../src/middleware/auth.js', {
    namedExports: {
      ...real,
      authenticate: (request, _response, next) => {
        request.user = JSON.parse(request.get('x-test-user') ?? 'null');
        if (!request.user) return next(Object.assign(new Error('Bearer token is required'), { status: 401, code: 'UNAUTHORIZED' }));
        return next();
      },
    },
  });
}

/** Mounts one router behind JSON parsing and the application error handler, and listens on a random port. */
export async function startApp(mountPath, routerModulePath) {
  const { default: router } = await import(routerModulePath);
  const { errorHandler } = await import('../src/middleware/error-handler.js');
  const app = express();
  app.use(express.json());
  app.use(mountPath, router);
  app.use(errorHandler);
  const server = await new Promise((resolve) => { const instance = app.listen(0, () => resolve(instance)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  /** `form` (a FormData) is sent as multipart instead of `body`; non-JSON responses come back as a Buffer. */
  const call = async (method, path, { user, body, form } = {}) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { ...(form ? {} : { 'content-type': 'application/json' }), ...(user ? { 'x-test-user': JSON.stringify(user) } : {}) },
      body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    const headers = Object.fromEntries(response.headers);
    if (!(headers['content-type'] ?? '').includes('application/json')) {
      return { status: response.status, headers, body: Buffer.from(await response.arrayBuffer()) };
    }
    const text = await response.text();
    return { status: response.status, headers, body: text ? JSON.parse(text) : null };
  };
  return { call, close: () => new Promise((resolve) => server.close(resolve)) };
}

/** Creates an active user with the given role code; the role row must exist (seeded by migrations). */
export async function createUser(roleCode = 'admin', overrides = {}) {
  const id = randomUUID();
  await sequelize.query(
    `INSERT INTO users (id, name, email, password_hash, role, role_id, active, created_at, updated_at)
     SELECT :id, :name, :email, 'x', r.code, r.id, true, now(), now() FROM user_roles r WHERE r.code = :roleCode`,
    { replacements: { id, roleCode, name: overrides.name ?? `User ${id.slice(0, 6)}`, email: overrides.email ?? `${id}@example.test` } }
  );
  return { id, role: roleCode, name: overrides.name ?? `User ${id.slice(0, 6)}` };
}

/** Removes rows created by a test; tables are listed child-first. */
export async function truncate(...tables) {
  await sequelize.query(`TRUNCATE ${tables.join(', ')} RESTART IDENTITY CASCADE`);
}
/** Fixture rows use the IT- code/sku prefix or the 'IT ' name prefix so deleteFixtures can find them. */
const shortId = (id) => id.slice(0, 8);
export async function createBranch() {
  const id = randomUUID();
  await sequelize.query(`INSERT INTO store_branches(id,code,name) VALUES (:id,:code,:name)`,
    { replacements: { id, code: `IT-${shortId(id)}`, name: `IT Cabang ${shortId(id)}` } });
  return id;
}
export async function createWarehouse(branchId) {
  const id = randomUUID();
  await sequelize.query(`INSERT INTO inventory_warehouses(id,code,name,branch_id,created_at,updated_at) VALUES (:id,:code,:name,:branchId,now(),now())`,
    { replacements: { id, code: `IT-${shortId(id)}`, name: `IT Gudang ${shortId(id)}`, branchId } });
  return id;
}
export async function createVendor(name) {
  const id = randomUUID();
  await sequelize.query(`INSERT INTO vendors(id,name,created_at,updated_at) VALUES (:id,:name,now(),now())`,
    { replacements: { id, name: name ?? `IT Vendor ${shortId(id)}` } });
  return id;
}
export async function createProduct({ salePrice = 10000, active = true } = {}) {
  const id = randomUUID();
  await sequelize.query(`INSERT INTO products(id,name,sku,category,sale_price,cost_price,unit,active,created_at,updated_at)
    VALUES (:id,:name,:sku,'Umum',:salePrice,5000,'pcs',:active,now(),now())`,
  { replacements: { id, name: `IT Produk ${shortId(id)}`, sku: `IT-${shortId(id)}`, salePrice, active } });
  return id;
}
export async function grantBranch(userId, branchId) {
  await sequelize.query('INSERT INTO user_branch_access(user_id,branch_id) VALUES (:userId,:branchId)', { replacements: { userId, branchId } });
}
/** A paid, completed counter sale of `total` with no discount or tax, created by `userId`. */
export async function createSale(userId, total = 10000) {
  const [{ udt_name: discountType }] = await sequelize.query(
    "SELECT udt_name FROM information_schema.columns WHERE table_name='sales' AND column_name='discount_type'", { type: 'SELECT' });
  const [{ label }] = await sequelize.query(`SELECT e.enumlabel AS label FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid
    WHERE t.typname=:discountType ORDER BY e.enumsortorder LIMIT 1`, { replacements: { discountType }, type: 'SELECT' });
  const id = randomUUID();
  await sequelize.query(`INSERT INTO sales(id,user_id,subtotal,discount_type,discount_value,discount_amount,tax_rate,tax_amount,total,amount_paid,change_due,status,created_at,updated_at)
    VALUES (:id,:userId,:total,CAST(:label AS "${discountType}"),0,0,0,0,:total,:total,0,'done',now(),now())`,
  { replacements: { id, userId, total, label } });
  return id;
}
/** Deletes fixture rows in dependency order. Suites must first remove their own rows that reference these. */
export async function deleteFixtures() {
  await sequelize.query("DELETE FROM sales WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%@example.test')");
  await sequelize.query("DELETE FROM purchase_orders WHERE vendor_id IN (SELECT id FROM vendors WHERE name LIKE 'IT %')");
  await sequelize.query("DELETE FROM equipment WHERE name LIKE 'IT %'");
  await sequelize.query("DELETE FROM user_branch_access WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%@example.test')");
  await sequelize.query("DELETE FROM products WHERE sku LIKE 'IT-%'");
  await sequelize.query("DELETE FROM vendors WHERE name LIKE 'IT %'");
  await sequelize.query("DELETE FROM inventory_warehouses WHERE code LIKE 'IT-%'");
  await sequelize.query("DELETE FROM store_branches WHERE code LIKE 'IT-%'");
  await sequelize.query("DELETE FROM users WHERE email LIKE '%@example.test'");
}
