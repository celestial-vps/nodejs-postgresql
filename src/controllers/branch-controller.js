import { createBranch, getBranchDashboard, listAccessibleBranches, listBranches, updateBranch } from '../services/branch-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { closeBranchDailyOperations, getBranchDailyClose } from '../services/branch-daily-close-service.js';

export const list = asyncHandler(async (request, response) => {
  response.json(successResponse(await listBranches(request.branchIds)));
});

export const listAccessible = asyncHandler(async (request, response) => {
  response.json(successResponse(await listAccessibleBranches(request.branchIds)));
});

export const dashboard = asyncHandler(async (request, response) => {
  response.json(successResponse(await getBranchDashboard(request.validatedQuery, request.branchIds)));
});

export const exportDashboardCsv = asyncHandler(async (request, response) => {
  const report = await getBranchDashboard(request.validatedQuery, request.branchIds);
  const fields = [
    ['branch_code', 'code'], ['branch_name', 'name'], ['sales_count', 'saleCount'],
    ['sales_total', 'salesTotal'], ['open_purchase_orders', 'openPurchaseOrders'],
    ['stock_lines', 'stockLines'], ['available_units', 'availableUnits'],
    ['inventory_value', 'inventoryValue'], ['operating_expenses', 'operatingExpenses'],
    ['pending_approvals', 'pendingApprovals']
  ];
  const cell = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const csv = [
    fields.map(([heading]) => cell(heading)).join(','),
    ...report.branches.map((branch) => fields.map(([, field]) => cell(branch[field])).join(','))
  ].join('\r\n');
  response
    .set('Content-Type', 'text/csv; charset=utf-8')
    .set('Content-Disposition', `attachment; filename="branch-dashboard-${report.from}-to-${report.to}.csv"`)
    .send(`\uFEFF${csv}`);
});

export const exportDashboardPrintView = asyncHandler(async (request, response) => {
  const report = await getBranchDashboard(request.validatedQuery, request.branchIds);
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
  const rows = report.branches.map((branch) => `<tr>
    <td>${escapeHtml(branch.code)} · ${escapeHtml(branch.name)}</td>
    <td>${escapeHtml(branch.saleCount)}</td><td>${escapeHtml(branch.salesTotal)}</td>
    <td>${escapeHtml(branch.openPurchaseOrders)}</td><td>${escapeHtml(branch.inventoryValue)}</td>
    <td>${escapeHtml(branch.operatingExpenses)}</td><td>${escapeHtml(branch.pendingApprovals)}</td>
  </tr>`).join('');
  const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Laporan Cabang ${escapeHtml(report.from)} - ${escapeHtml(report.to)}</title>
  <style>
    *{box-sizing:border-box}body{font:14px/1.5 Arial,sans-serif;color:#172033;margin:32px}h1{margin:0 0 4px;font-size:24px}.meta{color:#475467;margin:0 0 22px}.summary{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:0 0 24px}.card{border:1px solid #d0d5dd;border-radius:8px;padding:12px}.card small{display:block;color:#667085}.card strong{font-size:18px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d0d5dd;padding:9px;text-align:left}th{background:#f2f4f7}footer{color:#667085;margin-top:24px;font-size:12px}@media print{body{margin:12mm}.summary{grid-template-columns:repeat(4,1fr)}tr{break-inside:avoid}}@media(max-width:700px){body{margin:16px}.summary{grid-template-columns:repeat(2,1fr)}table{font-size:12px}}
  </style></head><body>
  <h1>Laporan Kinerja Cabang</h1><p class="meta">Periode ${escapeHtml(report.from)} s.d. ${escapeHtml(report.to)} · ${report.branches.length} cabang</p>
  <section class="summary"><div class="card"><small>Penjualan selesai</small><strong>${escapeHtml(report.totals.salesTotal)}</strong></div><div class="card"><small>Transaksi</small><strong>${escapeHtml(report.totals.saleCount)}</strong></div><div class="card"><small>Nilai persediaan</small><strong>${escapeHtml(report.totals.inventoryValue)}</strong></div><div class="card"><small>Biaya operasional</small><strong>${escapeHtml(report.totals.operatingExpenses)}</strong></div></section>
  <table><thead><tr><th>Cabang</th><th>Transaksi</th><th>Penjualan</th><th>PO terbuka</th><th>Nilai stok</th><th>Biaya</th><th>Approval menunggu</th></tr></thead><tbody>${rows}</tbody></table>
  <footer>Dokumen dibuat dari Retail POS pada ${escapeHtml(new Date().toISOString())}. Gunakan fitur cetak browser dan pilih “Simpan sebagai PDF”.</footer>
  </body></html>`;
  response
    .set('Content-Type', 'text/html; charset=utf-8')
    .set('Content-Disposition', `inline; filename="branch-report-${report.from}-to-${report.to}.html"`)
    .send(html);
});

export const dailyClosePreview = asyncHandler(async (request, response) => {
  response.json(successResponse(await getBranchDailyClose({
    branchId: request.params.id,
    date: request.validatedQuery.date
  }, request.branchIds)));
});

export const closeDailyOperations = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await closeBranchDailyOperations({
    ...request.body,
    branchId: request.params.id
  }, request.branchIds, request.user)));
});

export const create = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await createBranch(request.body, request.branchIds)));
});

export const update = asyncHandler(async (request, response) => {
  response.json(successResponse(await updateBranch(request.params.id, request.body, request.branchIds)));
});
