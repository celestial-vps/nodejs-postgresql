export function productCreateMapper(input) {
  return Object.fromEntries(
    Object.entries({
      name: input.name,
      sku: input.sku,
      barcode: input.barcode,
      category: input.category,
      categoryId: input.categoryId,
      parentProductId: input.parentProductId,
      variantAttributes: input.variantAttributes,
      vendorId: input.vendorId,
      brand: input.brand,
      description: input.description,
      warrantyDays: input.warrantyDays,
      shippingWeightKg: input.shippingWeightKg,
      salePrice: input.salePrice,
      costPrice: input.costPrice,
      stock: input.stock,
      minStock: input.minStock,
      unit: input.unit,
      active: input.active
    }).filter(([, value]) => value !== undefined)
  );
}
