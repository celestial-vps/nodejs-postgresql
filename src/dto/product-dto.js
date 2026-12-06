export function productDto(product, { includeCostPrice = false } = {}) {
  const result = {
    id: product.id,
    name: product.name,
    sku: product.sku,
    barcode: product.barcode ?? null,
    category: product.productCategory?.name ?? product.category,
    categoryId: product.categoryId ?? null,
    vendorId: product.vendorId ?? null,
    vendorName: product.Vendor?.name ?? product.vendorName ?? null,
    brand: product.brand ?? null,
    description: product.description ?? null,
    salePrice: product.salePrice,
    stock: product.stock,
    minStock: product.minStock ?? 0,
    unit: product.unit,
    imageUrl: product.imageUrl ?? null,
    active: product.active,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt
  };
  if (includeCostPrice) result.costPrice = product.costPrice;
  return result;
}
