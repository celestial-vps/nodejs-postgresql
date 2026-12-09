import assert from 'node:assert/strict';
import test from 'node:test';
import { customerDto } from '../src/dto/customer-dto.js';
import { equipmentDto } from '../src/dto/equipment-dto.js';
import { rawMaterialDto } from '../src/dto/raw-material-dto.js';
import { salesmanDto } from '../src/dto/salesman-dto.js';
import { customerCreateMapper, customerUpdateMapper } from '../src/mappers/customer-mapper.js';
import { equipmentCreateMapper, equipmentUpdateMapper } from '../src/mappers/equipment-mapper.js';
import { rawMaterialCreateMapper, rawMaterialUpdateMapper } from '../src/mappers/raw-material-mapper.js';
import { salesmanCreateMapper, salesmanUpdateMapper } from '../src/mappers/salesman-mapper.js';

test('customer mapper allows only customer fields and DTO exposes the assigned salesman name', () => {
  const input = {
    id: 'internal-id',
    name: 'Customer One',
    phone: '+6281234567890',
    salesmanId: 'salesman-id',
    passwordHash: 'must-not-pass'
  };

  assert.deepEqual(customerCreateMapper(input), {
    name: 'Customer One',
    phone: '+6281234567890',
    salesmanId: 'salesman-id'
  });
  assert.deepEqual(customerUpdateMapper({ name: 'Updated', active: false, ignored: true }), {
    name: 'Updated',
    active: false
  });
  assert.deepEqual(customerDto({
    ...input,
    email: null,
    address: null,
    notes: null,
    active: true,
    salesman: { name: 'Salesman One' },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }), {
    id: 'internal-id',
    name: 'Customer One',
    phone: '+6281234567890',
    email: null,
    address: null,
    notes: null,
    customerCode: null,
    customerType: null,
    companyName: null,
    latitude: null,
    longitude: null,
    loyaltyPoints: 0,
    membershipTier: 'standard',
    storeCreditBalance: '0.00',
    creditLimit: null,
    creditTermDays: 30,
    imageId: null,
    imageUrl: null,
    salesmanId: 'salesman-id',
    salesmanName: 'Salesman One',
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  });
});

test('raw material and equipment mappers filter input fields and DTOs whitelist response fields', () => {
  const rawMaterial = {
    id: 'raw-id',
    sku: 'RM-01',
    barcode: null,
    name: 'Beans',
    category: 'Food',
    unit: 'kg',
    stock: '12.500',
    reorderLevel: '3.000',
    unitCost: '45000.00',
    storageLocation: null,
    preferredVendorId: null,
    preferredVendorName: null,
    active: true,
    secret: 'must-not-pass'
  };
  assert.deepEqual(rawMaterialCreateMapper(rawMaterial), {
    sku: 'RM-01',
    barcode: null,
    name: 'Beans',
    category: 'Food',
    unit: 'kg',
    stock: '12.500',
    reorderLevel: '3.000',
    unitCost: '45000.00',
    storageLocation: null,
    preferredVendorId: null,
    active: true
  });
  assert.deepEqual(rawMaterialUpdateMapper({ stock: 5, secret: 'ignored' }), { stock: 5 });
  assert.deepEqual(rawMaterialDto(rawMaterial), {
    id: 'raw-id',
    sku: 'RM-01',
    barcode: null,
    name: 'Beans',
    category: 'Food',
    unit: 'kg',
    stock: '12.500',
    reorderLevel: '3.000',
    unitCost: '45000.00',
    storageLocation: null,
    preferredVendorId: null,
    preferredVendorName: null,
    active: true,
    createdAt: undefined,
    updatedAt: undefined
  });

  const equipment = {
    id: 'equipment-id',
    name: 'Coffee Machine',
    category: 'Machine',
    serialNumber: null,
    assetTag: null,
    manufacturer: null,
    model: null,
    purchaseDate: null,
    purchaseCost: '100000.00',
    warrantyUntil: null,
    lastMaintenanceDate: null,
    nextMaintenanceDate: null,
    location: null,
    status: 'active',
    notes: null,
    active: true,
    secret: 'must-not-pass'
  };
  assert.deepEqual(equipmentCreateMapper(equipment), {
    name: 'Coffee Machine',
    category: 'Machine',
    serialNumber: null,
    assetTag: null,
    manufacturer: null,
    model: null,
    purchaseDate: null,
    purchaseCost: '100000.00',
    warrantyUntil: null,
    lastMaintenanceDate: null,
    nextMaintenanceDate: null,
    location: null,
    status: 'active',
    notes: null,
    active: true
  });
  assert.deepEqual(equipmentUpdateMapper({ status: 'maintenance', secret: 'ignored' }), {
    status: 'maintenance'
  });
  assert.deepEqual(equipmentDto(equipment), {
    id: 'equipment-id',
    name: 'Coffee Machine',
    category: 'Machine',
    serialNumber: null,
    assetTag: null,
    manufacturer: null,
    model: null,
    purchaseDate: null,
    purchaseCost: '100000.00',
    warrantyUntil: null,
    lastMaintenanceDate: null,
    nextMaintenanceDate: null,
    location: null,
    status: 'active',
    notes: null,
    active: true,
    createdAt: undefined,
    updatedAt: undefined
  });
});

test('salesman mapper fixes the role and DTO omits password fields', () => {
  assert.deepEqual(salesmanCreateMapper({
    name: 'Salesman One',
    email: 'salesman@example.test',
    password: 'a-secure-password',
    role: 'admin',
    active: true
  }), {
    name: 'Salesman One',
    email: 'salesman@example.test',
    password: 'a-secure-password',
    role: 'salesman',
    active: true
  });
  assert.deepEqual(salesmanUpdateMapper({ name: 'Updated', role: 'admin', password: 'ignored' }), {
    name: 'Updated'
  });
  assert.deepEqual(salesmanDto({
    id: 'salesman-id',
    name: 'Salesman One',
    email: 'salesman@example.test',
    role: 'admin',
    active: true,
    passwordHash: 'must-not-pass'
  }), {
    id: 'salesman-id',
    name: 'Salesman One',
    email: 'salesman@example.test',
    role: 'salesman',
    phone: null,
    employeeCode: null,
    territory: null,
    commissionRate: null,
    imageId: null,
    imageUrl: null,
    active: true,
    branchIds: []
  });
});
