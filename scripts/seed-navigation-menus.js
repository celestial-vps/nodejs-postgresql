import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { sequelize } from '../src/config/database.js';
import { operationalRegisterModules } from '../src/config/operational-register-modules.js';

const seededRoleCodes = ['admin', 'kasir', 'salesman', 'customer'];
const catalogPath = fileURLToPath(new URL('./navigation-menu-seed.json', import.meta.url));

function accessForRole(roleCode, item) {
  if (roleCode === 'admin') return {
    allowRead: item.allowRead ?? true,
    allowCreate: item.allowCreate ?? !['admin.store-operations.waste-dashboard','admin.production.maintenance-backlog'].includes(item.menuKey),
    allowUpdate: item.allowUpdate ?? !['admin.store-operations.waste-dashboard','admin.production.maintenance-backlog'].includes(item.menuKey),
    allowDelete: item.allowDelete ?? !['admin.store-operations.waste-dashboard','admin.production.maintenance-backlog','admin.procurement.delivery-appointments'].includes(item.menuKey)
  };
  const canEditSales = ['kasir', 'salesman'].includes(roleCode) && item.menuKey === 'main.sales';
  const canCreateCommunication = ['main.chat', 'main.support', 'main.notifications'].includes(item.menuKey);
  const canManageEmployeeSelfService = ['kasir', 'salesman'].includes(roleCode) && item.menuKey === 'main.hr';
  const canUpdateNotification = item.menuKey === 'main.notifications';
  const canUpdateCommunication = ['main.chat', 'main.support'].includes(item.menuKey);
  const canManageOwnAccount = item.menuKey === 'main.account-security';
  return {
    allowRead: true,
    allowCreate: canEditSales || canCreateCommunication || canManageEmployeeSelfService || canManageOwnAccount
      || (roleCode === 'customer' && item.menuKey === 'main.sales'),
    allowUpdate: canEditSales || canUpdateNotification || canUpdateCommunication || canManageEmployeeSelfService || canManageOwnAccount,
    allowDelete: item.menuKey === 'main.notifications' || canManageOwnAccount,
  };
}

