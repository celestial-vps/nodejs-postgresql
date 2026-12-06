function plainCategory(category) {
  return typeof category.get === 'function' ? category.get({ plain: true }) : category;
}

export function productCategoryDto(category) {
  const row = plainCategory(category);
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? null,
    active: row.active
  };
}
