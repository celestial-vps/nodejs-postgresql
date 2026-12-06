function mapRawMaterialFields(input) {
  return Object.fromEntries(
    Object.entries({
      sku: input.sku,
      barcode: input.barcode,
      name: input.name,
      category: input.category,
      unit: input.unit,
      stock: input.stock,
      reorderLevel: input.reorderLevel,
      unitCost: input.unitCost,
      storageLocation: input.storageLocation,
      preferredVendorId: input.preferredVendorId,
      active: input.active
    }).filter(([, value]) => value !== undefined)
  );
}

export const rawMaterialCreateMapper = mapRawMaterialFields;
export const rawMaterialUpdateMapper = mapRawMaterialFields;
