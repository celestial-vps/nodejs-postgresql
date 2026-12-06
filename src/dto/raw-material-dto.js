function plainRawMaterial(material) {
  return typeof material.get === 'function' ? material.get({ plain: true }) : material;
}

export function rawMaterialDto(material) {
  const row = plainRawMaterial(material);
  return {
    id: row.id,
    sku: row.sku,
    barcode: row.barcode ?? null,
    name: row.name,
    category: row.category,
    unit: row.unit,
    stock: row.stock,
    reorderLevel: row.reorderLevel,
    unitCost: row.unitCost,
    storageLocation: row.storageLocation ?? null,
    preferredVendorId: row.preferredVendorId ?? null,
    preferredVendorName: row.preferredVendor?.name ?? row.preferredVendorName ?? null,
    active: row.active,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}
