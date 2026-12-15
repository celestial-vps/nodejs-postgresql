export function productDto(product, { includeCostPrice = false, includeInventoryDetails = true } = {}) {
  const result = {
    id: product.id,
    name: product.name,
    sku: product.sku,
    category: product.productCategory?.name ?? product.category,
    categoryId: product.categoryId ?? null,
    parentProductId: product.parentProductId ?? null,
    parentProductName: product.parentProduct?.name ?? null,
    parentProductSku: product.parentProduct?.sku ?? null,
    variantAttributes: product.variantAttributes ?? {},
    brand: product.brand ?? null,
    description: product.description ?? null,
    warrantyDays: product.warrantyDays ?? 0,
    shippingWeightKg: product.shippingWeightKg ?? 0,
    salePrice: product.salePrice,
    unit: product.unit,
    unitConversions: (product.unitConversions ?? []).map((conversion) => ({
      id: conversion.id,
      unitName: conversion.unitName,
      baseQuantity: Number(conversion.baseQuantity)
    })),
    imageUrl: product.imageUrl ?? null,
    active: product.active,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt
  };
  if (includeInventoryDetails) {
    result.vendorId = product.vendorId ?? null;
    result.vendorName = product.Vendor?.name ?? product.vendorName ?? null;
    result.barcode = product.barcode ?? null;
    result.stock = product.stock;
    result.minStock = product.minStock ?? 0;
  }
  if (includeCostPrice) result.costPrice = product.costPrice;
  return result;
}
