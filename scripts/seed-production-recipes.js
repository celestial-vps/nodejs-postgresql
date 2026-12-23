import { Op } from 'sequelize';
import { sequelize } from '../src/config/database.js';
import { Product, ProductVariant, ProductionRecipe, RawMaterial, User } from '../src/config/models.js';
import { productionService } from '../src/services/production-service.js';

const recipes = [
  {
    name: 'Resep Kopi Arabika Bubuk 100 g',
    productName: 'Kopi Arabika - Bubuk 100 g',
    outputQuantity: 1,
    yieldTolerancePercent: 2,
    notes: 'Takaran contoh untuk satu kemasan produk. Sesuaikan dengan formula produksi yang disetujui perusahaan.',
    workInstructions: 'Timbang kopi bubuk, masukkan ke kemasan bersih, lalu segel dan tempel label.',
    steps: [
      { order: 1, name: 'Penimbangan', description: 'Timbang kopi bubuk sebanyak 0,1 kg.' },
      { order: 2, name: 'Pengemasan', description: 'Masukkan bubuk kopi ke satu kemasan dan segel.' },
      { order: 3, name: 'Pelabelan', description: 'Tempel label produk dan lakukan pemeriksaan akhir.' }
    ],
    materials: [
      { name: 'Kopi Bubuk', quantity: 0.1 },
      { name: 'Kemasan Plastik', quantity: 1 },
      { name: 'Label Kemasan', quantity: 1 }
    ]
  },
  {
    name: 'Resep Biskuit Cokelat Kemasan 120 g',
    productName: 'Biskuit Cokelat - Kemasan 120 g',
    outputQuantity: 1,
    yieldTolerancePercent: 3,
    notes: 'Takaran contoh untuk satu kemasan 120 g. Validasi formula dan parameter pemanggangan sebelum produksi aktual.',
    workInstructions: 'Campur bahan kering, bentuk adonan, panggang hingga matang, dinginkan, lalu kemas.',
    steps: [
      { order: 1, name: 'Pencampuran', description: 'Campur tepung, gula, dan cokelat bubuk hingga merata.' },
      { order: 2, name: 'Pembentukan dan pemanggangan', description: 'Bentuk adonan lalu panggang sampai matang.' },
      { order: 3, name: 'Pendinginan dan pengemasan', description: 'Dinginkan produk, masukkan ke kemasan, dan tempel label.' }
    ],
    materials: [
      { name: 'Tepung Terigu', quantity: 0.08 },
      { name: 'Gula Pasir', quantity: 0.025 },
      { name: 'Cokelat Bubuk', quantity: 0.012 },
      { name: 'Kemasan Plastik', quantity: 1 },
      { name: 'Label Kemasan', quantity: 1 }
    ]
  }
];

async function findRequired(model, where, label) {
  const row = await model.findOne({ where });
  if (!row) throw new Error(`Data aktif tidak ditemukan: ${label}`);
  return row;
}

try {
  await sequelize.authenticate();
  const reviewer = await findRequired(User, { role: 'admin', active: true }, 'admin peninjau resep');
  const author = await User.findOne({ where: { active: true, id: { [Op.ne]: reviewer.id } }, order: [['createdAt', 'ASC']] });
  if (!author) throw new Error('Perlu minimal satu pengguna aktif selain admin agar proses persetujuan resep memenuhi aturan pemisahan pembuat dan peninjau.');

  let created = 0;
  let existing = 0;
  for (const definition of recipes) {
    const existingRecipe = await ProductionRecipe.findOne({ where: { name: definition.name } });
    if (existingRecipe) {
      existing += 1;
      console.info(`Resep sudah ada, dilewati: ${definition.name}`);
      continue;
    }

    const product = await findRequired(Product, { name: definition.productName, active: true }, definition.productName);
    await findRequired(ProductVariant, { variantProductId: product.id }, `varian ${definition.productName}`);
    const materials = [];
    for (const materialDefinition of definition.materials) {
      const material = await findRequired(RawMaterial, { name: materialDefinition.name, active: true }, materialDefinition.name);
      materials.push({ rawMaterialId: material.id, quantity: materialDefinition.quantity });
    }

    // Create via production service so recipe version snapshots and material rows stay consistent.
    const recipe = await productionService.createRecipe({
      ...definition,
      productId: product.id,
      materials,
      components: [],
      instructionAttachments: []
    }, author.id);

    await productionService.decideRecipeApproval(recipe.id, {
      status: 'approved',
      note: 'Resep seed awal; tinjau dan sesuaikan takaran dengan formula produksi resmi.'
    }, reviewer.id);
    created += 1;
    console.info(`Resep dibuat dan disetujui: ${definition.name}`);
  }
  console.info(`Seed resep produksi selesai: ${created} dibuat, ${existing} sudah tersedia.`);
} finally {
  await sequelize.close();
}
