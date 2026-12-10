function mapEquipmentFields(input) {
  return Object.fromEntries(
    Object.entries({
      name: input.name,
      category: input.category,
      serialNumber: input.serialNumber,
      assetTag: input.assetTag === undefined ? undefined : input.assetTag || null,
      manufacturer: input.manufacturer,
      model: input.model,
      purchaseDate: input.purchaseDate,
      purchaseCost: input.purchaseCost,
      warrantyUntil: input.warrantyUntil,
      lastMaintenanceDate: input.lastMaintenanceDate,
      nextMaintenanceDate: input.nextMaintenanceDate,
      location: input.location,
      status: input.status,
      notes: input.notes,
      active: input.active,
      branchId: input.branchId
    }).filter(([, value]) => value !== undefined)
  );
}

export const equipmentCreateMapper = mapEquipmentFields;
export const equipmentUpdateMapper = mapEquipmentFields;