try {
  await sequelize.authenticate();
  const catalog = JSON.parse(await readFile(catalogPath, 'utf8'));
  const groups = Array.isArray(catalog) ? catalog : catalog.value;
  if (!Array.isArray(groups)) throw new Error('Format katalog menu harus berupa array grup atau objek dengan properti value.');

  const additions = [
    { groupKey: 'admin.procurement', groupLabel: 'PEMBELIAN & PEMASOK', menuKey: 'admin.procurement.requisitions', label: 'Permintaan Pembelian & RFQ', path: '/admin/purchase-requisitions', icon: 'R', groupOrder: 3, sortOrder: 0 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.accounting.tax-submissions', label: 'Pelaporan e-Faktur & e-Bupot', path: '/admin/accounting/tax-submissions', icon: 'T', groupOrder: 14, sortOrder: 25 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.accounting.consolidation', label: 'Entitas & Konsolidasi', path: '/admin/accounting/consolidation', icon: 'C', groupOrder: 14, sortOrder: 26 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.accounting.supplier-invoices', label: 'OCR & Tinjauan Tagihan', path: '/admin/accounting/supplier-invoices', icon: 'O', groupOrder: 14, sortOrder: 27 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.accounting.intercompany-eliminations', label: 'Eliminasi Antarperusahaan', path: '/admin/accounting/intercompany-eliminations', icon: 'E', groupOrder: 14, sortOrder: 28 },
    { groupKey: 'admin.sales-channels', groupLabel: 'PROMOSI & KANAL PENJUALAN', menuKey: 'admin.sales-channels.competitor-prices', label: 'Pantauan Harga Kompetitor', path: '/admin/market-prices', icon: '↔', groupOrder: 12, sortOrder: 9 },
    { groupKey: 'admin.store-operations', groupLabel: 'OPERASIONAL TOKO', menuKey: 'admin.store-operations.waste-dashboard', label: 'Dashboard Limbah', path: '/admin/sustainability/waste', icon: '♻', groupOrder: 10, sortOrder: 9 },
    { groupKey: 'admin.procurement', groupLabel: 'PEMBELIAN & PEMASOK', menuKey: 'admin.procurement.delivery-appointments', label: 'Jadwal Kedatangan Pemasok', path: '/admin/supplier-delivery-appointments', icon: 'D', groupOrder: 3, sortOrder: 1 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.sales-operations.quotations', label: 'Penawaran Penjualan', path: '/admin/sales-quotations', icon: 'Q', groupOrder: 11, sortOrder: 9 },
    { groupKey: 'admin.production', groupLabel: 'PRODUKSI', menuKey: 'admin.production.maintenance-backlog', label: 'Antrean Pemeliharaan Peralatan', path: '/admin/equipment-maintenance-backlog', icon: 'M', groupOrder: 4, sortOrder: 4, allowCreate: false, allowUpdate: false, allowDelete: false },
    { groupKey: 'admin.production', groupLabel: 'PRODUKSI', menuKey: 'admin.production.equipment-calibrations', label: 'Kalibrasi & Sertifikasi Alat', path: '/admin/equipment-calibrations', icon: 'K', groupOrder: 4, sortOrder: 5 },
    { groupKey: 'admin.governance', groupLabel: 'KUALITAS & IMPOR', menuKey: 'admin.governance.notification-routing', label: 'Aturan Perutean Notifikasi', path: '/admin/notification-routing', icon: 'N', groupOrder: 15, sortOrder: 6 },
    { groupKey: 'admin.governance', groupLabel: 'KUALITAS & IMPOR', menuKey: 'admin.governance.audit-logs', label: 'Log Audit Aplikasi', path: '/admin/audit-logs', icon: '≡', groupOrder: 13, sortOrder: 1 },
    { groupKey: 'admin.store-operations', groupLabel: 'OPERASIONAL TOKO', menuKey: 'admin.sustainability.emissions', label: 'Jejak Emisi Karbon', path: '/admin/sustainability/emissions', icon: 'CO₂', groupOrder: 10, sortOrder: 10 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.sales-operations.registers', label: 'Register Kasir', path: '/admin/pos/registers', icon: 'R', groupOrder: 11, sortOrder: 0 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.sales-operations.handoffs', label: 'Serah Terima Penjualan', path: '/admin/pos/handoffs', icon: 'S', groupOrder: 11, sortOrder: 7 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.sales-operations.risk-review', label: 'Tinjauan Risiko Transaksi', path: '/admin/pos/risk-review', icon: '!', groupOrder: 11, sortOrder: 8 },
    { groupKey: 'admin.sales-channels', groupLabel: 'PROMOSI & KANAL PENJUALAN', menuKey: 'admin.sales-channels.loyalty-rewards', label: 'Hadiah Loyalty', path: '/admin/pos/loyalty-rewards', icon: 'H', groupOrder: 12, sortOrder: 7 },
    { groupKey: 'admin.sales-channels', groupLabel: 'PROMOSI & KANAL PENJUALAN', menuKey: 'admin.sales-channels.gift-cards', label: 'Kartu Hadiah', path: '/admin/pos/gift-cards', icon: 'G', groupOrder: 12, sortOrder: 8 },
    { groupKey: 'admin.store-operations', groupLabel: 'OPERASIONAL TOKO', menuKey: 'admin.operations.franchise-royalties', label: 'Royalti Franchise', path: '/admin/operations/franchise-royalties', icon: 'F', groupOrder: 10, sortOrder: 11 },
    { groupKey: 'admin.procurement', groupLabel: 'PEMBELIAN & PEMASOK', menuKey: 'admin.operations.supplier-compliance', label: 'Kepatuhan Pemasok', path: '/admin/operations/supplier-compliance', icon: 'C', groupOrder: 3, sortOrder: 2 },
    { groupKey: 'admin.procurement', groupLabel: 'PEMBELIAN & PEMASOK', menuKey: 'admin.operations.supplier-rebates', label: 'Klaim Rebate Pemasok', path: '/admin/operations/supplier-rebates', icon: 'R', groupOrder: 3, sortOrder: 3 },
    { groupKey: 'admin.sales-channels', groupLabel: 'PROMOSI & KANAL PENJUALAN', menuKey: 'admin.operations.retail-media', label: 'Retail Media', path: '/admin/operations/retail-media', icon: 'M', groupOrder: 12, sortOrder: 10 },
    { groupKey: 'admin.store-operations', groupLabel: 'OPERASIONAL TOKO', menuKey: 'admin.operations.store-incidents', label: 'Insiden Toko', path: '/admin/operations/store-incidents', icon: '!', groupOrder: 10, sortOrder: 12 },
    { groupKey: 'admin.hris-people', groupLabel: 'KARYAWAN & REKRUTMEN', menuKey: 'admin.operations.employee-certifications', label: 'Sertifikasi Karyawan', path: '/admin/operations/employee-certifications', icon: 'S', groupOrder: 5, sortOrder: 12 },
    { groupKey: 'admin.store-operations', groupLabel: 'OPERASIONAL TOKO', menuKey: 'admin.operations.planogram-audits', label: 'Audit Planogram', path: '/admin/operations/planogram-audits', icon: 'P', groupOrder: 10, sortOrder: 13 },
    { groupKey: 'admin.inventory', groupLabel: 'PERSEDIAAN & GUDANG', menuKey: 'admin.operations.shelf-availability', label: 'Audit Ketersediaan Rak', path: '/admin/operations/shelf-availability', icon: 'A', groupOrder: 2, sortOrder: 10 },
    { groupKey: 'admin.store-operations', groupLabel: 'OPERASIONAL TOKO', menuKey: 'admin.operations.digital-shelf-labels', label: 'Label Harga Digital', path: '/admin/operations/digital-shelf-labels', icon: 'L', groupOrder: 10, sortOrder: 14 },
    { groupKey: 'admin.master', groupLabel: 'DATA MASTER', menuKey: 'admin.operations.family-accounts', label: 'Akun Keluarga', path: '/admin/operations/family-accounts', icon: 'K', groupOrder: 1, sortOrder: 20 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.b2b-consolidated-billing', label: 'Tagihan B2B Konsolidasi', path: '/admin/operations/b2b-consolidated-billing', icon: 'B', groupOrder: 14, sortOrder: 30 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.operations.cash-safe-deposits', label: 'Setoran Kas Aman', path: '/admin/operations/cash-safe-deposits', icon: 'S', groupOrder: 11, sortOrder: 10 },
    { groupKey: 'admin.master', groupLabel: 'DATA MASTER', menuKey: 'admin.operations.product-regulatory-documents', label: 'Dokumen Regulasi Produk', path: '/admin/operations/product-regulatory-documents', icon: 'D', groupOrder: 1, sortOrder: 21 },
    { groupKey: 'admin.returns-service', groupLabel: 'RETUR & LAYANAN', menuKey: 'admin.operations.recall-outreach', label: 'Tindak Lanjut Recall', path: '/admin/operations/recall-outreach', icon: 'R', groupOrder: 9, sortOrder: 10 },
    { groupKey: 'admin.returns-service', groupLabel: 'RETUR & LAYANAN', menuKey: 'admin.operations.omnichannel-returns', label: 'Retur Omnichannel', path: '/admin/operations/omnichannel-returns', icon: 'O', groupOrder: 9, sortOrder: 11 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.operations.delivery-proof', label: 'Bukti Terima Pesanan', path: '/admin/operations/delivery-proof', icon: 'B', groupOrder: 11, sortOrder: 11 },
    { groupKey: 'admin.procurement', groupLabel: 'PEMBELIAN & PEMASOK', menuKey: 'admin.operations.supplier-otif', label: 'Performa OTIF Pemasok', path: '/admin/operations/supplier-otif', icon: 'O', groupOrder: 3, sortOrder: 4 },
    { groupKey: 'admin.store-operations', groupLabel: 'OPERASIONAL TOKO', menuKey: 'admin.operations.branch-utility-meters', label: 'Meter Utilitas Cabang', path: '/admin/operations/branch-utility-meters', icon: 'U', groupOrder: 10, sortOrder: 15 },
    { groupKey: 'admin.production', groupLabel: 'PRODUKSI', menuKey: 'admin.operations.equipment-service-sla', label: 'SLA Servis Peralatan', path: '/admin/operations/equipment-service-sla', icon: 'E', groupOrder: 4, sortOrder: 6 },
    { groupKey: 'admin.procurement', groupLabel: 'PEMBELIAN & PEMASOK', menuKey: 'admin.operations.supplier-catalog-review', label: 'Review Katalog Pemasok', path: '/admin/operations/supplier-catalog-review', icon: 'K', groupOrder: 3, sortOrder: 5 },
    { groupKey: 'admin.sales-channels', groupLabel: 'PROMOSI & KANAL PENJUALAN', menuKey: 'admin.operations.referral-programs', label: 'Program Referral', path: '/admin/operations/referral-programs', icon: 'R', groupOrder: 12, sortOrder: 11 },
    { groupKey: 'admin.master', groupLabel: 'DATA MASTER', menuKey: 'admin.operations.gift-registries', label: 'Gift Registry', path: '/admin/operations/gift-registries', icon: 'G', groupOrder: 1, sortOrder: 22 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.operations.salesman-commissions', label: 'Komisi Salesman', path: '/admin/operations/salesman-commissions', icon: 'K', groupOrder: 11, sortOrder: 12 },
    { groupKey: 'admin.master', groupLabel: 'DATA MASTER', menuKey: 'admin.operations.product-catalog-syndication', label: 'Sinkronisasi Katalog Produk', path: '/admin/operations/product-catalog-syndication', icon: 'S', groupOrder: 1, sortOrder: 23 },
    { groupKey: 'admin.master', groupLabel: 'DATA MASTER', menuKey: 'admin.operations.product-content-validation', label: 'Validasi Konten Produk', path: '/admin/operations/product-content-validation', icon: 'V', groupOrder: 1, sortOrder: 24 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.operations.courier-claims', label: 'Klaim Biaya Kurir', path: '/admin/operations/courier-claims', icon: 'C', groupOrder: 11, sortOrder: 13 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.operations.courier-rate-cards', label: 'Tarif Kurir', path: '/admin/operations/courier-rate-cards', icon: 'T', groupOrder: 11, sortOrder: 14 },
    { groupKey: 'admin.store-operations', groupLabel: 'OPERASIONAL TOKO', menuKey: 'admin.operations.delivery-capacity', label: 'Kapasitas Pengiriman', path: '/admin/operations/delivery-capacity', icon: 'D', groupOrder: 10, sortOrder: 16 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.product-tax-mapping', label: 'Rekonsiliasi Pajak Produk', path: '/admin/operations/product-tax-mapping', icon: 'T', groupOrder: 14, sortOrder: 31 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.loyalty-liabilities', label: 'Liabilitas Poin Loyalty', path: '/admin/operations/loyalty-liabilities', icon: 'L', groupOrder: 14, sortOrder: 32 },
    { groupKey: 'admin.sales-channels', groupLabel: 'PROMOSI & KANAL PENJUALAN', menuKey: 'admin.operations.customer-retention', label: 'Analitik Retensi Pelanggan', path: '/admin/operations/customer-retention', icon: 'A', groupOrder: 12, sortOrder: 12 },
    { groupKey: 'admin.procurement', groupLabel: 'PEMBELIAN & PEMASOK', menuKey: 'admin.operations.supplier-promo-funding', label: 'Biaya Promosi Pemasok', path: '/admin/operations/supplier-promo-funding', icon: 'P', groupOrder: 3, sortOrder: 6 },
    { groupKey: 'admin.inventory', groupLabel: 'PERSEDIAAN & GUDANG', menuKey: 'admin.operations.inventory-shrinkage-analysis', label: 'Analisis Susut Stok', path: '/admin/operations/inventory-shrinkage-analysis', icon: 'S', groupOrder: 2, sortOrder: 11 },
    { groupKey: 'admin.reports', groupLabel: 'LAPORAN', menuKey: 'admin.operations.branch-margin-benchmarks', label: 'Margin per Cabang', path: '/admin/operations/branch-margin-benchmarks', icon: 'M', groupOrder: 13, sortOrder: 20 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.operations.quotation-conversions', label: 'Konversi Penawaran ke Pesanan', path: '/admin/operations/quotation-conversions', icon: 'Q', groupOrder: 11, sortOrder: 15 },
    { groupKey: 'admin.store-operations', groupLabel: 'OPERASIONAL TOKO', menuKey: 'admin.operations.label-sync-monitor', label: 'Pemantauan Sinkronisasi Label', path: '/admin/operations/label-sync-monitor', icon: 'L', groupOrder: 10, sortOrder: 17 },
    { groupKey: 'admin.returns-service', groupLabel: 'RETUR & LAYANAN', menuKey: 'admin.operations.recall-execution', label: 'Eksekusi Recall Produk', path: '/admin/operations/recall-execution', icon: 'E', groupOrder: 9, sortOrder: 12 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.franchise-royalty-payments', label: 'Pembayaran Royalti Franchise', path: '/admin/operations/franchise-royalty-payments', icon: 'F', groupOrder: 14, sortOrder: 33 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.b2b-invoice-settlements', label: 'Penutupan Tagihan B2B', path: '/admin/operations/b2b-invoice-settlements', icon: 'B', groupOrder: 14, sortOrder: 34 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.cash-deposit-settlements', label: 'Setelmen Setoran Kas', path: '/admin/operations/cash-deposit-settlements', icon: 'S', groupOrder: 14, sortOrder: 35 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.operations.b2b-contract-pricing', label: 'Kontrak Harga B2B', path: '/admin/operations/b2b-contract-pricing', icon: 'H', groupOrder: 11, sortOrder: 16 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.operations.sales-territory-quotas', label: 'Wilayah & Kuota Salesman', path: '/admin/operations/sales-territory-quotas', icon: 'W', groupOrder: 11, sortOrder: 17 },
    { groupKey: 'admin.reports', groupLabel: 'LAPORAN', menuKey: 'admin.operations.bundle-margin-simulations', label: 'Simulasi Margin Bundel', path: '/admin/operations/bundle-margin-simulations', icon: 'B', groupOrder: 13, sortOrder: 21 },
    { groupKey: 'admin.procurement', groupLabel: 'PEMBELIAN & PEMASOK', menuKey: 'admin.operations.supplier-leadtime-moq', label: 'Lead Time & MOQ Pemasok', path: '/admin/operations/supplier-leadtime-moq', icon: 'L', groupOrder: 3, sortOrder: 7 },
    { groupKey: 'admin.inventory', groupLabel: 'PERSEDIAAN & GUDANG', menuKey: 'admin.operations.replenishment-simulations', label: 'Simulasi Pengadaan Ulang', path: '/admin/operations/replenishment-simulations', icon: 'P', groupOrder: 2, sortOrder: 12 },
    { groupKey: 'admin.master', groupLabel: 'DATA MASTER', menuKey: 'admin.operations.channel-content-health', label: 'Kesehatan Konten Kanal', path: '/admin/operations/channel-content-health', icon: 'K', groupOrder: 1, sortOrder: 25 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.marketplace-commission-reconciliation', label: 'Rekonsiliasi Komisi Marketplace', path: '/admin/operations/marketplace-commission-reconciliation', icon: 'M', groupOrder: 14, sortOrder: 36 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.tax-invoice-export-reconciliation', label: 'Rekonsiliasi Ekspor Faktur Pajak', path: '/admin/operations/tax-invoice-export-reconciliation', icon: 'E', groupOrder: 14, sortOrder: 37 },
    { groupKey: 'admin.returns-service', groupLabel: 'RETUR & LAYANAN', menuKey: 'admin.operations.return-risk-reviews', label: 'Tinjauan Risiko Retur', path: '/admin/operations/return-risk-reviews', icon: 'R', groupOrder: 9, sortOrder: 13 },
    { groupKey: 'admin.master', groupLabel: 'DATA MASTER', menuKey: 'admin.operations.gift-registry-progress', label: 'Progres Gift Registry', path: '/admin/operations/gift-registry-progress', icon: 'G', groupOrder: 1, sortOrder: 26 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.referral-payout-reconciliation', label: 'Rekonsiliasi Hadiah Referral', path: '/admin/operations/referral-payout-reconciliation', icon: 'R', groupOrder: 14, sortOrder: 38 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.operations.courier-route-sla', label: 'SLA Kurir per Rute', path: '/admin/operations/courier-route-sla', icon: 'K', groupOrder: 11, sortOrder: 18 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.supplier-statement-matching', label: 'Pencocokan Rekening Pemasok', path: '/admin/operations/supplier-statement-matching', icon: 'P', groupOrder: 14, sortOrder: 39 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.operations.blind-cash-counts', label: 'Hitung Kas Blind Count', path: '/admin/operations/blind-cash-counts', icon: 'B', groupOrder: 11, sortOrder: 19 },
    { groupKey: 'admin.reports', groupLabel: 'LAPORAN', menuKey: 'admin.operations.promotion-cannibalization', label: 'Dampak Silang Promosi', path: '/admin/operations/promotion-cannibalization', icon: 'D', groupOrder: 13, sortOrder: 22 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.loyalty-expiry-forecast', label: 'Perkiraan Kedaluwarsa Loyalty', path: '/admin/operations/loyalty-expiry-forecast', icon: 'L', groupOrder: 14, sortOrder: 40 },
    { groupKey: 'admin.hris-people', groupLabel: 'KARYAWAN & REKRUTMEN', menuKey: 'admin.operations.branch-labor-planning', label: 'Perencanaan Tenaga Kerja Cabang', path: '/admin/operations/branch-labor-planning', icon: 'T', groupOrder: 5, sortOrder: 13 },
    { groupKey: 'admin.returns-service', groupLabel: 'RETUR & LAYANAN', menuKey: 'admin.operations.product-recall-traceback', label: 'Telusur Balik Recall Produk', path: '/admin/operations/product-recall-traceback', icon: 'T', groupOrder: 9, sortOrder: 14 },
    { groupKey: 'admin.store-operations', groupLabel: 'OPERASIONAL TOKO', menuKey: 'admin.operations.branch-launch-readiness', label: 'Kesiapan Pembukaan Cabang', path: '/admin/operations/branch-launch-readiness', icon: 'C', groupOrder: 10, sortOrder: 18 },
    { groupKey: 'admin.inventory', groupLabel: 'PERSEDIAAN & GUDANG', menuKey: 'admin.operations.product-substitution-approvals', label: 'Persetujuan Produk Pengganti', path: '/admin/operations/product-substitution-approvals', icon: 'P', groupOrder: 2, sortOrder: 13 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.vendor-bank-change-verifications', label: 'Verifikasi Rekening Pemasok', path: '/admin/operations/vendor-bank-change-verifications', icon: 'V', groupOrder: 14, sortOrder: 41 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.b2b-credit-limit-reviews', label: 'Tinjauan Batas Kredit B2B', path: '/admin/operations/b2b-credit-limit-reviews', icon: 'K', groupOrder: 14, sortOrder: 42 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.customer-payment-promises', label: 'Komitmen Pembayaran Pelanggan', path: '/admin/operations/customer-payment-promises', icon: 'J', groupOrder: 14, sortOrder: 43 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.payment-gateway-fee-reconciliation', label: 'Rekonsiliasi Biaya Gateway', path: '/admin/operations/payment-gateway-fee-reconciliation', icon: 'G', groupOrder: 14, sortOrder: 44 },
    { groupKey: 'admin.procurement', groupLabel: 'PEMBELIAN & PEMASOK', menuKey: 'admin.operations.supplier-quality-corrective-actions', label: 'Tindakan Korektif Mutu Pemasok', path: '/admin/operations/supplier-quality-corrective-actions', icon: 'Q', groupOrder: 3, sortOrder: 8 },
    { groupKey: 'admin.store-operations', groupLabel: 'OPERASIONAL TOKO', menuKey: 'admin.operations.cold-chain-excursion-response', label: 'Respons Rantai Dingin', path: '/admin/operations/cold-chain-excursion-response', icon: 'D', groupOrder: 10, sortOrder: 19 },
    { groupKey: 'admin.inventory', groupLabel: 'PERSEDIAAN & GUDANG', menuKey: 'admin.operations.expiry-markdown-approvals', label: 'Persetujuan Diskon Kedaluwarsa', path: '/admin/operations/expiry-markdown-approvals', icon: 'E', groupOrder: 2, sortOrder: 14 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.operations.pos-price-override-reviews', label: 'Tinjauan Perubahan Harga POS', path: '/admin/operations/pos-price-override-reviews', icon: 'H', groupOrder: 11, sortOrder: 20 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.operations.offline-sales-sync-reconciliation', label: 'Rekonsiliasi Penjualan Offline', path: '/admin/operations/offline-sales-sync-reconciliation', icon: 'O', groupOrder: 11, sortOrder: 21 },
    { groupKey: 'admin.sales-channels', groupLabel: 'PROMOSI & KANAL PENJUALAN', menuKey: 'admin.operations.customer-consent-suppression-audits', label: 'Audit Pengecualian Persetujuan', path: '/admin/operations/customer-consent-suppression-audits', icon: 'A', groupOrder: 12, sortOrder: 13 },
    { groupKey: 'admin.hris-people', groupLabel: 'KARYAWAN & REKRUTMEN', menuKey: 'admin.operations.employee-credential-renewals', label: 'Perpanjangan Kredensial Karyawan', path: '/admin/operations/employee-credential-renewals', icon: 'K', groupOrder: 5, sortOrder: 14 },
    { groupKey: 'admin.master', groupLabel: 'DATA MASTER', menuKey: 'admin.operations.assortment-coverage-reviews', label: 'Tinjauan Cakupan Assortment', path: '/admin/operations/assortment-coverage-reviews', icon: 'A', groupOrder: 1, sortOrder: 27 },
    { groupKey: 'admin.reports', groupLabel: 'LAPORAN', menuKey: 'admin.operations.basket-analysis-reports', label: 'Analisis Keranjang Belanja', path: '/admin/operations/basket-analysis-reports', icon: 'K', groupOrder: 13, sortOrder: 23 },
    { groupKey: 'admin.store-operations', groupLabel: 'OPERASIONAL TOKO', menuKey: 'admin.operations.branch-opening-checklists', label: 'Checklist Pembukaan Cabang', path: '/admin/operations/branch-opening-checklists', icon: 'C', groupOrder: 10, sortOrder: 20 },
    { groupKey: 'admin.store-operations', groupLabel: 'OPERASIONAL TOKO', menuKey: 'admin.operations.store-accessibility-inspections', label: 'Inspeksi Aksesibilitas Toko', path: '/admin/operations/store-accessibility-inspections', icon: 'I', groupOrder: 10, sortOrder: 21 },
    { groupKey: 'admin.governance', groupLabel: 'KUALITAS & IMPOR', menuKey: 'admin.operations.packaging-compliance-reports', label: 'Kepatuhan Kemasan', path: '/admin/operations/packaging-compliance-reports', icon: 'K', groupOrder: 15, sortOrder: 7 },
    { groupKey: 'admin.returns-service', groupLabel: 'RETUR & LAYANAN', menuKey: 'admin.operations.warranty-claim-triage', label: 'Triage Klaim Garansi', path: '/admin/operations/warranty-claim-triage', icon: 'G', groupOrder: 9, sortOrder: 15 },
    { groupKey: 'admin.procurement', groupLabel: 'PEMBELIAN & PEMASOK', menuKey: 'admin.operations.supplier-scorecard-reviews', label: 'Kartu Skor Pemasok', path: '/admin/operations/supplier-scorecard-reviews', icon: 'S', groupOrder: 3, sortOrder: 9 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.operations.cash-variance-investigations', label: 'Investigasi Selisih Kas', path: '/admin/operations/cash-variance-investigations', icon: 'I', groupOrder: 11, sortOrder: 22 },
    { groupKey: 'admin.reports', groupLabel: 'LAPORAN', menuKey: 'admin.operations.product-margin-exception-reviews', label: 'Penyimpangan Margin Produk', path: '/admin/operations/product-margin-exception-reviews', icon: 'M', groupOrder: 13, sortOrder: 24 },
    { groupKey: 'admin.procurement', groupLabel: 'PEMBELIAN & PEMASOK', menuKey: 'admin.operations.supplier-onboarding-due-diligence', label: 'Uji Tuntas Pemasok Baru', path: '/admin/operations/supplier-onboarding-due-diligence', icon: 'U', groupOrder: 3, sortOrder: 10 },
    { groupKey: 'admin.procurement', groupLabel: 'PEMBELIAN & PEMASOK', menuKey: 'admin.operations.purchase-price-variance-reviews', label: 'Tinjauan Selisih Harga Pembelian', path: '/admin/operations/purchase-price-variance-reviews', icon: 'H', groupOrder: 3, sortOrder: 11 },
    { groupKey: 'admin.inventory', groupLabel: 'PERSEDIAAN & GUDANG', menuKey: 'admin.operations.inbound-receiving-discrepancies', label: 'Selisih Penerimaan Barang', path: '/admin/operations/inbound-receiving-discrepancies', icon: 'S', groupOrder: 2, sortOrder: 15 },
    { groupKey: 'admin.inventory', groupLabel: 'PERSEDIAAN & GUDANG', menuKey: 'admin.operations.warehouse-slotting-reviews', label: 'Penempatan Slot Gudang', path: '/admin/operations/warehouse-slotting-reviews', icon: 'W', groupOrder: 2, sortOrder: 16 },
    { groupKey: 'admin.inventory', groupLabel: 'PERSEDIAAN & GUDANG', menuKey: 'admin.operations.cycle-count-variance-investigations', label: 'Investigasi Selisih Stock Count', path: '/admin/operations/cycle-count-variance-investigations', icon: 'C', groupOrder: 2, sortOrder: 17 },
    { groupKey: 'admin.inventory', groupLabel: 'PERSEDIAAN & GUDANG', menuKey: 'admin.operations.interbranch-transfer-exceptions', label: 'Pengecualian Transfer Cabang', path: '/admin/operations/interbranch-transfer-exceptions', icon: 'T', groupOrder: 2, sortOrder: 18 },
    { groupKey: 'admin.inventory', groupLabel: 'PERSEDIAAN & GUDANG', menuKey: 'admin.operations.aged-inventory-disposition', label: 'Penanganan Stok Usang', path: '/admin/operations/aged-inventory-disposition', icon: 'U', groupOrder: 2, sortOrder: 19 },
    { groupKey: 'admin.reports', groupLabel: 'LAPORAN', menuKey: 'admin.operations.out-of-stock-lost-sales', label: 'Estimasi Penjualan Hilang', path: '/admin/operations/out-of-stock-lost-sales', icon: 'O', groupOrder: 13, sortOrder: 25 },
    { groupKey: 'admin.store-operations', groupLabel: 'OPERASIONAL TOKO', menuKey: 'admin.operations.shelf-replenishment-verifications', label: 'Verifikasi Pengisian Rak', path: '/admin/operations/shelf-replenishment-verifications', icon: 'R', groupOrder: 10, sortOrder: 22 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.operations.click-collect-readiness', label: 'Kesiapan Ambil di Toko', path: '/admin/operations/click-collect-readiness', icon: 'A', groupOrder: 11, sortOrder: 23 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.operations.failed-delivery-redelivery', label: 'Pengiriman Gagal & Jadwal Ulang', path: '/admin/operations/failed-delivery-redelivery', icon: 'J', groupOrder: 11, sortOrder: 24 },
    { groupKey: 'admin.returns-service', groupLabel: 'RETUR & LAYANAN', menuKey: 'admin.operations.customer-complaint-root-cause', label: 'Akar Masalah Keluhan Pelanggan', path: '/admin/operations/customer-complaint-root-cause', icon: 'A', groupOrder: 9, sortOrder: 16 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.refund-payment-reconciliation', label: 'Rekonsiliasi Pembayaran Refund', path: '/admin/operations/refund-payment-reconciliation', icon: 'R', groupOrder: 14, sortOrder: 45 },
    { groupKey: 'admin.sales-channels', groupLabel: 'PROMOSI & KANAL PENJUALAN', menuKey: 'admin.operations.promotion-eligibility-audits', label: 'Audit Kelayakan Promosi', path: '/admin/operations/promotion-eligibility-audits', icon: 'K', groupOrder: 12, sortOrder: 14 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.promotion-accrual-close', label: 'Rekonsiliasi Akrual Promosi', path: '/admin/operations/promotion-accrual-close', icon: 'A', groupOrder: 14, sortOrder: 46 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.branch-lease-obligations', label: 'Kewajiban Sewa Cabang', path: '/admin/operations/branch-lease-obligations', icon: 'S', groupOrder: 14, sortOrder: 47 },
    { groupKey: 'admin.production', groupLabel: 'PRODUKSI', menuKey: 'admin.operations.equipment-downtime-incidents', label: 'Insiden Downtime Peralatan', path: '/admin/operations/equipment-downtime-incidents', icon: 'D', groupOrder: 4, sortOrder: 7 },
    { groupKey: 'admin.hris-people', groupLabel: 'KARYAWAN & REKRUTMEN', menuKey: 'admin.operations.workforce-training-completion', label: 'Penyelesaian Pelatihan Karyawan', path: '/admin/operations/workforce-training-completion', icon: 'P', groupOrder: 5, sortOrder: 15 },
    { groupKey: 'admin.governance', groupLabel: 'KUALITAS & IMPOR', menuKey: 'admin.operations.data-retention-deletion-verifications', label: 'Verifikasi Penghapusan Data', path: '/admin/operations/data-retention-deletion-verifications', icon: 'D', groupOrder: 15, sortOrder: 8 },
    { groupKey: 'admin.governance', groupLabel: 'KUALITAS & IMPOR', menuKey: 'admin.operations.privileged-access-recertifications', label: 'Sertifikasi Ulang Hak Akses', path: '/admin/operations/privileged-access-recertifications', icon: 'H', groupOrder: 15, sortOrder: 9 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.supplier-invoice-dispute-resolutions', label: 'Sengketa Faktur Pemasok', path: '/admin/operations/supplier-invoice-dispute-resolutions', icon: 'D', groupOrder: 14, sortOrder: 48 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.supplier-early-payment-discounts', label: 'Diskon Pembayaran Awal Pemasok', path: '/admin/operations/supplier-early-payment-discounts', icon: 'A', groupOrder: 14, sortOrder: 49 },
    { groupKey: 'admin.procurement', groupLabel: 'PEMBELIAN & PEMASOK', menuKey: 'admin.operations.supplier-debit-note-claims', label: 'Klaim Debit Note Pemasok', path: '/admin/operations/supplier-debit-note-claims', icon: 'D', groupOrder: 3, sortOrder: 12 },
    { groupKey: 'admin.procurement', groupLabel: 'PEMBELIAN & PEMASOK', menuKey: 'admin.operations.procurement-contract-renewals', label: 'Perpanjangan Kontrak Pengadaan', path: '/admin/operations/procurement-contract-renewals', icon: 'P', groupOrder: 3, sortOrder: 13 },
    { groupKey: 'admin.inventory', groupLabel: 'PERSEDIAAN & GUDANG', menuKey: 'admin.operations.warehouse-putaway-verifications', label: 'Verifikasi Putaway Gudang', path: '/admin/operations/warehouse-putaway-verifications', icon: 'V', groupOrder: 2, sortOrder: 20 },
    { groupKey: 'admin.inventory', groupLabel: 'PERSEDIAAN & GUDANG', menuKey: 'admin.operations.fefo-compliance-audits', label: 'Audit Kepatuhan FEFO', path: '/admin/operations/fefo-compliance-audits', icon: 'F', groupOrder: 2, sortOrder: 21 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.transfer-cost-allocations', label: 'Alokasi Biaya Transfer Stok', path: '/admin/operations/transfer-cost-allocations', icon: 'A', groupOrder: 14, sortOrder: 50 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.operations.order-cancellation-recovery', label: 'Pemulihan Pesanan Batal', path: '/admin/operations/order-cancellation-recovery', icon: 'P', groupOrder: 11, sortOrder: 25 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.operations.split-shipment-controls', label: 'Kontrol Pengiriman Parsial', path: '/admin/operations/split-shipment-controls', icon: 'K', groupOrder: 11, sortOrder: 26 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.operations.pickup-no-show-resolutions', label: 'Penanganan Pickup Terlewat', path: '/admin/operations/pickup-no-show-resolutions', icon: 'N', groupOrder: 11, sortOrder: 27 },
    { groupKey: 'admin.sales-operations', groupLabel: 'PENJUALAN & KASIR', menuKey: 'admin.operations.delivery-preference-exceptions', label: 'Pengecualian Preferensi Pengiriman', path: '/admin/operations/delivery-preference-exceptions', icon: 'E', groupOrder: 11, sortOrder: 28 },
    { groupKey: 'admin.inventory', groupLabel: 'PERSEDIAAN & GUDANG', menuKey: 'admin.operations.reservation-conflict-reviews', label: 'Tinjauan Konflik Reservasi Stok', path: '/admin/operations/reservation-conflict-reviews', icon: 'R', groupOrder: 2, sortOrder: 22 },
    { groupKey: 'admin.sales-channels', groupLabel: 'PROMOSI & KANAL PENJUALAN', menuKey: 'admin.operations.promotion-post-campaign-reviews', label: 'Evaluasi Promosi Pasca Kampanye', path: '/admin/operations/promotion-post-campaign-reviews', icon: 'E', groupOrder: 12, sortOrder: 15 },
    { groupKey: 'admin.sales-channels', groupLabel: 'PROMOSI & KANAL PENJUALAN', menuKey: 'admin.operations.loyalty-redemption-exceptions', label: 'Pengecualian Penukaran Poin', path: '/admin/operations/loyalty-redemption-exceptions', icon: 'P', groupOrder: 12, sortOrder: 16 },
    { groupKey: 'admin.master', groupLabel: 'DATA MASTER', menuKey: 'admin.operations.customer-duplicate-merge-reviews', label: 'Tinjauan Akun Pelanggan Duplikat', path: '/admin/operations/customer-duplicate-merge-reviews', icon: 'D', groupOrder: 1, sortOrder: 28 },
    { groupKey: 'admin.hris-people', groupLabel: 'KARYAWAN & REKRUTMEN', menuKey: 'admin.operations.employee-overtime-approvals', label: 'Persetujuan Lembur Karyawan', path: '/admin/operations/employee-overtime-approvals', icon: 'L', groupOrder: 5, sortOrder: 16 },
    { groupKey: 'admin.accounting', groupLabel: 'ACCOUNTING', menuKey: 'admin.operations.contractor-invoice-validations', label: 'Validasi Tagihan Kontraktor', path: '/admin/operations/contractor-invoice-validations', icon: 'K', groupOrder: 14, sortOrder: 51 },
    { groupKey: 'admin.store-operations', groupLabel: 'OPERASIONAL TOKO', menuKey: 'admin.operations.store-emergency-drills', label: 'Simulasi Tanggap Darurat Toko', path: '/admin/operations/store-emergency-drills', icon: 'D', groupOrder: 10, sortOrder: 23 },
    { groupKey: 'admin.store-operations', groupLabel: 'OPERASIONAL TOKO', menuKey: 'admin.operations.branch-pest-control-logs', label: 'Pengendalian Hama Cabang', path: '/admin/operations/branch-pest-control-logs', icon: 'H', groupOrder: 10, sortOrder: 24 },
    { groupKey: 'admin.governance', groupLabel: 'KUALITAS & IMPOR', menuKey: 'admin.operations.food-safety-allergen-audits', label: 'Audit Keamanan Pangan & Alergen', path: '/admin/operations/food-safety-allergen-audits', icon: 'P', groupOrder: 15, sortOrder: 10 },
  ];
  const moduleGroupKeys = {
    'DATA MASTER': 'admin.master',
    'PERSEDIAAN & GUDANG': 'admin.inventory',
    'PEMBELIAN & PEMASOK': 'admin.procurement',
    'PRODUKSI': 'admin.production',
    'KARYAWAN & REKRUTMEN': 'admin.hris-people',
    'RETUR & LAYANAN': 'admin.returns-service',
    'OPERASIONAL TOKO': 'admin.store-operations',
    'PENJUALAN & KASIR': 'admin.sales-operations',
    'PROMOSI & KANAL PENJUALAN': 'admin.sales-channels',
    'LAPORAN': 'admin.reports',
    'ACCOUNTING': 'admin.accounting',
    'TATA KELOLA': 'admin.governance',
    'KUALITAS & IMPOR': 'admin.governance'
  };
  const knownMenuKeys = new Set([
    ...groups.flatMap((group) => group.items.map((item) => item.menuKey)),
    ...additions.map((item) => item.menuKey)
  ]);
  for (const module of operationalRegisterModules) {
    const menuKey = `admin.operations.${module.key}`;
    if (knownMenuKeys.has(menuKey)) continue;
    const groupKey = moduleGroupKeys[module.group];
    const group = groups.find((item) => item.groupKey === groupKey);
    if (!group) throw new Error(`Grup menu operasional tidak ditemukan untuk ${module.key}: ${module.group}`);
    const nextSortOrder = Math.max(-1, ...group.items.map((item) => item.sortOrder ?? -1), ...additions.filter((item) => item.groupKey === groupKey).map((item) => item.sortOrder ?? -1)) + 1;
    additions.push({
      groupKey,
      groupLabel: group.label,
      menuKey,
      label: module.label,
      path: `/admin/operations/${module.key}`,
      icon: module.label.slice(0, 1).toUpperCase(),
      groupOrder: group.sortOrder,
      sortOrder: nextSortOrder
    });
    knownMenuKeys.add(menuKey);
  }
  for (const addition of additions) {
    const group = groups.find((item) => item.groupKey === addition.groupKey);
    if (!group) throw new Error(`Grup menu tidak ditemukan: ${addition.groupKey}`);
    if (!group.items.some((item) => item.menuKey === addition.menuKey)) {
      group.items.push({ ...addition, roles: ['admin'] });
    }
  }
  await sequelize.transaction(async (transaction) => {
    const [roles] = await sequelize.query(
      'SELECT id, code FROM user_roles WHERE code IN (:codes) AND active = true',
      { replacements: { codes: seededRoleCodes }, transaction },
    );
    const rolesByCode = new Map(roles.map((role) => [role.code, role.id]));
    const missingRoles = seededRoleCodes.filter((code) => !rolesByCode.has(code));
    if (missingRoles.length) {
      throw new Error(`Role belum tersedia: ${missingRoles.join(', ')}. Jalankan npm run db:seed-roles terlebih dahulu.`);
    }

    await sequelize.query(`
      DELETE FROM role_navigation_menus assignment
      USING user_roles role
      WHERE assignment.role_id = role.id AND role.code IN (:codes)
    `, { replacements: { codes: seededRoleCodes }, transaction });

    for (let groupOrder = 0; groupOrder < groups.length; groupOrder += 1) {
      const group = groups[groupOrder];
      for (let index = 0; index < group.items.length; index += 1) {
        const item = group.items[index];
        await sequelize.query(`
          INSERT INTO navigation_menus
            (menu_key, label, path, icon, group_key, group_label, group_order, sort_order, collapsible, active, updated_at)
          VALUES (:menuKey, :label, :path, :icon, :groupKey, :groupLabel, :groupOrder, :sortOrder, :collapsible, true, now())
          ON CONFLICT (menu_key) DO UPDATE SET
            label = EXCLUDED.label, path = EXCLUDED.path, icon = EXCLUDED.icon,
            group_key = EXCLUDED.group_key, group_label = EXCLUDED.group_label,
            group_order = EXCLUDED.group_order, sort_order = EXCLUDED.sort_order,
            collapsible = EXCLUDED.collapsible, active = true, updated_at = now()
        `, {
          replacements: {
            menuKey: item.menuKey,
            label: item.label,
            path: item.path,
            icon: item.icon,
            groupKey: group.groupKey,
            groupLabel: group.label,
            groupOrder: group.sortOrder ?? groupOrder,
            sortOrder: item.sortOrder ?? index,
            collapsible: group.collapsible === true,
          },
          transaction,
        });

        for (const roleCode of item.roles) {
          const roleId = rolesByCode.get(roleCode);
          if (!roleId) throw new Error(`Menu ${item.menuKey} mengacu ke role yang belum tersedia: ${roleCode}`);
          await sequelize.query(`
            INSERT INTO role_navigation_menus
              (role_id, menu_key, allow_read, allow_create, allow_update, allow_delete)
            VALUES (:roleId, :menuKey, :allowRead, :allowCreate, :allowUpdate, :allowDelete)
            ON CONFLICT (role_id, menu_key) DO UPDATE SET
              allow_read = EXCLUDED.allow_read, allow_create = EXCLUDED.allow_create,
              allow_update = EXCLUDED.allow_update, allow_delete = EXCLUDED.allow_delete
          `, { replacements: { roleId, menuKey: item.menuKey, ...accessForRole(roleCode, item) }, transaction });
        }
      }
    }
  });
  const menuCount = groups.reduce((total, group) => total + group.items.length, 0);
  console.info(`Menu navigasi seeded: ${menuCount} menu dalam ${groups.length} grup untuk role ${seededRoleCodes.join(', ')}.`);
} finally {
  await sequelize.close();
}
