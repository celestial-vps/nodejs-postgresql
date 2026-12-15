import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { config } from '../src/config/env.js';
import { sequelize } from '../src/config/database.js';
import {
  AuditLog,
  HRAttendanceRecord,
  HRCandidate,
  HREmployee,
  HREmployeeDocument,
  HRJobOpening,
  HRKpiReview,
  HRLeavePolicy,
  HRLeaveRequest,
  HRLifecycleTask,
  HROvertimeRequest,
  HRTrainingEnrollment,
  HRTrainingProgram,
  Customer,
  Equipment,
  InventoryLoss,
  Product,
  ProductCategory,
  Purchase,
  PurchaseItem,
  RawMaterial,
  User,
  UserRole,
  Vendor
} from '../src/config/models.js';
import {
  HRDevelopmentPlan,
  HREmployeeAssignment,
  HRExpenseClaim,
  HROrgUnit,
  HRPosition
} from '../src/config/hris-extension-models.js';
import { hrisDocumentStorage } from '../src/services/hris-document-storage.js';
import { seedUnitCatalog } from './seed-unit-catalog.js';
import { customerNames, equipmentNames, productCatalog, productCategoryNames, rawMaterialNames, salesmanNames, vendorNames } from './realistic-demo-data.js';

const recordCount = 25;
const productCount = 100;
const parentProductCount = 20;
const productCategoryCount = productCategoryNames.length;
const pad = (value) => String(value).padStart(2, '0');
const seedId = (entity, record = 1) =>
  `a2700000-0000-4000-8000-${String(entity).padStart(4, '0')}${String(record).padStart(8, '0')}`;
const dateOffset = (days) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

function demoPdf() {
  const stream = 'BT /F1 12 Tf 20 100 Td (Seed demo HR document) Tj ET\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`
  ];
  let content = '%PDF-1.4\n';
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(content));
    content += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(content);
  content += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  content += offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  content += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(content);
}

