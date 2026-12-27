import Joi from 'joi';
import { AppError } from '../utils/errors.js';
import { operationalRegisterCandidateCatalog } from './operational-register-candidate-catalog.js';

const text = (max) => Joi.string().trim().min(1).max(max);
const date = () => Joi.date().iso();
const number = (max = 999999999999) => Joi.number().min(0).max(max).precision(4);
const choice = (values) => Joi.string().valid(...values);
const field = (key, label, type = 'text', required = true, options = undefined, maxLength = undefined) => ({ key, label, type, required, ...(options ? { options } : {}), ...(maxLength ? { maxLength } : {}) });
/**
 * A field picked from master data (`source`: products | customers | branches). The client sends the row id;
 * the service checks it exists, stores the readable value in the field and the id as `<key>Id`.
 */
const reference = (key, label, source, required = true) => ({ key, label, type: 'reference', source, required });
/**
 * Sibling fields each reference source fills from master data (kept in sync with the lookup repository's `fill`).
 * Such fields are read-only in the form, optional in validation, and always set by the service.
 */
export const referenceFillKeys = Object.freeze({
  products: ['productName', 'category'],
  giftRegistries: ['ownerName', 'eventDate']
});
function markFilledFields(fields) {
  return fields.map((item) => {
    if (item.type === 'reference') return item;
    const source = fields.find((other) => other.type === 'reference' && (referenceFillKeys[other.source] ?? []).includes(item.key));
    return source ? { ...item, filledBy: source.key } : item;
  });
}
const salesChannelOptions = [
  {value:'online_store',label:'Toko online sendiri'},{value:'tokopedia',label:'Tokopedia'},{value:'shopee',label:'Shopee'},
  {value:'lazada',label:'Lazada'},{value:'tiktok_shop',label:'TikTok Shop'},{value:'blibli',label:'Blibli'},{value:'other',label:'Lainnya'}
];
const candidateFields = {
  // Picking the product fills its name and category.
  product: () => [reference('sku','Produk (SKU)','products'),field('productName','Nama produk'),field('category','Kategori'),field('effectiveOn','Tanggal efektif','date'),field('reference','Referensi dokumen','text',false),field('notes','Catatan','text',false)],
  procurement: () => [field('supplierName','Pemasok'),field('reference','Referensi terkait'),field('amount','Nilai terkait','money'),field('dueOn','Tanggal target','date'),field('ownerName','Penanggung jawab'),field('notes','Catatan','text',false)],
  inventory: () => [field('warehouseName','Gudang / cabang'),field('sku','SKU'),field('quantity','Jumlah','number'),field('location','Lokasi'),field('checkedOn','Tanggal pemeriksaan','date'),field('notes','Catatan','text',false)],
  sales: () => [field('reference','Referensi pesanan / aktivitas'),field('customerName','Pelanggan'),field('activityOn','Tanggal aktivitas','date'),field('status','Status','select',true,[{value:'pending',label:'Menunggu'},{value:'in_progress',label:'Berjalan'},{value:'completed',label:'Selesai'},{value:'exception',label:'Pengecualian'}]),field('amount','Nilai terkait','money'),field('ownerName','Penanggung jawab','text',false),field('notes','Catatan','text',false)],
  customer: () => [field('customerReference','Referensi pelanggan'),field('channel','Kanal'),field('segment','Segmen / kategori'),field('periodStart','Awal periode','date'),field('outcome','Hasil / tindak lanjut'),field('notes','Catatan','text',false)],
  accounting: () => [field('counterparty','Pihak terkait'),field('reference','Nomor referensi'),field('period','Periode'),field('amount','Nilai','money'),field('variance','Selisih','money'),field('journalReference','Referensi jurnal','text',false),field('notes','Catatan','text',false)],
  store: () => [field('branchName','Cabang'),field('area','Area'),field('inspectedOn','Tanggal pemeriksaan','date'),field('finding','Temuan'),field('severity','Tingkat','select',true,[{value:'low',label:'Rendah'},{value:'medium',label:'Sedang'},{value:'high',label:'Tinggi'}]),field('correctiveAction','Tindakan korektif','text',false),field('ownerName','Penanggung jawab','text',false)],
  hr: () => [field('employeeName','Nama karyawan'),field('employeeCode','Kode karyawan'),field('activityOn','Tanggal aktivitas','date'),field('workItem','Aktivitas / kewajiban'),field('status','Status','select',true,[{value:'pending',label:'Menunggu'},{value:'in_progress',label:'Berjalan'},{value:'completed',label:'Selesai'},{value:'overdue',label:'Terlambat'}]),field('ownerName','Penanggung jawab','text',false),field('evidenceReference','Referensi bukti','text',false)],
  governance: () => [field('requestReference','Referensi permintaan'),field('controlName','Kontrol / ketentuan'),field('ownerName','Penanggung jawab'),field('reviewedOn','Tanggal tinjauan','date'),field('decision','Keputusan','select',true,[{value:'approved',label:'Disetujui'},{value:'rejected',label:'Ditolak'},{value:'follow_up',label:'Tindak lanjut'}]),field('evidenceReference','Referensi bukti','text',false),field('notes','Catatan','text',false)],
  report: () => [field('reportName','Nama analisis'),field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),field('metric','Metrik'),field('metricValue','Nilai metrik','number'),field('findings','Temuan utama','text',false),field('notes','Catatan','text',false)],
  // Picking the product fills its name and current sale price as the previous price.
  priceHistory: () => [reference('sku','Produk (SKU)','products'),field('productName','Nama produk'),field('previousPrice','Harga sebelumnya','money'),field('newPrice','Harga baru','money'),field('effectiveOn','Berlaku sejak','date'),
    field('changeSource','Sumber perubahan','select',true,[{value:'manual',label:'Penyesuaian manual'},{value:'supplier_cost',label:'Perubahan harga pemasok'},{value:'promotion',label:'Promosi'},{value:'competitor',label:'Harga pesaing'},{value:'policy',label:'Kebijakan harga'},{value:'other',label:'Lainnya'}]),field('reason','Alasan perubahan','text',false)],
  landedCost: () => [field('purchaseOrderReference','Nomor PO'),field('supplierName','Pemasok'),field('freightAmount','Biaya angkut','money'),field('dutyAmount','Bea masuk','money'),field('otherCharges','Biaya lainnya','money'),field('unitCount','Jumlah unit','number'),field('totalLandedCost','Total landed cost','money'),field('allocatedOn','Tanggal alokasi','date')],
  remittance: () => [field('supplierName','Pemasok'),field('paymentBatch','Batch pembayaran'),field('invoiceReferences','Daftar faktur'),field('grossAmount','Nilai bruto','money'),field('deductions','Potongan','money'),field('netAmount','Nilai bersih','money'),field('paidOn','Tanggal pembayaran','date'),field('paymentReference','Referensi pembayaran','text',false)],
  customerStatement: () => [field('customerName','Pelanggan B2B'),field('statementReference','Nomor rekening koran'),field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),field('openingBalance','Saldo awal','money'),field('invoiceTotal','Total faktur','money'),field('paymentTotal','Total pembayaran','money'),field('closingBalance','Saldo akhir','money')],
  creditNote: () => [field('saleReference','Nomor transaksi'),field('invoiceReference','Nomor faktur','text',false),field('returnReference','Nomor retur','text',false),field('reason','Alasan nota kredit'),field('creditAmount','Nilai kredit','money'),field('taxAmount','Nilai pajak','money'),field('issuedOn','Tanggal terbit','date')],
  serialTracking: () => [field('serialNumber','Nomor seri'),field('sku','SKU'),field('lotNumber','Nomor lot','text',false),field('supplierName','Pemasok','text',false),field('receiptReference','Referensi penerimaan'),field('branchName','Cabang / lokasi'),field('soldOn','Tanggal terjual','date',false),field('serialStatus','Status','select',true,[{value:'in_stock',label:'Tersedia'},{value:'sold',label:'Terjual'},{value:'returned',label:'Diretur'},{value:'service',label:'Dalam servis'}])],
  warehouseTask: () => [field('warehouseName','Gudang'),field('taskReference','Referensi tugas'),field('taskType','Jenis tugas'),field('sourceLocation','Lokasi asal','text',false),field('destinationLocation','Lokasi tujuan','text',false),field('assignedTo','Petugas'),field('priority','Prioritas','select',true,[{value:'low',label:'Rendah'},{value:'normal',label:'Normal'},{value:'high',label:'Tinggi'}]),field('dueOn','Batas waktu','date')],
  warehouseRoute: () => [field('warehouseName','Gudang'),field('waveReference','Batch / referensi kerja'),field('startingZone','Zona awal'),field('taskCount','Jumlah tugas','number'),field('plannedDistance','Jarak rencana (meter)','number'),field('actualDistance','Jarak aktual (meter)','number',false),field('plannedOn','Tanggal rencana','date'),field('notes','Catatan','text',false)],
  dockOccupancy: () => [field('warehouseName','Gudang'),field('dockCode','Kode dock'),field('slotStart','Mulai slot','date'),field('carrier','Pemasok / kurir'),field('appointmentReference','Referensi janji temu'),field('occupancyStatus','Status','select',true,[{value:'scheduled',label:'Terjadwal'},{value:'occupied',label:'Terisi'},{value:'delayed',label:'Terlambat'},{value:'available',label:'Tersedia'}]),field('clearedOn','Waktu selesai','date',false)],
  dispatchPlan: () => [field('dispatchDate','Tanggal dispatch','date'),field('branchName','Cabang asal'),field('carrier','Kurir'),field('routeCode','Kode rute'),field('orderCount','Jumlah pesanan','number'),field('stopCount','Jumlah titik','number'),field('vehicleCapacity','Kapasitas kendaraan','number'),field('driverName','Pengemudi'),field('departureOn','Waktu berangkat','date',false)],
  shippingLabel: () => [field('orderReference','Nomor pesanan'),field('carrier','Kurir'),field('serviceLevel','Layanan'),field('trackingNumber','Nomor resi','text',false),field('packageWeight','Berat paket (kg)','number'),field('packageDimensions','Dimensi paket'),field('labelReference','Referensi label','text',false),field('createdOn','Tanggal dibuat','date')],
  addressGeo: () => [field('customerReference','Referensi pelanggan'),field('address','Alamat pengiriman'),field('postalCode','Kode pos'),field('latitude','Latitude','number',false),field('longitude','Longitude','number',false),field('serviceArea','Area layanan'),field('distanceKm','Jarak (km)','number',false),field('validatedOn','Tanggal validasi','date')],
  queueAnalysis: () => [field('branchName','Cabang'),field('registerCode','Register kasir'),field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),field('customerCount','Jumlah pelanggan','number'),field('averageWaitMinutes','Rata-rata tunggu (menit)','number'),field('maximumWaitMinutes','Waktu tunggu maksimum','number'),field('staffingCount','Jumlah petugas','number')],
  cashFloat: () => [field('branchName','Cabang'),field('registerCode','Register kasir'),field('shiftDate','Tanggal shift','date'),field('shiftName','Shift'),field('expectedCashSales','Perkiraan penjualan tunai','money'),field('openingFloat','Modal awal yang disarankan','money'),field('denominationPlan','Rencana pecahan'),field('preparedBy','Disiapkan oleh')],
  expenseClaim: () => [field('employeeName','Nama karyawan'),field('employeeCode','Kode karyawan'),field('expenseCategory','Kategori biaya'),field('amount','Nilai klaim','money'),field('incurredOn','Tanggal pengeluaran','date'),field('costCenter','Pusat biaya'),field('receiptReference','Referensi kuitansi','text',false),field('notes','Catatan','text',false)],
  salesPayout: () => [field('salesmanName','Salesman'),field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),field('eligibleSales','Penjualan memenuhi syarat','money'),field('commissionAmount','Nilai insentif','money'),field('adjustmentAmount','Penyesuaian','money'),field('payoutReference','Referensi pembayaran','text',false),field('paidOn','Tanggal pembayaran','date',false)],
  marketplaceReturn: () => [field('marketplace','Kanal marketplace'),field('returnReference','Referensi retur'),field('orderReference','Nomor pesanan'),field('sku','SKU'),field('quantityReceived','Jumlah diterima','number'),field('refundAmount','Nilai refund','money'),field('itemCondition','Kondisi barang'),field('settlementReference','Referensi setelmen','text',false)],
  integrationHealth: () => [field('integrationName','Nama integrasi'),field('endpoint','Endpoint / layanan'),field('lastSuccessOn','Berhasil terakhir','date',false),field('lastFailureOn','Gagal terakhir','date',false),field('successRate','Tingkat keberhasilan (%)','number'),field('latencyMs','Latensi (ms)','number'),field('incidentReference','Referensi insiden','text',false),field('ownerName','Pemilik integrasi')],
  apiKey: () => [field('keyLabel','Label kunci'),field('serviceName','Layanan'),field('createdOn','Tanggal dibuat','date'),field('expiresOn','Tanggal kedaluwarsa','date'),field('scopes','Cakupan akses'),field('keyStatus','Status','select',true,[{value:'active',label:'Aktif'},{value:'rotation_due',label:'Perlu rotasi'},{value:'revoked',label:'Dicabut'}]),field('rotatedBy','Dikelola oleh','text',false),field('secretStorageReference','Referensi vault (tanpa nilai rahasia)','text',false)],
  deliveryRoute: () => [field('routeCode','Kode rute'),field('serviceDate','Tanggal layanan','date'),field('originBranch','Cabang asal'),field('destinationArea','Area / wilayah tujuan'),field('carrier','Kurir'),field('vehicleReference','Kendaraan'),field('driverName','Pengemudi'),field('originLatitude','Lintang titik asal','latitude',false),field('originLongitude','Bujur titik asal','longitude',false),field('destinationLatitude','Lintang titik akhir','latitude',false),field('destinationLongitude','Bujur titik akhir','longitude',false),field('stopsSummary','Urutan / daftar titik pengiriman','text',false,undefined,3000),field('plannedDistanceKm','Jarak rencana (km)','number',false),field('estimatedDurationMinutes','Estimasi durasi (menit)','number',false),field('vehicleCapacity','Kapasitas kendaraan','number'),field('departureOn','Jadwal berangkat','date'),field('returnBy','Perkiraan kembali','date',false),field('routeStatus','Status rute','select',true,[{value:'draft',label:'Draft'},{value:'ready',label:'Siap berangkat'},{value:'in_transit',label:'Dalam perjalanan'},{value:'completed',label:'Selesai'},{value:'exception',label:'Kendala'}])]
};
const moduleDefinition = (key, label, group, rawFields) => {
  const fields = markFilledFields(rawFields);
  return {
  key, label, group,
  fields,
  schema: Joi.object(Object.fromEntries(fields.map((item) => {
    let schema = item.type === 'date' ? date()
      : item.type === 'latitude' ? Joi.number().min(-90).max(90).precision(7)
        : item.type === 'longitude' ? Joi.number().min(-180).max(180).precision(7)
      : item.type === 'number' || item.type === 'money' ? number(item.max)
        : item.type === 'select' ? choice(item.options.map((option) => option.value))
          : item.type === 'reference' ? Joi.string().guid({ version: ['uuidv4', 'uuidv5', 'uuidv7'] })
          : text(item.maxLength ?? 500);
    // Filled fields are optional here: the service sets them from the picked row after validation.
    return [item.key, item.required && !item.filledBy ? schema.required() : schema.allow('', null)];
  }))).unknown(false)
  };
};

