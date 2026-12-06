function plainEquipment(equipment) {
  return typeof equipment.get === 'function' ? equipment.get({ plain: true }) : equipment;
}

export function equipmentDto(equipment) {
  const row = plainEquipment(equipment);
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    serialNumber: row.serialNumber ?? null,
    assetTag: row.assetTag ?? null,
    manufacturer: row.manufacturer ?? null,
    model: row.model ?? null,
    purchaseDate: row.purchaseDate ?? null,
    purchaseCost: row.purchaseCost,
    warrantyUntil: row.warrantyUntil ?? null,
    lastMaintenanceDate: row.lastMaintenanceDate ?? null,
    nextMaintenanceDate: row.nextMaintenanceDate ?? null,
    location: row.location ?? null,
    status: row.status,
    notes: row.notes ?? null,
    active: row.active,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}