async function ensureDemoDocument(storageKey) {
  await mkdir(config.hrDocumentsDir, { recursive: true });
  try {
    await writeFile(hrisDocumentStorage.resolvePath(storageKey), demoPdf(), { flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
}

async function seedErp(transaction) {
  await seedUnitCatalog(transaction);
  const salesmanRole = await UserRole.findOne({
    where: { code: 'salesman', active: true },
    transaction
  });
  if (!salesmanRole) {
    throw new Error('Active salesman role not found. Run npm run db:migrate and npm run db:seed-roles first.');
  }

  const salesmen = [];
  for (let index = 1; index <= recordCount; index += 1) {
    const email = `seed.salesman${pad(index)}@example.test`;
    const name = salesmanNames[index - 1];
    const [salesman] = await User.findOrCreate({
      where: { email },
      defaults: {
        name,
        email,
        passwordHash: await bcrypt.hash(randomBytes(32).toString('hex'), 12),
        role: 'salesman',
        roleId: salesmanRole.id,
        active: true
      },
      transaction
    });
    if (salesman.name !== name || salesman.role !== 'salesman' || salesman.roleId !== salesmanRole.id || !salesman.active) {
      await salesman.update(
        { name, role: 'salesman', roleId: salesmanRole.id, active: true },
        { transaction }
      );
    }
    salesmen.push(salesman);
  }

  const categories = [];
  for (let index = 1; index <= productCategoryCount; index += 1) {
    const name = productCategoryNames[index - 1];
    const [category] = await ProductCategory.findOrCreate({
      where: { name },
      defaults: { name, description: null, active: true },
      transaction
    });
    categories.push(category);
  }
  const categoryByName = new Map(categories.map((category) => [category.name, category]));

  for (let index = 1; index <= productCount; index += 1) {
    const suffix = pad(index);
    const parentIndex = index <= parentProductCount
      ? index
      : Math.floor((index - parentProductCount - 1) / 4) + 1;
    const variantNumber = index <= parentProductCount
      ? 0
      : ((index - parentProductCount - 1) % 4) + 1;
    const productDefinition = productCatalog[parentIndex - 1];
    const parentSuffix = pad(parentIndex);
    const category = categoryByName.get(productDefinition.category);
    const parent = index <= parentProductCount
      ? null
      : await Product.findOne({ where: { sku: `SEED-PROD-${parentSuffix}` }, transaction });
    if (index > parentProductCount && !parent) {
      throw new Error(`Seed parent product SEED-PROD-${parentSuffix} was not created.`);
    }
    const variantName = productDefinition.variants[variantNumber - 1];
    const values = {
      name: parent ? `${productDefinition.name} - ${variantName}` : productDefinition.name,
      sku: `SEED-PROD-${suffix}`,
      barcode: `8991000000${String(index).padStart(3, '0')}`,
      category: category.name,
      categoryId: category.id,
      parentProductId: parent?.id ?? null,
      variantAttributes: parent ? { varian: variantName } : {},
      salePrice: (15000 + index * 2500).toFixed(2),
      costPrice: (9000 + index * 1500).toFixed(2),
      stock: parent ? index * 5 : 0,
      minStock: 5,
      unit: 'pcs',
      active: true
    };
    const [product, created] = await Product.findOrCreate({
      where: { sku: `SEED-PROD-${suffix}` },
      defaults: values,
      transaction
    });
    if (!created) {
      const { salePrice, costPrice, stock, ...descriptiveValues } = values;
      await product.update(descriptiveValues, { transaction });
    }
  }

  await sequelize.query(`
    DELETE FROM product_variants pv
    USING products variant
    WHERE pv.variant_product_id = variant.id
      AND variant.sku LIKE 'SEED-PROD-%'
      AND variant.parent_product_id IS NULL`, { transaction });
  await sequelize.query(`
    INSERT INTO product_variants (id, product_id, variant_product_id, attributes, created_at, updated_at)
    SELECT gen_random_uuid(), parent_product_id, id, variant_attributes, now(), now()
    FROM products
    WHERE sku LIKE 'SEED-PROD-%' AND parent_product_id IS NOT NULL
    ON CONFLICT (variant_product_id) DO UPDATE SET
      product_id = EXCLUDED.product_id,
      attributes = EXCLUDED.attributes,
      updated_at = now()`, { transaction });

  for (let index = 1; index <= recordCount; index += 1) {
    const suffix = pad(index);
    const product = await Product.findOne({
      where: { sku: `SEED-PROD-${pad(index + parentProductCount)}` },
      transaction
    });
    if (!product) {
      throw new Error(`Seed variant SEED-PROD-${pad(index + parentProductCount)} was not created.`);
    }
    const vendorEmail = `seed.vendor${suffix}@example.test`;
    let vendor = await Vendor.findOne({ where: { email: vendorEmail }, transaction });
    if (!vendor) {
      vendor = await Vendor.create({
        name: vendorNames[index - 1],
        phone: `+62813000000${suffix}`,
        email: vendorEmail,
        address: `Alamat Vendor ${suffix}`,
        notes: 'Data seed',
        active: true
      }, { transaction });
    } else if (vendor.name !== vendorNames[index - 1]) {
      await vendor.update({ name: vendorNames[index - 1] }, { transaction });
    }

    const [rawMaterial] = await RawMaterial.findOrCreate({
      where: { sku: `SEED-RM-${suffix}` },
      defaults: {
        sku: `SEED-RM-${suffix}`,
        name: `Seed Raw Material ${suffix}`,
        category: index % 2 === 0 ? 'Kemasan' : 'Bahan Pokok',
        unit: index % 2 === 0 ? 'pcs' : 'kg',
        stock: index * 2,
        reorderLevel: 5,
        unitCost: (10000 + index * 500).toFixed(2),
        active: true
      },
      transaction
    });
    if (rawMaterial.name !== rawMaterialNames[index - 1]) {
      await rawMaterial.update({ name: rawMaterialNames[index - 1] }, { transaction });
    }

    const [equipment] = await Equipment.findOrCreate({
      where: { serialNumber: `SEED-EQ-${suffix}` },
      defaults: {
        name: `Seed Equipment ${suffix}`,
        category: index % 2 === 0 ? 'Peralatan' : 'Mesin',
        serialNumber: `SEED-EQ-${suffix}`,
        purchaseDate: `2026-01-${pad(index)}`,
        purchaseCost: (250000 + index * 10000).toFixed(2),
        location: `Area ${suffix}`,
        status: 'active',
        notes: 'Data seed',
        active: true
      },
      transaction
    });
    if (equipment.name !== equipmentNames[index - 1]) {
      await equipment.update({ name: equipmentNames[index - 1] }, { transaction });
    }

    const [customer] = await Customer.findOrCreate({
      where: { email: `seed.customer${suffix}@example.test` },
      defaults: {
        name: customerNames[index - 1],
        phone: `+62812000000${suffix}`,
        email: `seed.customer${suffix}@example.test`,
        address: `Alamat Customer ${suffix}`,
        notes: 'Data seed',
        salesmanId: salesmen[index - 1].id,
        active: true
      },
      transaction
    });
    if (customer.name !== customerNames[index - 1]) {
      await customer.update({ name: customerNames[index - 1] }, { transaction });
    }

    const invoiceNumber = `SEED-PO-${suffix}`;
    const [purchase, purchaseCreated] = await Purchase.findOrCreate({
      where: { invoiceNumber },
      defaults: {
        vendorId: vendor.id,
        purchaseDate: `2026-02-${pad(index)}`,
        invoiceNumber,
        total: (Number(rawMaterial.unitCost) * 2).toFixed(2),
        notes: 'Data seed'
      },
      transaction
    });
    if (purchaseCreated) {
      await PurchaseItem.create({
        purchaseId: purchase.id,
        rawMaterialId: rawMaterial.id,
        materialName: rawMaterial.name,
        sku: rawMaterial.sku,
        quantity: 2,
        unitCost: rawMaterial.unitCost,
        lineTotal: (Number(rawMaterial.unitCost) * 2).toFixed(2)
      }, { transaction });
      await rawMaterial.increment('stock', { by: 2, transaction });
    }

    const lossNotes = `seed-erp-inventory-loss-${suffix}`;
    const [loss, lossCreated] = await InventoryLoss.findOrCreate({
      where: { notes: lossNotes },
      defaults: {
        inventoryType: 'product',
        productId: product.id,
        itemName: product.name,
        quantity: 1,
        unitCost: Number(product.costPrice).toFixed(2),
        totalCost: Number(product.costPrice).toFixed(2),
        reason: 'damaged',
        occurredAt: `2026-03-${pad(index)}`,
        notes: lossNotes,
        actorId: salesmen[0].id
      },
      transaction
    });
    if (lossCreated) {
      if (Number(product.stock) < 1) {
        await product.update({ stock: index * 5 }, { transaction });
      }
      await product.decrement('stock', { by: 1, transaction });
    } else if (loss.productId !== product.id) {
      await loss.update({
        productId: product.id,
        itemName: product.name,
        unitCost: Number(product.costPrice).toFixed(2),
        totalCost: Number(product.costPrice).toFixed(2)
      }, { transaction });
    }
  }
  return salesmen;
}

async function seedHris(salesmen, transaction) {
  const employees = [];
  for (let index = 0; index < salesmen.length; index += 1) {
    const salesman = salesmen[index];
    const suffix = pad(index + 1);
    const [employee] = await HREmployee.findOrCreate({
      where: { employeeCode: `SEED-HR-${suffix}` },
      defaults: {
        userId: salesman.id,
        employeeCode: `SEED-HR-${suffix}`,
        fullName: salesman.name,
        email: salesman.email,
        phone: `+62815000000${suffix}`,
        department: index % 2 === 0 ? 'Operasional' : 'Penjualan',
        jobTitle: index % 2 === 0 ? 'Staff Operasional' : 'Sales Representative',
        employmentType: index % 5 === 0 ? 'contract' : 'permanent',
        hireDate: dateOffset(-400 - index),
        status: 'active',
        monthlyBaseSalary: (6500000 + index * 100000).toFixed(2),
        monthlyFixedAllowance: '500000.00',
        taxStatus: 'TK0',
        annualLeaveDays: 12
      },
      transaction
    });
    if (employee.fullName !== salesman.name) {
      await employee.update({ fullName: salesman.name }, { transaction });
    }
    employees.push(employee);
  }

  const [operations] = await HROrgUnit.findOrCreate({
    where: { code: 'SEED-OPS' },
    defaults: { id: seedId(1), code: 'SEED-OPS', name: 'Operasional', managerEmployeeId: employees[0].id, active: true },
    transaction
  });
  const [sales] = await HROrgUnit.findOrCreate({
    where: { code: 'SEED-SALES' },
    defaults: { id: seedId(1, 2), code: 'SEED-SALES', name: 'Penjualan', parentId: operations.id, managerEmployeeId: employees[1].id, active: true },
    transaction
  });
  const [operationsPosition] = await HRPosition.findOrCreate({
    where: { code: 'SEED-OPS-STAFF' },
    defaults: { id: seedId(2), code: 'SEED-OPS-STAFF', title: 'Staff Operasional', grade: 'Staff', description: 'Posisi seed untuk demo HRIS', active: true },
    transaction
  });
  const [salesPosition] = await HRPosition.findOrCreate({
    where: { code: 'SEED-SALES-REP' },
    defaults: { id: seedId(2, 2), code: 'SEED-SALES-REP', title: 'Sales Representative', grade: 'Staff', description: 'Posisi seed untuk demo HRIS', active: true },
    transaction
  });
  for (let index = 0; index < employees.length; index += 1) {
    await HREmployeeAssignment.findOrCreate({
      where: { id: seedId(3, index + 1) },
      defaults: {
        employeeId: employees[index].id,
        orgUnitId: index % 2 === 0 ? operations.id : sales.id,
        positionId: index % 2 === 0 ? operationsPosition.id : salesPosition.id,
        managerEmployeeId: index === 0 ? null : employees[index % 2 === 0 ? 0 : 1].id,
        effectiveFrom: dateOffset(-200),
        assignedBy: salesmen[0].id
      },
      transaction
    });
  }

  const openings = [];
  for (const [index, title] of ['Staff Gudang', 'Customer Service'].entries()) {
    const [opening] = await HRJobOpening.findOrCreate({
      where: { id: seedId(4, index + 1) },
      defaults: {
        title,
        department: index === 0 ? 'Operasional' : 'Layanan Pelanggan',
        employmentType: 'permanent',
        description: `Lowongan demo untuk posisi ${title}.`,
        status: 'open',
        openingDate: dateOffset(-30 - index),
        closingDate: null,
        createdBy: salesmen[0].id
      },
      transaction
    });
    openings.push(opening);
  }
  for (const [index, stage] of ['screening', 'interview', 'applied', 'offer'].entries()) {
    await HRCandidate.findOrCreate({
      where: { id: seedId(5, index + 1) },
      defaults: {
        openingId: openings[index % openings.length].id,
        fullName: `Kandidat Demo ${pad(index + 1)}`,
        email: `seed.candidate${pad(index + 1)}@example.test`,
        phone: `+62816000000${pad(index + 1)}`,
        source: index % 2 === 0 ? 'Website karier' : 'Referensi karyawan',
        stage,
        notes: 'Data seed demo',
        appliedAt: new Date(`${dateOffset(-20 + index)}T08:00:00.000Z`)
      },
      transaction
    });
  }

  for (const [index, employee] of employees.slice(0, 4).entries()) {
    for (const [taskIndex, lifecycleType] of ['onboarding', 'offboarding'].entries()) {
      const taskId = seedId(6, index * 2 + taskIndex + 1);
      await HRLifecycleTask.findOrCreate({
        where: { id: taskId },
        defaults: {
          employeeId: employee.id,
          lifecycleType,
          taskName: lifecycleType === 'onboarding' ? 'Pengenalan SOP dan keselamatan kerja' : 'Pengembalian aset perusahaan',
          dueDate: dateOffset(5 + index),
          status: index === 0 && taskIndex === 0 ? 'in_progress' : 'pending',
          notes: 'Tugas checklist demo',
          assignedTo: salesmen[0].id,
          createdBy: salesmen[0].id
        },
        transaction
      });
    }

    const documentId = seedId(7, index + 1);
    const storageKey = `${documentId}.document`;
    await ensureDemoDocument(storageKey);
    await HREmployeeDocument.findOrCreate({
      where: { id: documentId },
      defaults: {
        employeeId: employee.id,
        category: 'Kepegawaian',
        title: 'Dokumen identitas demo',
        storageKey,
        originalFileName: 'dokumen-demo.pdf',
        contentType: 'application/pdf',
        fileSize: demoPdf().length,
        issueDate: dateOffset(-180),
        expiryDate: dateOffset(365),
        status: 'active',
        createdBy: salesmen[0].id
      },
      transaction
    });
  }

  const programs = [];
  for (const [index, title] of ['Pelatihan Layanan Pelanggan', 'Keselamatan Kerja Gudang'].entries()) {
    const [program] = await HRTrainingProgram.findOrCreate({
      where: { id: seedId(8, index + 1) },
      defaults: {
        title,
        description: 'Program pelatihan demo untuk karyawan.',
        provider: 'Tim Internal',
        startDate: dateOffset(-5 + index),
        endDate: dateOffset(10 + index),
        mandatory: index === 1,
        active: true,
        createdBy: salesmen[0].id
      },
      transaction
    });
    programs.push(program);
  }
  for (const [index, employee] of employees.slice(0, 6).entries()) {
    const program = programs[index % programs.length];
    await HRTrainingEnrollment.findOrCreate({
      where: { programId: program.id, employeeId: employee.id },
      defaults: {
        id: seedId(9, index + 1),
        status: index === 0 ? 'completed' : index < 3 ? 'in_progress' : 'planned',
        score: index === 0 ? '92.00' : null,
        completionDate: index === 0 ? dateOffset(-1) : null,
        notes: 'Pendaftaran demo',
        createdBy: salesmen[0].id
      },
      transaction
    });
  }

  const [annualLeave] = await HRLeavePolicy.findOrCreate({
    where: { code: 'ANNUAL' },
    defaults: {
      id: seedId(10),
      name: 'Cuti Tahunan',
      annualQuotaDays: 12,
      paid: true,
      active: true
    },
    transaction
  });
  const leaveRequests = [
    { employee: employees[2], status: 'approved', daysAgo: -8, requestedDays: '1.00' },
    { employee: employees[3], status: 'pending', daysAgo: 12, requestedDays: '2.00' }
  ];
  for (const [index, request] of leaveRequests.entries()) {
    const startDate = dateOffset(request.daysAgo);
    await HRLeaveRequest.findOrCreate({
      where: { id: seedId(11, index + 1) },
      defaults: {
        employeeId: request.employee.id,
        policyId: annualLeave.id,
        startDate,
        endDate: dateOffset(request.daysAgo + Number(request.requestedDays) - 1),
        requestedDays: request.requestedDays,
        reason: 'Permohonan demo',
        status: request.status,
        decidedBy: request.status === 'approved' ? salesmen[0].id : null,
        decisionNote: request.status === 'approved' ? 'Disetujui untuk demo' : null,
        decidedAt: request.status === 'approved' ? new Date() : null
      },
      transaction
    });
  }
  await HROvertimeRequest.findOrCreate({
    where: { id: seedId(12) },
    defaults: {
      employeeId: employees[4].id,
      workDate: dateOffset(-2),
      hours: '2.00',
      multiplier: '1.50',
      reason: 'Penyelesaian stok opname demo',
      status: 'pending'
    },
    transaction
  });

  for (const [index, status] of ['pending', 'approved', 'paid'].entries()) {
    await HRExpenseClaim.findOrCreate({
      where: { id: seedId(13, index + 1) },
      defaults: {
        employeeId: employees[index + 5].id,
        category: index === 0 ? 'Transportasi' : 'Konsumsi',
        amount: (125000 + index * 50000).toFixed(2),
        expenseDate: dateOffset(-4 - index),
        description: 'Klaim reimbursement demo',
        status,
        decidedBy: status === 'pending' ? null : salesmen[0].id,
        decisionNote: status === 'pending' ? null : 'Data seed demo',
        decidedAt: status === 'pending' ? null : new Date(),
        paidAt: status === 'paid' ? new Date() : null
      },
      transaction
    });
  }

  for (const [index, employee] of employees.slice(0, 3).entries()) {
    await HRDevelopmentPlan.findOrCreate({
      where: { id: seedId(14, index + 1) },
      defaults: {
        employeeId: employee.id,
        title: 'Pengembangan kompetensi kerja',
        objective: 'Meningkatkan kompetensi sesuai peran dan target kerja.',
        action: 'Mengikuti pelatihan internal dan sesi coaching dengan atasan.',
        dueDate: dateOffset(45 + index),
        status: index === 0 ? 'in_progress' : 'planned',
        managerNote: 'Rencana pengembangan demo',
        createdBy: salesmen[0].id
      },
      transaction
    });
  }
  await HRKpiReview.findOrCreate({
    where: { id: seedId(15) },
    defaults: {
      employeeId: employees[1].id,
      periodStart: dateOffset(-30),
      periodEnd: dateOffset(-1),
      metrics: [{ name: 'Pencapaian target', value: 90 }],
      score: '90.00',
      managerComment: 'Review demo menunggu persetujuan.',
      status: 'submitted',
      createdBy: salesmen[0].id
    },
    transaction
  });

  const attendanceDate = dateOffset(-1);
  await HRAttendanceRecord.findOrCreate({
    where: { employeeId: employees[0].id, attendanceDate },
    defaults: {
      id: seedId(16, Number(attendanceDate.replaceAll('-', ''))),
      employeeId: employees[0].id,
      attendanceDate,
      checkInAt: new Date(`${attendanceDate}T01:00:00.000Z`),
      checkOutAt: new Date(`${attendanceDate}T09:00:00.000Z`),
      status: 'present',
      source: 'import'
    },
    transaction
  });

  await AuditLog.findOrCreate({
    where: { id: seedId(17) },
    defaults: {
      userId: salesmen[0].id,
      actorRole: 'admin',
      action: 'seed_demo',
      resourceType: 'hris',
      resourceId: seedId(4),
      method: 'GET',
      path: '/api/v1/hris/recruitment/openings',
      statusCode: 200,
      outcome: 'success',
      changedFields: [],
      requestId: 'seed-hris-demo'
    },
    transaction
  });
}

try {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo seed cannot run when NODE_ENV=production.');
  }
  await sequelize.authenticate();
  await sequelize.transaction(async (transaction) => {
    const salesmen = await seedErp(transaction);
    await seedHris(salesmen, transaction);
  });
  console.info('Demo seed complete: 13 units, 18 unit conversions, 20 parent products and 80 product variants with realistic catalog names, 15 product categories, 25 salespeople and customers; vendors, raw materials, equipment, purchases and HRIS demo records.');
} finally {
  await sequelize.close();
}