export const operationalRegisterModules = [
  moduleDefinition('franchise-royalties','Royalti Franchise','OPERASIONAL TOKO',[
    field('franchisee','Nama franchisee'),field('period','Periode'),field('grossSales','Penjualan bruto','money'),
    field('royaltyRate','Tarif royalti (%)','number'),field('amountDue','Royalti terhitung','money'),field('dueDate','Jatuh tempo','date')
  ]),
  moduleDefinition('supplier-compliance','Kepatuhan Pemasok','PEMBELIAN & PEMASOK',[
    field('supplierName','Nama pemasok'),field('documentType','Jenis dokumen'),field('documentNumber','Nomor dokumen'),
    field('issuedOn','Tanggal terbit','date'),field('expiresOn','Tanggal kedaluwarsa','date'),field('documentUrl','Referensi dokumen', 'text', false, undefined)
  ]),
  moduleDefinition('supplier-rebates','Klaim Rebate Pemasok','PEMBELIAN & PEMASOK',[
    field('supplierName','Nama pemasok'),field('agreementReference','Referensi kesepakatan'),field('period','Periode'),
    field('claimAmount','Nilai klaim','money'),field('reason','Dasar klaim','text',true)
  ]),
  moduleDefinition('retail-media','Retail Media','PROMOSI & KANAL PENJUALAN',[
    field('campaignName','Nama kampanye'),field('placement','Penempatan'),field('startsOn','Mulai','date'),
    field('endsOn','Selesai','date'),field('budget','Anggaran','money'),field('sponsor','Sponsor')
  ]),
  moduleDefinition('store-incidents','Insiden Toko','OPERASIONAL TOKO',[
    field('branchName','Cabang'),field('occurredAt','Tanggal kejadian','date'),
    field('incidentType','Jenis insiden','select',true,[{value:'safety',label:'Keselamatan'},{value:'security',label:'Keamanan'},{value:'loss',label:'Kehilangan'},{value:'facility',label:'Fasilitas'},{value:'other',label:'Lainnya'}]),
    field('severity','Tingkat','select',true,[{value:'low',label:'Rendah'},{value:'medium',label:'Sedang'},{value:'high',label:'Tinggi'},{value:'critical',label:'Kritis'}]),
    field('description','Deskripsi','text',true),field('response','Tindakan awal','text',false)
  ]),
  moduleDefinition('employee-certifications','Sertifikasi Karyawan','KARYAWAN & REKRUTMEN',[
    field('employeeName','Nama karyawan'),field('employeeCode','Kode karyawan'),field('certification','Sertifikasi'),
    field('issuedOn','Tanggal terbit','date'),field('expiresOn','Berlaku sampai','date'),field('certificateReference','Referensi sertifikat','text',false)
  ]),
  moduleDefinition('planogram-audits','Audit Planogram','OPERASIONAL TOKO',[
    field('branchName','Cabang'),field('category','Kategori produk'),field('auditedOn','Tanggal audit','date'),
    field('expectedFacing','Facing seharusnya','number'),field('actualFacing','Facing aktual','number'),field('photoReference','Referensi foto','text',false),field('notes','Catatan','text',false)
  ]),
  moduleDefinition('shelf-availability','Audit Ketersediaan Rak','PERSEDIAAN & GUDANG',[
    field('branchName','Cabang'),field('sku','SKU'),field('productName','Nama produk'),field('checkedOn','Tanggal pemeriksaan','date'),
    field('shelfQuantity','Jumlah di rak','number'),field('backroomQuantity','Jumlah di gudang belakang','number'),field('outOfStockReason','Penyebab kosong','text',false)
  ]),
  moduleDefinition('digital-shelf-labels','Label Harga Digital','OPERASIONAL TOKO',[
    field('branchName','Cabang'),field('sku','SKU'),field('productName','Nama produk'),field('currentPrice','Harga saat ini','money'),
    field('targetPrice','Harga baru','money'),field('publishOn','Waktu publikasi','date'),field('deviceGroup','Grup perangkat')
  ]),
  moduleDefinition('family-accounts','Akun Keluarga','DATA MASTER',[
    field('householdName','Nama akun keluarga'),reference('ownerName','Pemilik akun (pelanggan)','customers'),field('memberName','Anggota'),
    field('relationship','Hubungan','select',true,[{value:'spouse',label:'Pasangan'},{value:'child',label:'Anak'},{value:'parent',label:'Orang tua'},{value:'sibling',label:'Saudara kandung'},{value:'other',label:'Lainnya'}]),
    field('memberContact','Kontak anggota','text',false),field('consentReference','Referensi persetujuan','text',false)
  ]),
  moduleDefinition('b2b-consolidated-billing','Tagihan B2B Konsolidasi','ACCOUNTING',[
    field('customerName','Pelanggan bisnis'),field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),
    field('invoiceReference','Nomor tagihan'),field('branchList','Cabang yang digabung'),field('amount','Nilai tagihan','money'),field('dueDate','Jatuh tempo','date')
  ]),
  moduleDefinition('cash-safe-deposits','Setoran Kas Aman','PENJUALAN & KASIR',[
    field('branchName','Cabang'),field('registerCode','Register kasir'),field('bagNumber','Nomor kantong setoran'),
    field('amount','Jumlah setoran','money'),field('bankName','Bank tujuan'),field('depositedOn','Tanggal setor','date'),field('receiptReference','Referensi bukti setor','text',false)
  ]),
  moduleDefinition('product-regulatory-documents','Dokumen Regulasi Produk','DATA MASTER',[
    reference('sku','Produk (SKU)','products'),field('productName','Nama produk'),
    field('documentType','Jenis dokumen','select',true,[{value:'bpom',label:'BPOM / izin edar'},{value:'sni',label:'SNI'},{value:'halal',label:'Sertifikat halal'},{value:'tkdn',label:'TKDN'},{value:'msds',label:'MSDS / lembar keselamatan'},{value:'other',label:'Lainnya'}]),
    field('documentNumber','Nomor dokumen'),
    field('issuedOn','Tanggal terbit','date'),field('expiresOn','Tanggal kedaluwarsa','date'),field('documentReference','Referensi dokumen','text',false)
  ]),
  moduleDefinition('recall-outreach','Tindak Lanjut Recall','RETUR & LAYANAN',[
    field('recallReference','Referensi recall'),field('lotOrSerial','Nomor lot / serial'),field('productName','Nama produk'),
    field('branchName','Cabang terdampak'),field('channel','Kanal pemberitahuan','select',true,[{value:'email',label:'Email'},{value:'sms',label:'SMS'},{value:'phone',label:'Telepon'},{value:'in_store',label:'Di toko'}]),
    field('sentOn','Tanggal pemberitahuan','date'),field('acknowledgedOn','Tanggal konfirmasi','date',false)
  ]),
  moduleDefinition('omnichannel-returns','Retur Omnichannel','RETUR & LAYANAN',[
    field('channel','Kanal asal','select',true,[{value:'store',label:'Toko'},{value:'web',label:'Web'},{value:'marketplace',label:'Marketplace'},{value:'other',label:'Lainnya'}]),
    field('orderReference','Nomor pesanan'),field('customerName','Pelanggan'),field('reason','Alasan retur'),
    field('itemsSummary','Barang yang diretur','text',true),field('refundAmount','Nilai refund','money'),field('receivedOn','Tanggal diterima','date')
  ]),
  moduleDefinition('delivery-proof','Bukti Terima Pesanan','PENJUALAN & KASIR',[
    field('orderReference','Nomor pesanan'),field('carrier','Kurir'),field('recipientName','Penerima'),field('receivedOn','Tanggal diterima','date'),
    field('photoReference','Referensi foto bukti','text',false),field('signatureReference','Referensi tanda tangan','text',false),field('locationNote','Catatan lokasi','text',false)
  ]),
  moduleDefinition('supplier-otif','Performa OTIF Pemasok','PEMBELIAN & PEMASOK',[
    field('supplierName','Nama pemasok'),field('purchaseOrderReference','Nomor PO'),field('expectedOn','Tanggal dijanjikan','date'),
    field('receivedOn','Tanggal diterima','date'),field('expectedQuantity','Jumlah dipesan','number'),field('receivedQuantity','Jumlah diterima','number'),field('notes','Catatan','text',false)
  ]),
  moduleDefinition('branch-utility-meters','Meter Utilitas Cabang','OPERASIONAL TOKO',[
    field('branchName','Cabang'),field('utility','Jenis utilitas','select',true,[{value:'electricity',label:'Listrik'},{value:'water',label:'Air'},{value:'gas',label:'Gas'},{value:'fuel',label:'Bahan bakar'}]),
    field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),field('openingReading','Angka awal','number'),field('closingReading','Angka akhir','number'),field('unit','Satuan')
  ]),
  moduleDefinition('equipment-service-sla','SLA Servis Peralatan','PRODUKSI',[
    field('equipmentName','Peralatan'),field('vendorName','Vendor servis'),field('issue','Kerusakan / kebutuhan servis','text',true),
    field('openedOn','Tanggal laporan','date'),field('respondedOn','Tanggal respons','date',false),field('closedOn','Tanggal selesai','date',false),field('slaHours','Target SLA (jam)','number')
  ]),
  moduleDefinition('supplier-catalog-review','Review Katalog Pemasok','PEMBELIAN & PEMASOK',[
    field('supplierName','Nama pemasok'),field('supplierSku','SKU pemasok'),field('productName','Nama produk'),
    field('proposedPrice','Harga usulan','money'),field('category','Kategori'),field('documentReference','Referensi dokumen','text',false),field('reviewNotes','Catatan pemeriksa','text',false)
  ]),
  moduleDefinition('referral-programs','Program Referral','PROMOSI & KANAL PENJUALAN',[
    field('programName','Nama program'),field('referralCode','Kode referral'),field('referrerName','Pelanggan pengajak'),
    field('referredCustomer','Pelanggan baru'),field('rewardType','Jenis hadiah','select',true,[{value:'points',label:'Poin'},{value:'voucher',label:'Voucher'},{value:'credit',label:'Kredit toko'}]),
    field('rewardValue','Nilai hadiah','money'),field('qualifiedOn','Tanggal memenuhi syarat','date')
  ]),
  moduleDefinition('gift-registries','Gift Registry','DATA MASTER',[
    field('registryName','Nama daftar'),reference('ownerName','Pemilik daftar (pelanggan)','customers'),
    field('occasion','Acara','select',true,[{value:'wedding',label:'Pernikahan'},{value:'birthday',label:'Ulang tahun'},{value:'baby_shower',label:'Kelahiran / baby shower'},{value:'anniversary',label:'Anniversary'},{value:'other',label:'Lainnya'}]),
    field('eventDate','Tanggal acara','date'),
    reference('branchOrChannel','Cabang','branches'),field('productList','Produk yang diinginkan','text',true),field('expiresOn','Berlaku sampai','date',false)
  ]),
  moduleDefinition('salesman-commissions','Komisi Salesman','PENJUALAN & KASIR',[
    field('salesmanName','Nama salesman'),field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),
    field('salesBase','Dasar penjualan','money'),field('commissionRate','Tarif komisi (%)','number'),field('commissionAmount','Nilai komisi','money'),
    field('payoutReference','Referensi pembayaran','text',false)
  ]),
  moduleDefinition('product-catalog-syndication','Sinkronisasi Katalog Produk','DATA MASTER',[
    reference('sku','Produk (SKU)','products'),field('productName','Nama produk'),field('channel','Kanal tujuan','select',true,salesChannelOptions),field('contentVersion','Versi konten'),
    field('scheduledOn','Jadwal publikasi','date'),field('publishedOn','Waktu publikasi','date',false),field('externalReference','Referensi kanal','text',false)
  ]),
  moduleDefinition('product-content-validation','Validasi Konten Produk','DATA MASTER',[
    reference('sku','Produk (SKU)','products'),field('productName','Nama produk'),field('channel','Kanal','select',true,salesChannelOptions),field('missingFields','Atribut belum lengkap','text',true),
    field('imageCount','Jumlah foto','number'),field('validationDate','Tanggal validasi','date'),field('notes','Catatan','text',false)
  ]),
  moduleDefinition('courier-claims','Klaim Biaya Kurir','PENJUALAN & KASIR',[
    field('carrier','Kurir'),field('trackingNumber','Nomor resi'),field('orderReference','Nomor pesanan'),
    field('claimType','Jenis klaim','select',true,[{value:'lost',label:'Hilang'},{value:'damaged',label:'Rusak'},{value:'late',label:'Terlambat'},{value:'fee',label:'Biaya tidak sesuai'}]),
    field('claimAmount','Nilai klaim','money'),field('submittedOn','Tanggal klaim','date'),field('caseReference','Nomor kasus kurir','text',false)
  ]),
  moduleDefinition('courier-rate-cards','Tarif Kurir','PENJUALAN & KASIR',[
    field('carrier','Kurir'),field('serviceLevel','Jenis layanan'),field('originZone','Zona asal'),field('destinationZone','Zona tujuan'),
    field('baseRate','Tarif dasar','money'),field('perKgRate','Tarif per kg','money'),field('validFrom','Berlaku mulai','date'),field('validTo','Berlaku sampai','date')
  ]),
  moduleDefinition('delivery-capacity','Kapasitas Pengiriman','OPERASIONAL TOKO',[
    field('branchName','Cabang'),field('serviceDate','Tanggal layanan','date'),field('timeSlot','Slot waktu'),
    field('capacityOrders','Kapasitas pesanan','number'),field('reservedOrders','Pesanan terpakai','number'),field('carrier','Kurir','text',false)
  ]),
  moduleDefinition('product-tax-mapping','Rekonsiliasi Pajak Produk','ACCOUNTING',[
    field('sku','SKU'),field('productName','Nama produk'),field('taxCode','Kode pajak'),field('jurisdiction','Wilayah pajak'),
    field('taxRate','Tarif pajak (%)','number'),field('validFrom','Berlaku mulai','date'),field('validTo','Berlaku sampai','date',false)
  ]),
  moduleDefinition('loyalty-liabilities','Liabilitas Poin Loyalty','ACCOUNTING',[
    field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),field('openingPoints','Saldo poin awal','number'),
    field('issuedPoints','Poin diterbitkan','number'),field('redeemedPoints','Poin digunakan','number'),field('closingLiability','Estimasi liabilitas','money'),field('journalReference','Referensi jurnal','text',false)
  ]),
  moduleDefinition('customer-retention','Analitik Retensi Pelanggan','PROMOSI & KANAL PENJUALAN',[
    field('cohortName','Nama cohort'),field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),
    field('customersAtStart','Pelanggan awal','number'),field('retainedCustomers','Pelanggan kembali','number'),field('campaignReference','Referensi kampanye','text',false),field('notes','Catatan','text',false)
  ]),
  moduleDefinition('supplier-promo-funding','Biaya Promosi Pemasok','PEMBELIAN & PEMASOK',[
    field('supplierName','Nama pemasok'),field('campaignName','Nama kampanye'),field('periodStart','Awal periode','date'),
    field('periodEnd','Akhir periode','date'),field('claimedAmount','Nilai klaim','money'),field('approvedAmount','Nilai disetujui','money'),field('evidenceReference','Referensi bukti','text',false)
  ]),
  moduleDefinition('inventory-shrinkage-analysis','Analisis Susut Stok','PERSEDIAAN & GUDANG',[
    field('branchName','Cabang'),field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),
    field('category','Kategori penyebab','select',true,[{value:'damage',label:'Rusak'},{value:'expiry',label:'Kedaluwarsa'},{value:'theft',label:'Kehilangan'},{value:'count_variance',label:'Selisih hitung'},{value:'other',label:'Lainnya'}]),
    field('skuOrCategory','SKU / kategori'),field('quantity','Jumlah susut','number'),field('costImpact','Dampak biaya','money'),field('rootCause','Akar penyebab','text',false)
  ]),
  moduleDefinition('branch-margin-benchmarks','Margin per Cabang','LAPORAN',[
    field('branchName','Cabang'),field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),
    field('netSales','Penjualan bersih','money'),field('costOfGoods','HPP','money'),field('operatingCost','Biaya operasional','money'),field('grossMarginRate','Margin kotor (%)','number'),field('notes','Catatan','text',false)
  ]),
  moduleDefinition('quotation-conversions','Konversi Penawaran ke Pesanan','PENJUALAN & KASIR',[
    field('quotationReference','Nomor penawaran'),field('customerName','Pelanggan'),field('quotedAmount','Nilai penawaran','money'),
    field('decision','Keputusan','select',true,[{value:'converted',label:'Dikonversi'},{value:'lost',label:'Tidak jadi'},{value:'expired',label:'Kedaluwarsa'}]),
    field('orderReference','Nomor pesanan','text',false),field('decidedOn','Tanggal keputusan','date'),field('reason','Alasan','text',false)
  ]),
  moduleDefinition('label-sync-monitor','Pemantauan Sinkronisasi Label','OPERASIONAL TOKO',[
    field('branchName','Cabang'),field('deviceGroup','Grup perangkat'),field('sku','SKU'),field('targetPrice','Harga target','money'),
    field('publishedOn','Dikirim pada','date'),field('acknowledgedOn','Konfirmasi perangkat','date',false),
    field('syncStatus','Status sinkronisasi','select',true,[{value:'queued',label:'Dalam antrean'},{value:'sent',label:'Terkirim'},{value:'confirmed',label:'Terkonfirmasi'},{value:'failed',label:'Gagal'}])
  ]),
  moduleDefinition('recall-execution','Eksekusi Recall Produk','RETUR & LAYANAN',[
    field('recallReference','Referensi recall'),field('skuOrLot','SKU / lot / serial'),field('productName','Produk'),
    field('branchName','Cabang'),field('stockHeld','Jumlah ditahan','number'),field('unitsReturned','Jumlah diretur','number'),
    field('customerNotified','Pelanggan dihubungi','number'),field('completedOn','Tanggal selesai','date',false)
  ]),
  moduleDefinition('franchise-royalty-payments','Pembayaran Royalti Franchise','ACCOUNTING',[
    field('franchisee','Nama franchisee'),field('period','Periode'),field('royaltyReference','Referensi royalti'),
    field('amountDue','Nilai terutang','money'),field('amountPaid','Nilai dibayar','money'),field('paidOn','Tanggal pembayaran','date',false),
    field('journalReference','Referensi jurnal','text',false)
  ]),
  moduleDefinition('b2b-invoice-settlements','Penutupan Tagihan B2B','ACCOUNTING',[
    field('invoiceReference','Nomor tagihan'),field('customerName','Pelanggan bisnis'),field('invoiceAmount','Nilai tagihan','money'),
    field('settledAmount','Nilai diterima','money'),field('paymentReference','Referensi pembayaran'),field('settledOn','Tanggal pelunasan','date'),
    field('journalReference','Referensi jurnal','text',false)
  ]),
  moduleDefinition('cash-deposit-settlements','Setelmen Setoran Kas','ACCOUNTING',[
    field('depositReference','Referensi setoran'),field('branchName','Cabang'),field('bagNumber','Nomor kantong'),
    field('expectedAmount','Nilai seharusnya','money'),field('bankAmount','Nilai masuk bank','money'),field('statementReference','Referensi mutasi'),
    field('settledOn','Tanggal rekonsiliasi','date'),field('varianceReason','Alasan selisih','text',false)
  ]),
  moduleDefinition('b2b-contract-pricing','Kontrak Harga Pelanggan B2B','PENJUALAN & KASIR',[
    field('customerName','Pelanggan bisnis'),field('contractReference','Nomor kontrak'),field('skuOrCategory','SKU / kategori'),
    field('price','Harga kontrak','money'),field('minimumVolume','Volume minimum','number'),field('validFrom','Berlaku mulai','date'),field('validTo','Berlaku sampai','date'),field('terms','Ketentuan','text',false)
  ]),
  moduleDefinition('sales-territory-quotas','Wilayah & Kuota Salesman','PENJUALAN & KASIR',[
    field('salesmanName','Salesman'),field('territory','Wilayah'),field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),
    field('salesQuota','Kuota penjualan','money'),field('customerTarget','Target pelanggan baru','number'),field('notes','Catatan','text',false)
  ]),
  moduleDefinition('bundle-margin-simulations','Simulasi Margin Bundel Produk','LAPORAN',[
    field('bundleName','Nama bundel'),field('skuList','SKU dan jumlah komponen'),field('sellingPrice','Harga jual bundel','money'),
    field('componentCost','Total biaya komponen','money'),field('discountAmount','Diskon','money'),field('simulatedMargin','Margin simulasi (%)','number'),field('scenarioDate','Tanggal simulasi','date')
  ]),
  moduleDefinition('supplier-leadtime-moq','Lead Time & MOQ Pemasok','PEMBELIAN & PEMASOK',[
    field('supplierName','Pemasok'),field('supplierSku','SKU pemasok'),field('leadTimeDays','Lead time (hari)','number'),field('minimumOrderQuantity','Minimum order','number'),
    field('reviewedOn','Tanggal tinjauan','date'),field('sourceReference','Referensi data','text',false),field('notes','Catatan','text',false)
  ]),
  moduleDefinition('replenishment-simulations','Simulasi Pengadaan Ulang','PERSEDIAAN & GUDANG',[
    field('branchName','Cabang'),field('sku','SKU'),field('productName','Produk'),field('onHand','Stok tersedia','number'),field('reorderPoint','Titik pesan ulang','number'),
    field('suggestedQuantity','Jumlah usulan','number'),field('estimatedCost','Estimasi biaya','money'),field('plannedOn','Tanggal rencana','date')
  ]),
  moduleDefinition('channel-content-health','Kesehatan Konten Katalog Kanal','DATA MASTER',[
    field('channel','Kanal penjualan','select',true,salesChannelOptions),reference('sku','Produk (SKU)','products'),field('productName','Produk'),field('completenessScore','Skor kelengkapan (%)','number'),
    field('imageScore','Skor gambar (%)','number'),field('issues','Masalah yang ditemukan','text',false),field('checkedOn','Tanggal pemeriksaan','date')
  ]),
  moduleDefinition('marketplace-commission-reconciliation','Rekonsiliasi Komisi Marketplace','ACCOUNTING',[
    field('marketplace','Marketplace'),field('settlementReference','Referensi setelmen'),field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),
    field('salesAmount','Nilai penjualan','money'),field('expectedCommission','Komisi kontrak','money'),field('chargedCommission','Komisi dibebankan','money'),field('variance','Selisih','money')
  ]),
  moduleDefinition('tax-invoice-export-reconciliation','Rekonsiliasi Ekspor Faktur Pajak','ACCOUNTING',[
    field('period','Masa pajak'),field('exportReference','Referensi ekspor'),field('invoiceCount','Jumlah faktur','number'),field('exportedCount','Jumlah berhasil diekspor','number'),
    field('totalTax','Total pajak','money'),field('reconciledOn','Tanggal rekonsiliasi','date'),field('issues','Catatan selisih','text',false)
  ]),
  moduleDefinition('return-risk-reviews','Tinjauan Risiko Retur','RETUR & LAYANAN',[
    field('customerReference','Referensi pelanggan'),field('returnReference','Nomor retur'),field('orderReference','Nomor pesanan'),
    field('riskReason','Alasan penandaan','select',true,[{value:'frequency',label:'Frekuensi tinggi'},{value:'value',label:'Nilai tinggi'},{value:'condition',label:'Kondisi barang'},{value:'policy',label:'Pola kebijakan'},{value:'other',label:'Lainnya'}]),
    field('riskScore','Skor risiko','number'),field('reviewedOn','Tanggal tinjauan','date'),field('reviewNotes','Catatan pemeriksa','text',false)
  ]),
  moduleDefinition('gift-registry-progress','Progres Gift Registry','DATA MASTER',[
    // Picking the registry fills its owner and event date.
    reference('registryReference','Gift registry','giftRegistries'),field('ownerName','Pemilik'),field('eventDate','Tanggal acara','date'),field('desiredItemCount','Jumlah item diinginkan','number'),
    field('purchasedItemCount','Jumlah item terbeli','number'),field('progressPercent','Progres (%)','number'),field('checkedOn','Tanggal pemeriksaan','date')
  ]),
  moduleDefinition('referral-payout-reconciliation','Rekonsiliasi Pembayaran Referral','ACCOUNTING',[
    field('programReference','Referensi program'),field('payoutBatch','Batch pembayaran'),field('eligibleRewards','Hadiah memenuhi syarat','number'),
    field('expectedAmount','Nilai yang diharapkan','money'),field('paidAmount','Nilai dibayar','money'),field('paymentReference','Referensi pembayaran','text',false),field('reconciledOn','Tanggal rekonsiliasi','date')
  ]),
  moduleDefinition('courier-route-sla','SLA Kurir per Rute','PENJUALAN & KASIR',[
    field('carrier','Kurir'),field('route','Rute'),field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),
    field('shipmentCount','Jumlah pengiriman','number'),field('onTimeCount','Tepat waktu','number'),field('targetSlaPercent','Target SLA (%)','number'),field('actualSlaPercent','SLA aktual (%)','number')
  ]),
  moduleDefinition('supplier-statement-matching','Pencocokan Rekening Koran Pemasok','ACCOUNTING',[
    field('supplierName','Pemasok'),field('statementReference','Referensi rekening koran'),field('statementDate','Tanggal rekening koran','date'),
    field('statementAmount','Nilai rekening koran','money'),field('matchedAmount','Nilai cocok','money'),field('unmatchedAmount','Nilai belum cocok','money'),field('notes','Catatan pencocokan','text',false)
  ]),
  moduleDefinition('blind-cash-counts','Penghitungan Kas Blind Count','PENJUALAN & KASIR',[
    field('branchName','Cabang'),field('registerCode','Register kasir'),field('countedBy','Petugas penghitung'),field('countedOn','Tanggal hitung','date'),
    field('countedAmount','Kas terhitung','money'),field('varianceAmount','Selisih kas','money'),field('sealReference','Referensi segel','text',false)
  ]),
  moduleDefinition('promotion-cannibalization','Analisis Dampak Silang Promosi','LAPORAN',[
    field('campaignName','Kampanye'),field('primarySku','SKU produk promosi'),field('affectedSku','SKU produk terdampak'),field('periodStart','Awal periode','date'),
    field('periodEnd','Akhir periode','date'),field('salesBefore','Penjualan sebelum','money'),field('salesDuring','Penjualan saat promosi','money'),field('estimatedImpact','Dampak estimasi','money'),field('notes','Catatan','text',false)
  ]),
  moduleDefinition('loyalty-expiry-forecast','Perkiraan Kedaluwarsa Poin Loyalty','ACCOUNTING',[
    field('forecastPeriod','Periode perkiraan'),field('expiryDate','Tanggal kedaluwarsa','date'),field('pointsExpiring','Poin akan kedaluwarsa','number'),
    field('estimatedLiability','Estimasi liabilitas','money'),field('customerCount','Jumlah pelanggan','number'),field('sourceReference','Referensi sumber','text',false)
  ]),
  moduleDefinition('branch-labor-planning','Perencanaan Biaya Tenaga Kerja Cabang','KARYAWAN & REKRUTMEN',[
    field('branchName','Cabang'),field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),field('forecastSales','Perkiraan penjualan','money'),
    field('plannedLaborCost','Biaya tenaga kerja terencana','money'),field('actualLaborCost','Biaya tenaga kerja aktual','money'),field('staffHours','Jam kerja terencana','number'),field('notes','Catatan','text',false)
  ]),
  moduleDefinition('product-recall-traceback','Telusur Balik Recall Produk','RETUR & LAYANAN',[
    field('recallReference','Referensi recall'),field('sku','SKU'),field('lotNumber','Nomor lot'),field('supplierName','Pemasok'),
    field('receivedQuantity','Jumlah diterima','number'),field('distributedQuantity','Jumlah didistribusikan','number'),field('branchList','Cabang terdampak'),field('tracebackOn','Tanggal telusur','date')
  ]),
  moduleDefinition('branch-launch-readiness','Kesiapan Pembukaan Cabang','OPERASIONAL TOKO',[
    field('branchName','Nama cabang'),field('plannedOpening','Rencana pembukaan','date'),field('readinessArea','Area kesiapan'),
    field('completionPercent','Penyelesaian (%)','number'),field('ownerName','Penanggung jawab'),field('blockers','Hambatan','text',false),field('checkedOn','Tanggal tinjauan','date')
  ]),
  moduleDefinition('product-substitution-approvals','Persetujuan Produk Pengganti','PERSEDIAAN & GUDANG',[
    field('branchName','Cabang'),field('requestedSku','SKU yang diminta'),field('substituteSku','SKU pengganti'),field('customerReference','Referensi pelanggan','text',false),
    field('reason','Alasan substitusi','select',true,[{value:'out_of_stock',label:'Stok kosong'},{value:'discontinued',label:'Produk dihentikan'},{value:'customer_request',label:'Permintaan pelanggan'},{value:'other',label:'Lainnya'}]),
    field('priceDifference','Selisih harga','money'),field('requestedOn','Tanggal permintaan','date'),field('notes','Catatan','text',false)
  ]),
  moduleDefinition('vendor-bank-change-verifications','Verifikasi Perubahan Rekening Pemasok','ACCOUNTING',[
    field('supplierName','Pemasok'),field('supplierCode','Kode pemasok'),field('requestReference','Referensi permintaan'),field('requestedOn','Tanggal permintaan','date'),
    field('oldAccountLast4','4 digit akhir rekening lama'),field('newAccountLast4','4 digit akhir rekening baru'),field('verificationMethod','Metode verifikasi'),field('verifiedBy','Diverifikasi oleh'),field('verifiedOn','Tanggal verifikasi','date')
  ]),
  moduleDefinition('b2b-credit-limit-reviews','Tinjauan Batas Kredit B2B','ACCOUNTING',[
    field('customerName','Pelanggan bisnis'),field('customerCode','Kode pelanggan'),field('currentLimit','Batas kredit saat ini','money'),field('requestedLimit','Batas kredit usulan','money'),
    field('outstandingBalance','Saldo piutang','money'),field('reviewedOn','Tanggal tinjauan','date'),field('riskNotes','Catatan risiko','text',false)
  ]),
  moduleDefinition('customer-payment-promises','Komitmen Pembayaran Pelanggan','ACCOUNTING',[
    field('customerName','Pelanggan'),field('invoiceReference','Nomor faktur'),field('outstandingAmount','Saldo terutang','money'),field('promisedAmount','Nilai janji bayar','money'),
    field('promisedOn','Tanggal janji bayar','date'),field('contactName','Kontak pelanggan','text',false),field('followUpNotes','Catatan tindak lanjut','text',false)
  ]),
  moduleDefinition('payment-gateway-fee-reconciliation','Rekonsiliasi Biaya Payment Gateway','ACCOUNTING',[
    field('provider','Penyedia pembayaran'),field('settlementReference','Referensi setelmen'),field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),
    field('transactionCount','Jumlah transaksi','number'),field('grossAmount','Nilai bruto','money'),field('expectedFee','Biaya seharusnya','money'),field('chargedFee','Biaya terpotong','money'),field('variance','Selisih','money')
  ]),
  moduleDefinition('supplier-quality-corrective-actions','Tindakan Korektif Mutu Pemasok','PEMBELIAN & PEMASOK',[
    field('supplierName','Pemasok'),field('issueReference','Referensi temuan'),field('issueType','Jenis temuan'),field('severity','Tingkat keparahan','select',true,[{value:'low',label:'Rendah'},{value:'medium',label:'Sedang'},{value:'high',label:'Tinggi'},{value:'critical',label:'Kritis'}]),
    field('correctiveAction','Tindakan korektif'),field('ownerName','Penanggung jawab'),field('dueDate','Batas waktu','date'),field('closedOn','Tanggal selesai','date',false)
  ]),
  moduleDefinition('cold-chain-excursion-response','Respons Penyimpangan Rantai Dingin','OPERASIONAL TOKO',[
    field('branchName','Cabang'),field('equipmentName','Peralatan'),field('productOrLot','Produk / lot terdampak'),field('excursionStarted','Mulai penyimpangan','date'),field('excursionEnded','Selesai penyimpangan','date',false),
    field('minTemperature','Suhu minimum','number'),field('maxTemperature','Suhu maksimum','number'),field('disposition','Keputusan barang'),field('actionTaken','Tindakan penanganan')
  ]),
  moduleDefinition('expiry-markdown-approvals','Persetujuan Diskon Produk Mendekati Kedaluwarsa','PERSEDIAAN & GUDANG',[
    field('branchName','Cabang'),field('sku','SKU'),field('productName','Produk'),field('expiryDate','Tanggal kedaluwarsa','date'),field('quantity','Jumlah stok','number'),
    field('currentPrice','Harga saat ini','money'),field('proposedPrice','Harga usulan','money'),field('markdownReason','Alasan diskon','text',true)
  ]),
  moduleDefinition('pos-price-override-reviews','Tinjauan Perubahan Harga POS','PENJUALAN & KASIR',[
    field('branchName','Cabang'),field('registerCode','Register kasir'),field('saleReference','Nomor transaksi'),field('sku','SKU'),field('standardPrice','Harga standar','money'),
    field('overridePrice','Harga override','money'),field('cashierName','Kasir'),field('overrideReason','Alasan perubahan'),field('occurredOn','Tanggal kejadian','date')
  ]),
  moduleDefinition('offline-sales-sync-reconciliation','Rekonsiliasi Sinkronisasi Penjualan Offline','PENJUALAN & KASIR',[
    field('branchName','Cabang'),field('deviceReference','Perangkat'),field('syncBatch','Batch sinkronisasi'),field('offlineFrom','Mulai offline','date'),field('syncedOn','Waktu sinkronisasi','date'),
    field('localTransactionCount','Transaksi lokal','number'),field('serverTransactionCount','Transaksi server','number'),field('unmatchedReferences','Referensi belum cocok','text',false)
  ]),
  moduleDefinition('customer-consent-suppression-audits','Audit Pengecualian Persetujuan Pemasaran','PROMOSI & KANAL PENJUALAN',[
    field('campaignReference','Referensi kampanye'),field('audienceSource','Sumber audiens'),field('audienceCount','Jumlah audiens','number'),field('suppressedCount','Jumlah dikecualikan','number'),
    field('consentCheckedOn','Tanggal pemeriksaan persetujuan','date'),field('auditReference','Referensi audit'),field('notes','Catatan','text',false)
  ]),
  moduleDefinition('employee-credential-renewals','Perpanjangan Kredensial Karyawan','KARYAWAN & REKRUTMEN',[
    field('employeeName','Nama karyawan'),field('employeeCode','Kode karyawan'),field('credentialName','Nama kredensial'),field('expiresOn','Tanggal kedaluwarsa','date'),
    field('renewalDueOn','Batas perpanjangan','date'),field('renewalStatus','Status perpanjangan','select',true,[{value:'not_started',label:'Belum dimulai'},{value:'in_progress',label:'Berjalan'},{value:'completed',label:'Selesai'},{value:'blocked',label:'Terhambat'}]),field('evidenceReference','Referensi bukti','text',false)
  ]),
  moduleDefinition('assortment-coverage-reviews','Tinjauan Cakupan Assortment','DATA MASTER',[
    reference('branchName','Cabang','branches'),reference('category','Kategori','categories'),field('assortmentPeriod','Periode assortment'),field('activeSkuCount','Jumlah SKU aktif','number'),field('targetSkuCount','Target SKU','number'),
    field('coveragePercent','Cakupan (%)','number'),field('missingSegments','Segmen belum tersedia','text',false),field('reviewedOn','Tanggal tinjauan','date')
  ]),
  moduleDefinition('basket-analysis-reports','Laporan Analisis Keranjang Belanja','LAPORAN',[
    field('reportName','Nama laporan'),field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),field('transactionCount','Jumlah transaksi','number'),
    field('primarySku','SKU utama'),field('associatedSku','SKU terkait'),field('associationRate','Tingkat asosiasi (%)','number'),field('insightNotes','Temuan','text',false)
  ]),
  moduleDefinition('branch-opening-checklists','Checklist Pembukaan Cabang','OPERASIONAL TOKO',[
    field('branchName','Cabang'),field('plannedOpening','Rencana pembukaan','date'),field('checklistArea','Area checklist'),field('taskName','Tugas'),field('ownerName','Penanggung jawab'),
    field('dueDate','Batas waktu','date'),field('completionStatus','Status','select',true,[{value:'not_started',label:'Belum mulai'},{value:'in_progress',label:'Berjalan'},{value:'done',label:'Selesai'},{value:'blocked',label:'Terhambat'}]),field('evidenceReference','Referensi bukti','text',false)
  ]),
  moduleDefinition('store-accessibility-inspections','Inspeksi Aksesibilitas Toko','OPERASIONAL TOKO',[
    field('branchName','Cabang'),field('inspectedOn','Tanggal inspeksi','date'),field('inspectionArea','Area inspeksi'),field('finding','Temuan'),field('severity','Tingkat','select',true,[{value:'low',label:'Rendah'},{value:'medium',label:'Sedang'},{value:'high',label:'Tinggi'}]),
    field('correctiveAction','Tindakan perbaikan','text',false),field('ownerName','Penanggung jawab','text',false),field('dueDate','Batas waktu','date',false)
  ]),
  moduleDefinition('packaging-compliance-reports','Pelaporan Kepatuhan Kemasan','TATA KELOLA',[
    field('productName','Produk'),field('sku','SKU'),field('packagingType','Jenis kemasan'),field('materialComposition','Komposisi bahan'),field('recyclablePercent','Persentase dapat didaur ulang (%)','number'),
    field('complianceStandard','Standar kepatuhan'),field('reportingPeriod','Periode pelaporan'),field('evidenceReference','Referensi bukti','text',false)
  ]),
  moduleDefinition('warranty-claim-triage','Triage Klaim Garansi','RETUR & LAYANAN',[
    field('claimReference','Nomor klaim'),field('customerName','Pelanggan'),field('sku','SKU'),field('serialNumber','Nomor seri'),field('purchaseDate','Tanggal pembelian','date'),
    field('issueDescription','Deskripsi masalah'),field('triageDecision','Keputusan triage','select',true,[{value:'repair',label:'Perbaikan'},{value:'replace',label:'Penggantian'},{value:'reject',label:'Ditolak'},{value:'more_info',label:'Butuh informasi'}]),field('reviewedOn','Tanggal pemeriksaan','date')
  ]),
  moduleDefinition('supplier-scorecard-reviews','Tinjauan Kartu Skor Pemasok','PEMBELIAN & PEMASOK',[
    field('supplierName','Pemasok'),field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),field('qualityScore','Skor mutu','number'),field('deliveryScore','Skor pengiriman','number'),
    field('serviceScore','Skor layanan','number'),field('overallScore','Skor keseluruhan','number'),field('improvementPlan','Rencana perbaikan','text',false)
  ]),
  moduleDefinition('cash-variance-investigations','Investigasi Selisih Kas','PENJUALAN & KASIR',[
    field('branchName','Cabang'),field('registerCode','Register kasir'),field('countReference','Referensi penghitungan'),field('varianceAmount','Nilai selisih','money'),field('investigationOwner','Penyelidik'),
    field('rootCause','Akar penyebab'),field('correctiveAction','Tindakan korektif','text',false),field('investigatedOn','Tanggal investigasi','date')
  ]),
  moduleDefinition('product-margin-exception-reviews','Tinjauan Penyimpangan Margin Produk','LAPORAN',[
    field('sku','SKU'),field('productName','Produk'),field('branchName','Cabang'),field('period','Periode'),field('expectedMargin','Margin target (%)','number'),
    field('actualMargin','Margin aktual (%)','number'),field('varianceReason','Alasan penyimpangan'),field('actionPlan','Rencana tindakan','text',false),field('reviewedOn','Tanggal tinjauan','date')
  ]),
  moduleDefinition('supplier-onboarding-due-diligence','Uji Tuntas Pemasok Baru','PEMBELIAN & PEMASOK',[
    field('supplierName','Nama pemasok'),field('supplierCode','Kode pemasok'),field('businessLicenseReference','Referensi izin usaha'),field('taxIdReference','Referensi NPWP'),
    field('bankVerified','Rekening terverifikasi','select',true,[{value:'yes',label:'Ya'},{value:'no',label:'Tidak'}]),field('riskLevel','Tingkat risiko','select',true,[{value:'low',label:'Rendah'},{value:'medium',label:'Sedang'},{value:'high',label:'Tinggi'}]),field('reviewedOn','Tanggal tinjauan','date'),field('notes','Catatan','text',false)
  ]),
  moduleDefinition('purchase-price-variance-reviews','Tinjauan Selisih Harga Pembelian','PEMBELIAN & PEMASOK',[
    field('purchaseOrderReference','Nomor PO'),field('supplierName','Pemasok'),field('sku','SKU'),field('contractPrice','Harga kontrak','money'),field('invoicePrice','Harga faktur','money'),
    field('varianceAmount','Nilai selisih','money'),field('varianceReason','Alasan selisih'),field('reviewedOn','Tanggal tinjauan','date')
  ]),
  moduleDefinition('inbound-receiving-discrepancies','Selisih Penerimaan Barang','PERSEDIAAN & GUDANG',[
    field('purchaseOrderReference','Nomor PO'),field('supplierName','Pemasok'),field('deliveryReference','Referensi pengiriman'),field('sku','SKU'),field('orderedQuantity','Jumlah dipesan','number'),
    field('receivedQuantity','Jumlah diterima','number'),field('damagedQuantity','Jumlah rusak','number'),field('evidenceReference','Referensi bukti','text',false),field('reportedOn','Tanggal laporan','date')
  ]),
  moduleDefinition('warehouse-slotting-reviews','Tinjauan Penempatan Slot Gudang','PERSEDIAAN & GUDANG',[
    field('warehouseName','Gudang'),field('sku','SKU'),field('productName','Produk'),field('currentLocation','Lokasi sekarang'),field('proposedLocation','Lokasi usulan'),
    field('movementFrequency','Frekuensi pergerakan','number'),field('spaceRequirement','Kebutuhan ruang'),field('reviewedOn','Tanggal tinjauan','date'),field('notes','Catatan','text',false)
  ]),
  moduleDefinition('cycle-count-variance-investigations','Investigasi Selisih Stock Count','PERSEDIAAN & GUDANG',[
    field('branchName','Cabang'),field('countReference','Referensi stock count'),field('sku','SKU'),field('systemQuantity','Stok sistem','number'),field('countedQuantity','Hasil hitung','number'),
    field('varianceQuantity','Selisih jumlah','number'),field('rootCause','Akar penyebab'),field('investigator','Petugas investigasi'),field('investigatedOn','Tanggal investigasi','date')
  ]),
  moduleDefinition('interbranch-transfer-exceptions','Pengecualian Transfer Antar Cabang','PERSEDIAAN & GUDANG',[
    field('transferReference','Nomor transfer'),field('sourceBranch','Cabang asal'),field('destinationBranch','Cabang tujuan'),field('sku','SKU'),field('shippedQuantity','Jumlah dikirim','number'),
    field('receivedQuantity','Jumlah diterima','number'),field('exceptionType','Jenis pengecualian'),field('resolution','Penyelesaian','text',false),field('reviewedOn','Tanggal tinjauan','date')
  ]),
  moduleDefinition('aged-inventory-disposition','Rencana Penanganan Stok Usang','PERSEDIAAN & GUDANG',[
    field('branchName','Cabang'),field('sku','SKU'),field('productName','Produk'),field('ageDays','Usia stok (hari)','number'),field('quantity','Jumlah stok','number'),
    field('stockValue','Nilai stok','money'),field('disposition','Rencana penanganan','select',true,[{value:'markdown',label:'Diskon'},{value:'return',label:'Retur pemasok'},{value:'transfer',label:'Transfer cabang'},{value:'write_off',label:'Hapus buku'}]),field('plannedOn','Tanggal rencana','date')
  ]),
  moduleDefinition('out-of-stock-lost-sales','Estimasi Penjualan Hilang karena Stok Kosong','LAPORAN',[
    field('branchName','Cabang'),field('sku','SKU'),field('productName','Produk'),field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),
    field('outOfStockHours','Jam stok kosong','number'),field('estimatedMissedUnits','Estimasi unit terlewat','number'),field('estimatedLostRevenue','Estimasi pendapatan hilang','money'),field('methodology','Metode estimasi','text',false)
  ]),
  moduleDefinition('shelf-replenishment-verifications','Verifikasi Pengisian Ulang Rak','OPERASIONAL TOKO',[
    field('branchName','Cabang'),field('sku','SKU'),field('shelfLocation','Lokasi rak'),field('taskReference','Referensi tugas'),field('requestedQuantity','Jumlah diminta','number'),
    field('replenishedQuantity','Jumlah diisi','number'),field('completedBy','Petugas'),field('completedOn','Tanggal selesai','date'),field('exceptionNote','Catatan kendala','text',false)
  ]),
  moduleDefinition('click-collect-readiness','Kesiapan Pesanan Ambil di Toko','PENJUALAN & KASIR',[
    field('orderReference','Nomor pesanan'),field('branchName','Cabang pengambilan'),field('customerName','Pelanggan'),field('promisedWindow','Jadwal pengambilan'),
    field('itemsPicked','Item disiapkan','number'),field('itemsTotal','Total item','number'),field('readyOn','Siap diambil pada','date',false),field('handoverNotes','Catatan serah terima','text',false)
  ]),
  moduleDefinition('failed-delivery-redelivery','Pengiriman Gagal & Jadwal Ulang','PENJUALAN & KASIR',[
    field('orderReference','Nomor pesanan'),field('trackingNumber','Nomor resi'),field('carrier','Kurir'),field('failedOn','Tanggal gagal kirim','date'),field('failureReason','Alasan gagal'),
    field('redeliveryDate','Jadwal ulang','date',false),field('customerContact','Kontak pelanggan','text',false),field('resolutionStatus','Status penyelesaian','select',true,[{value:'pending',label:'Menunggu'},{value:'rescheduled',label:'Dijadwalkan ulang'},{value:'returned',label:'Dikembalikan'},{value:'resolved',label:'Selesai'}])
  ]),
  moduleDefinition('customer-complaint-root-cause','Analisis Akar Masalah Keluhan Pelanggan','RETUR & LAYANAN',[
    field('ticketReference','Nomor tiket'),field('customerReference','Referensi pelanggan'),field('channel','Kanal keluhan'),field('category','Kategori keluhan'),field('rootCause','Akar masalah'),
    field('affectedOrders','Jumlah pesanan terdampak','number'),field('correctiveAction','Tindakan korektif'),field('ownerName','Penanggung jawab'),field('reviewedOn','Tanggal tinjauan','date')
  ]),
  moduleDefinition('refund-payment-reconciliation','Rekonsiliasi Pembayaran Refund','ACCOUNTING',[
    field('refundReference','Referensi refund'),field('saleReference','Nomor transaksi'),field('paymentProvider','Penyedia pembayaran'),field('refundAmount','Nilai refund','money'),
    field('expectedOn','Tanggal seharusnya','date'),field('settledOn','Tanggal dibayar','date',false),field('providerReference','Referensi penyedia','text',false),field('reconciliationStatus','Status rekonsiliasi','select',true,[{value:'matched',label:'Cocok'},{value:'pending',label:'Menunggu'},{value:'variance',label:'Selisih'}])
  ]),
  moduleDefinition('promotion-eligibility-audits','Audit Kelayakan Promosi','PROMOSI & KANAL PENJUALAN',[
    field('campaignName','Nama kampanye'),field('promotionReference','Referensi promosi'),field('customerSegment','Segmen pelanggan'),field('eligibilityRule','Aturan kelayakan'),
    field('eligibleCount','Jumlah memenuhi syarat','number'),field('sampledCount','Sampel diperiksa','number'),field('exceptionCount','Jumlah pengecualian','number'),field('auditedOn','Tanggal audit','date')
  ]),
  moduleDefinition('promotion-accrual-close','Rekonsiliasi Akrual Promosi','ACCOUNTING',[
    field('campaignName','Nama kampanye'),field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),field('budgetAmount','Anggaran promosi','money'),
    field('accruedAmount','Nilai akrual','money'),field('actualAmount','Biaya aktual','money'),field('varianceAmount','Selisih','money'),field('journalReference','Referensi jurnal','text',false)
  ]),
  moduleDefinition('branch-lease-obligations','Kewajiban Sewa Cabang','ACCOUNTING',[
    field('branchName','Cabang'),field('landlordName','Pemilik properti'),field('leaseReference','Referensi kontrak'),field('rentAmount','Nilai sewa','money'),
    field('paymentFrequency','Frekuensi pembayaran'),field('nextDueDate','Jatuh tempo berikutnya','date'),field('leaseEndDate','Akhir kontrak','date'),field('renewalNoticeDate','Batas pemberitahuan perpanjangan','date',false)
  ]),
  moduleDefinition('equipment-downtime-incidents','Insiden Downtime Peralatan','PRODUKSI',[
    field('branchName','Cabang / lokasi'),field('equipmentName','Nama peralatan'),field('assetReference','Nomor aset'),field('incidentStarted','Waktu mulai','date'),field('restoredOn','Waktu pulih','date',false),
    field('downtimeHours','Lama downtime (jam)','number'),field('productionImpact','Dampak operasional','text',true),field('rootCause','Akar penyebab','text',false),field('workOrderReference','Referensi work order','text',false)
  ]),
  moduleDefinition('workforce-training-completion','Penyelesaian Pelatihan Karyawan','KARYAWAN & REKRUTMEN',[
    field('employeeName','Nama karyawan'),field('employeeCode','Kode karyawan'),field('trainingName','Nama pelatihan'),field('requiredBy','Batas penyelesaian','date'),
    field('completedOn','Tanggal selesai','date',false),field('completionStatus','Status','select',true,[{value:'not_started',label:'Belum mulai'},{value:'in_progress',label:'Berjalan'},{value:'completed',label:'Selesai'},{value:'overdue',label:'Terlambat'}]),field('evidenceReference','Referensi bukti','text',false)
  ]),
  moduleDefinition('data-retention-deletion-verifications','Verifikasi Penghapusan Data Retensi','TATA KELOLA',[
    field('requestReference','Referensi permintaan'),field('subjectReference','Referensi subjek data'),field('dataCategory','Kategori data'),field('retentionRule','Aturan retensi'),
    field('eligibleOn','Tanggal memenuhi syarat','date'),field('deletedOn','Tanggal penghapusan','date',false),field('verificationMethod','Metode verifikasi'),field('verifiedBy','Diverifikasi oleh'),field('evidenceReference','Referensi bukti','text',false)
  ]),
  moduleDefinition('privileged-access-recertifications','Sertifikasi Ulang Hak Akses Istimewa','TATA KELOLA',[
    field('userName','Nama pengguna'),field('userReference','ID pengguna'),field('systemName','Sistem'),field('accessRole','Peran akses'),field('accessOwner','Pemilik akses'),
    field('reviewedOn','Tanggal tinjauan','date'),field('decision','Keputusan','select',true,[{value:'retain',label:'Pertahankan'},{value:'revoke',label:'Cabut'},{value:'modify',label:'Ubah'}]),field('reviewNote','Catatan tinjauan','text',false)
  ]),
  moduleDefinition('supplier-invoice-dispute-resolutions','Penyelesaian Sengketa Faktur Pemasok','ACCOUNTING',[
    field('supplierName','Pemasok'),field('invoiceReference','Nomor faktur'),field('purchaseOrderReference','Nomor PO'),field('disputeType','Jenis sengketa'),field('disputedAmount','Nilai sengketa','money'),
    field('openedOn','Tanggal dibuka','date'),field('resolution','Penyelesaian','text',false),field('resolvedOn','Tanggal selesai','date',false)
  ]),
  moduleDefinition('supplier-early-payment-discounts','Analisis Diskon Pembayaran Awal Pemasok','ACCOUNTING',[
    field('supplierName','Pemasok'),field('invoiceReference','Nomor faktur'),field('invoiceAmount','Nilai faktur','money'),field('discountRate','Tarif diskon (%)','number'),
    field('discountAmount','Nilai diskon','money'),field('paymentDueDate','Jatuh tempo','date'),field('discountDeadline','Batas diskon','date'),field('decision','Keputusan','select',true,[{value:'take',label:'Ambil diskon'},{value:'skip',label:'Lewati'}])
  ]),
  moduleDefinition('supplier-debit-note-claims','Klaim Debit Note Pemasok','PEMBELIAN & PEMASOK',[
    field('supplierName','Pemasok'),field('debitNoteReference','Nomor debit note'),field('purchaseOrderReference','Nomor PO'),field('claimReason','Alasan klaim'),
    field('claimAmount','Nilai klaim','money'),field('issuedOn','Tanggal diterbitkan','date'),field('evidenceReference','Referensi bukti','text',false),field('claimStatus','Status','select',true,[{value:'draft',label:'Draft'},{value:'submitted',label:'Diajukan'},{value:'accepted',label:'Diterima'},{value:'rejected',label:'Ditolak'}])
  ]),
  moduleDefinition('procurement-contract-renewals','Perpanjangan Kontrak Pengadaan','PEMBELIAN & PEMASOK',[
    field('supplierName','Pemasok'),field('contractReference','Referensi kontrak'),field('contractOwner','Pemilik kontrak'),field('expiresOn','Tanggal berakhir','date'),
    field('noticeDeadline','Batas pemberitahuan','date'),field('renewalDecision','Keputusan perpanjangan','select',true,[{value:'renew',label:'Perpanjang'},{value:'renegotiate',label:'Negosiasi ulang'},{value:'expire',label:'Akhiri'}]),field('nextAction','Tindakan berikutnya'),field('notes','Catatan','text',false)
  ]),
  moduleDefinition('warehouse-putaway-verifications','Verifikasi Putaway Gudang','PERSEDIAAN & GUDANG',[
    field('warehouseName','Gudang'),field('receiptReference','Referensi penerimaan'),field('sku','SKU'),field('quantity','Jumlah','number'),field('suggestedBin','Lokasi usulan'),
    field('actualBin','Lokasi aktual'),field('verifiedBy','Petugas verifikasi'),field('verifiedOn','Tanggal verifikasi','date'),field('exceptionNote','Catatan pengecualian','text',false)
  ]),
  moduleDefinition('fefo-compliance-audits','Audit Kepatuhan FEFO','PERSEDIAAN & GUDANG',[
    field('branchName','Cabang'),field('sku','SKU'),field('productName','Produk'),field('lotPicked','Lot yang diambil'),field('oldestAvailableLot','Lot tertua tersedia'),
    field('expiryPicked','Kedaluwarsa lot terambil','date'),field('expiryOldest','Kedaluwarsa lot tertua','date'),field('compliant','Sesuai FEFO','select',true,[{value:'yes',label:'Ya'},{value:'no',label:'Tidak'}]),field('auditedOn','Tanggal audit','date')
  ]),
  moduleDefinition('transfer-cost-allocations','Alokasi Biaya Transfer Stok','ACCOUNTING',[
    field('transferReference','Nomor transfer'),field('sourceBranch','Cabang asal'),field('destinationBranch','Cabang tujuan'),field('freightAmount','Biaya angkut','money'),
    field('handlingAmount','Biaya penanganan','money'),field('allocationBasis','Dasar alokasi'),field('allocatedOn','Tanggal alokasi','date'),field('journalReference','Referensi jurnal','text',false)
  ]),
  moduleDefinition('order-cancellation-recovery','Pemulihan Pesanan Dibatalkan','PENJUALAN & KASIR',[
    field('orderReference','Nomor pesanan'),field('customerName','Pelanggan'),field('cancelledOn','Tanggal pembatalan','date'),field('cancellationReason','Alasan pembatalan'),
    field('recoverableAmount','Nilai yang bisa dipulihkan','money'),field('recoveryAction','Tindakan pemulihan'),field('ownerName','Penanggung jawab'),field('outcome','Hasil tindak lanjut','text',false)
  ]),
  moduleDefinition('split-shipment-controls','Kontrol Pengiriman Parsial','PENJUALAN & KASIR',[
    field('orderReference','Nomor pesanan'),field('customerName','Pelanggan'),field('branchName','Cabang pemenuhan'),field('totalLines','Jumlah baris pesanan','number'),
    field('shippedLines','Baris terkirim','number'),field('backorderLines','Baris tertunda','number'),field('customerNotifiedOn','Pelanggan diberi tahu','date',false),field('followUpDate','Tanggal tindak lanjut','date',false)
  ]),
  moduleDefinition('pickup-no-show-resolutions','Penanganan Pelanggan Tidak Hadir Saat Pickup','PENJUALAN & KASIR',[
    field('orderReference','Nomor pesanan'),field('branchName','Cabang'),field('customerName','Pelanggan'),field('pickupDeadline','Batas pengambilan','date'),field('attemptCount','Jumlah upaya kontak','number'),
    field('contactedOn','Tanggal dihubungi','date',false),field('resolution','Penyelesaian','select',true,[{value:'reschedule',label:'Jadwalkan ulang'},{value:'cancel',label:'Batalkan'},{value:'hold',label:'Tahan pesanan'}]),field('notes','Catatan','text',false)
  ]),
  moduleDefinition('delivery-preference-exceptions','Pengecualian Preferensi Pengiriman','PENJUALAN & KASIR',[
    field('orderReference','Nomor pesanan'),field('customerName','Pelanggan'),field('requestedWindow','Waktu pilihan pelanggan'),field('availableWindow','Waktu tersedia'),
    field('exceptionReason','Alasan pengecualian'),field('customerApproved','Disetujui pelanggan','select',true,[{value:'yes',label:'Ya'},{value:'no',label:'Tidak'}]),field('confirmedOn','Tanggal konfirmasi','date'),field('notes','Catatan','text',false)
  ]),
  moduleDefinition('reservation-conflict-reviews','Tinjauan Konflik Reservasi Stok','PERSEDIAAN & GUDANG',[
    field('sku','SKU'),field('branchName','Cabang'),field('reservationReferences','Referensi reservasi terdampak'),field('availableQuantity','Stok tersedia','number'),field('reservedQuantity','Stok terpesan','number'),
    field('conflictReason','Alasan konflik'),field('resolution','Penyelesaian'),field('reviewedOn','Tanggal tinjauan','date')
  ]),
  moduleDefinition('promotion-post-campaign-reviews','Evaluasi Promosi Pasca Kampanye','PROMOSI & KANAL PENJUALAN',[
    field('campaignName','Nama kampanye'),field('campaignReference','Referensi kampanye'),field('periodStart','Awal periode','date'),field('periodEnd','Akhir periode','date'),
    field('incrementalSales','Penjualan tambahan','money'),field('campaignCost','Biaya kampanye','money'),field('redemptionCount','Jumlah penukaran','number'),field('roiPercent','ROI (%)','number'),field('learnings','Pembelajaran','text',false)
  ]),
  moduleDefinition('loyalty-redemption-exceptions','Pengecualian Penukaran Poin Loyalty','PROMOSI & KANAL PENJUALAN',[
    field('customerReference','Referensi pelanggan'),field('transactionReference','Referensi transaksi'),field('pointsRequested','Poin diminta','number'),field('pointsAvailable','Poin tersedia','number'),
    field('exceptionType','Jenis pengecualian'),field('resolution','Keputusan','select',true,[{value:'approve','label':'Setujui'},{value:'deny','label':'Tolak'},{value:'escalate','label':'Eskalasi'}]),field('reviewedBy','Peninjau'),field('reviewedOn','Tanggal tinjauan','date')
  ]),
  moduleDefinition('customer-duplicate-merge-reviews','Tinjauan Penggabungan Akun Pelanggan Duplikat','DATA MASTER',[
    reference('primaryCustomerReference','Akun utama (pelanggan)','customers'),reference('duplicateCustomerReference','Akun duplikat (pelanggan)','customers'),field('matchReason','Dasar kecocokan'),field('matchedFields','Atribut yang cocok'),
    field('consentImpact','Dampak persetujuan'),field('decision','Keputusan','select',true,[{value:'merge',label:'Gabungkan'},{value:'keep_separate',label:'Pisahkan'},{value:'investigate',label:'Investigasi'}]),field('reviewedOn','Tanggal tinjauan','date'),field('notes','Catatan','text',false)
  ]),
  moduleDefinition('employee-overtime-approvals','Persetujuan Lembur Karyawan','KARYAWAN & REKRUTMEN',[
    field('employeeName','Nama karyawan'),field('employeeCode','Kode karyawan'),field('branchName','Cabang'),field('workDate','Tanggal kerja','date'),field('regularHours','Jam reguler','number'),
    field('overtimeHours','Jam lembur','number'),field('reason','Alasan lembur'),field('approvedBy','Penyetuju','text',false),field('approvalStatus','Status','select',true,[{value:'pending',label:'Menunggu'},{value:'approved',label:'Disetujui'},{value:'rejected',label:'Ditolak'}])
  ]),
  moduleDefinition('contractor-invoice-validations','Validasi Tagihan Kontraktor','ACCOUNTING',[
    field('contractorName','Nama kontraktor'),field('contractReference','Referensi kontrak'),field('invoiceReference','Nomor tagihan'),field('servicePeriod','Periode layanan'),
    field('contractAmount','Nilai kontrak','money'),field('invoiceAmount','Nilai tagihan','money'),field('workEvidenceReference','Referensi bukti pekerjaan','text',false),field('validatedOn','Tanggal validasi','date')
  ]),
  moduleDefinition('store-emergency-drills','Simulasi Tanggap Darurat Toko','OPERASIONAL TOKO',[
    field('branchName','Cabang'),field('drillType','Jenis simulasi','select',true,[{value:'fire',label:'Kebakaran'},{value:'earthquake',label:'Gempa'},{value:'medical',label:'Medis'},{value:'security',label:'Keamanan'},{value:'other',label:'Lainnya'}]),
    field('conductedOn','Tanggal simulasi','date'),field('participants','Jumlah peserta','number'),field('evacuationMinutes','Waktu evakuasi (menit)','number'),field('observations','Temuan','text',false),field('actionPlan','Rencana tindak lanjut','text',false)
  ]),
  moduleDefinition('branch-pest-control-logs','Log Pengendalian Hama Cabang','OPERASIONAL TOKO',[
    field('branchName','Cabang'),field('vendorName','Penyedia jasa','text',false),field('inspectionOn','Tanggal inspeksi','date'),field('area','Area pemeriksaan'),field('pestType','Jenis hama','text',false),
    field('activityLevel','Tingkat aktivitas','select',true,[{value:'none',label:'Tidak ada'},{value:'low',label:'Rendah'},{value:'medium',label:'Sedang'},{value:'high',label:'Tinggi'}]),field('treatment','Penanganan','text',false),field('nextVisit','Kunjungan berikutnya','date',false)
  ]),
  moduleDefinition('food-safety-allergen-audits','Audit Keamanan Pangan & Alergen','KUALITAS & IMPOR',[
    field('branchName','Cabang'),field('productOrMenu','Produk / menu'),field('allergen','Alergen'),field('handlingArea','Area penanganan'),field('crossContactRisk','Risiko kontaminasi silang','select',true,[{value:'low',label:'Rendah'},{value:'medium',label:'Sedang'},{value:'high',label:'Tinggi'}]),
    field('controlObserved','Kontrol yang diamati'),field('correctiveAction','Tindakan korektif','text',false),field('auditedOn','Tanggal audit','date')
  ]),
  ...operationalRegisterCandidateCatalog.map(([key,label,group,profile]) =>
    moduleDefinition(key,label,group,candidateFields[profile]())
  )
];

const moduleByKey = new Map(operationalRegisterModules.map((item) => [item.key, item]));

export function getOperationalRegisterModule(key) {
  const module = moduleByKey.get(key);
  if (!module) throw new AppError(404, 'OPERATIONAL_MODULE_NOT_FOUND', 'Modul operasional tidak ditemukan');
  return module;
}
