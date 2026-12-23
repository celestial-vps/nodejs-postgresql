# Audit Kesenjangan Menu & Fitur (Gap Audit)

Tanggal audit: 2026-12-20

## 1. Metode

- **Sumber yang dibaca:** backend `nodejs-postgresql` (`src/routes`, `src/services`, `src/controllers`, `src/config/migrations/*.sql`, `operational-register-modules.js`, `operational-register-candidate-catalog.js`, `scripts/navigation-menu-seed.json`, `scripts/seed-*-menu.js`; 479 file) dan frontend `angular` (`src/app/**/*.ts|html` tanpa `*.spec.ts`; 321 file, termasuk `admin-navigation-groups.ts` dan `app.routes.ts`).
- **Putaran 1:** 529 kandidat diuji dengan satu skrip PowerShell. Isi file dijadikan huruf kecil, lalu tanda `-`, `_`, dan spasi dibuang agar variasi snake_case, camelCase, kebab-case, dan spasi cocok dengan satu kata kunci. Kata kunci pendek (misal `kds`, `sso`, `oee`) dicocokkan sebagai kata utuh.
- **Putaran 2:** 311 kandidat yang nol-hit atau ambigu diuji ulang dengan sinonim Indonesia/Inggris yang lebih luas.
- **Verifikasi konsep:** daftar endpoint tiap file `*-routes.js` dibaca (HRIS, produksi, inventori, POS, akuntansi, marketplace, platform), tipe record HRIS governance dibaca, dan file yang ambigu dibuka. Tiap rute backend juga dicek apakah segmen terakhirnya dipakai di FE. Hasilnya hanya `compatibilities` dan `heartbeat` yang tidak muncul di FE.
- **Aturan register operasional:** 120 modul di `operational-register-modules.js` dan 121 entri di candidate catalog (total sekitar 240 slug, termasuk perluasan migrasi 176-183) dihitung sebagai fitur yang SUDAH ADA. Kandidat yang hanya cocok dengan register dibuang dari daftar. Contohnya: dunning, rebate pemasok, debit note, franchise royalty, ESL, cold chain, shrinkage, referral, kontrak harga B2B, limit kredit B2B, blind cash count, safe deposit, delivery proof, recall traceback.
- **Dibuang karena sudah ada (contoh):** hold/resume (`pos-cashier-draft-routes.js`), split bill dan split payment (`sale-service.js`), void approval (`sale-routes.js /void-requests`), tip (`124-pos-staff-tips.sql`), harga per pelanggan dan tier kuantitas (`029` dan `043` price-rules), bundle (`pos-extended-service.js`), carrier dan ongkir (`store-shipping-routes.js`, Biteship), WhatsApp (`notification-service.js`), GRN dan stock card (`inventory-routes.js /receipts /movements`), stock ageing, 3-way match (FE `supplier-invoice-captures-page.ts`), konsolidasi dan intercompany, depresiasi, bank rekonsiliasi, marketplace payouts, seluruh HRIS (job levels, MCU/health check, offer, reference check, whistle report, kontrak, pinjaman, benefit, perjalanan dinas, surat keterangan, export bank payroll, 1721 `tax-documents`, work calendar), SSO backend (dihitung PARTIAL), backup DB (`database-backup-service.js`), custom field, feature flag, saved views.

### Batas verifikasi kata kunci

- Nol hit membuktikan kata itu tidak ada, bukan bahwa fiturnya tidak ada. Fitur bisa memakai istilah lain atau berupa data dinamis (misal komponen payroll yang dibuat pengguna).
- Hit tidak membuktikan fitur lengkap. Kata generik (`lead`, `dana`, `tip`, `tableno`, `etl`, `llm`, `imei`, `xreport`) memberi hit palsu dan sudah ditinjau manual. `xreport` misalnya cocok dengan `taxreport`.
- Logika yang dibentuk dari nilai konfigurasi, string SQL dinamis, atau file di luar folder yang dipindai tidak terlihat. `src/models` tidak dipindai secara khusus.
- Status PARTIAL berarti ada sebagian di backend atau registry, tetapi alur utamanya tidak ada. Penilaian ini berdasarkan membaca file yang disebut di kolom bukti, bukan menjalankan aplikasi.
- Tag usaha: **FE** = backend sudah ada, hanya perlu UI. **BE+FE** = perlu backend dan UI. **EXT** = perlu vendor atau integrasi eksternal.

## 2. Daftar Temuan

### 2.1 POS & Kasir

| No | Nama | Tipe | Status | Usaha | Bukti |
|---|---|---|---|---|---|
| 1 | Manajemen Meja & Gabung/Pisah Meja (F&B) | Menu | MISSING | BE+FE | tablemanagement, floorplan, mergebill, dinein, nomormeja, tablenumber: 0 hit (tableno hanya di notifikasi) |
| 2 | Kitchen Display System (KDS) | Menu | MISSING | BE+FE | kitchendisplay, kds, kot, kitchen, dapur: 0 hit di BE |
| 3 | Modifier / Topping / Add-on Menu | Fitur | MISSING | BE+FE | modifier, topping, addon, optiongroup: 0 hit |
| 4 | Self-Order QR Meja | Fitur | MISSING | BE+FE | qrorder, selforder, qrmenu, orderqr: 0 hit |
| 5 | Integrasi GoFood / GrabFood / ShopeeFood | Fitur | MISSING | EXT | gofood, grabfood, shopeefood, foodaggregator: 0 hit |
| 6 | Pajak Restoran PB1 / Pajak Daerah | Fitur | MISSING | BE+FE | pb1, pajakrestoran, restauranttax, pajakdaerah: 0 hit |
| 7 | Customer-Facing Display & Layar Iklan Kasir | Fitur | MISSING | BE+FE | customerdisplay, customerscreen, secondarydisplay, poledisplay, signage: 0 hit |
| 8 | Desainer Template Struk | Menu | MISSING | BE+FE | receipttemplate, receiptlayout, receiptheader, receiptfooter: 0 hit (detail struk statis di 081-pos-checkout-receipt-details.sql) |
| 9 | Cetak Struk ESC/POS Native (printer termal) | Fitur | PARTIAL | BE+FE | hanya registry perangkat di pos-operations-page.html:155 (receipt_printer, transport browser_serial/usb); escpos, thermalprinter: 0 hit |
| 10 | Barcode Timbangan (EAN berisi harga/berat) | Fitur | PARTIAL | BE+FE | tipe perangkat scale hanya di pos-operations-page.html:155; weighedbarcode, pricebyweight, variableweight: 0 hit |
| 11 | Price Checker Kiosk | Menu | MISSING | FE | pricechecker, cekharga, pricelookup: 0 hit; lookup backend sudah ada di inventory-routes.js /pos/scan/lookup |
| 12 | Self-Checkout | Menu | MISSING | BE+FE | selfcheckout, kiosk: 0 hit |
| 13 | Login Kasir via PIN / Kartu Badge | Fitur | MISSING | BE+FE | cashierpin, pincode, pinhash, supervisorpin, badgelogin: 0 hit |
| 14 | Verifikasi Usia (rokok / alkohol) | Fitur | MISSING | BE+FE | ageverification, agerestricted, minimumage: 0 hit |
| 15 | Pre-Order Penjualan | Fitur | MISSING | BE+FE | preorder, presale, indent: 0 hit (layaway ada di pos-service-order-routes.js tetapi bukan pre-order stok) |
| 16 | Promo Buy X Get Y / Mix & Match | Fitur | PARTIAL | BE+FE | 026-pos-extended.sql: promotion_type hanya percent/amount/fixed_price; bundle ada di pos-extended-service.js; buyxgety, bogo, mixmatch: 0 hit |
| 17 | Harga & Promo Berbasis Jam (Happy Hour) | Fitur | PARTIAL | BE+FE | 029-pos-price-rules.sql: effective_from/effective_to bertipe date; happyhour, daypart, validhours: 0 hit |
| 18 | Item Open Price / Barang Non-Katalog | Fitur | MISSING | BE+FE | openprice, miscitem, manualitem, customitem: 0 hit |
| 19 | Donasi / Round-up Charity di Kasir | Fitur | MISSING | BE+FE | donation, donasi, charity, roundupdonation: 0 hit |
| 20 | Nomor Antrian Pelanggan | Fitur | MISSING | BE+FE | queuenumber, nomorantrian, antrian: 0 hit (ticketnumber hanya tiket servis) |
| 21 | Aturan Pembulatan Kas | Fitur | MISSING | BE+FE | cashrounding, roundingrule, pembulatan: 0 hit di BE |
| 22 | Tombol Cepat / Layout Kasir Kustom | Fitur | MISSING | BE+FE | quickkey, quickbutton, poslayout: 0 hit |
| 23 | Persetujuan Diskon Manual (PIN supervisor) | Fitur | PARTIAL | BE+FE | pos-risk-control-service.js:24 hanya menandai diskon tinggi sesudah transaksi; void-requests ada di sale-routes.js tetapi diskon tidak punya alur persetujuan |
| 24 | Pajak per Produk (inklusif/eksklusif, PPN 0% / bebas) | Fitur | PARTIAL | BE+FE | sale-service.js:322 memakai satu taxRate global dari getPosAccountingSettings; taxinclusive, taxmode: 0 hit |
| 25 | QRIS Dinamis dengan Konfirmasi Otomatis | Fitur | PARTIAL | EXT | payment-service.js:191 dan accounting-service.js:43 hanya label tender qris; integrasi provider hanya invoice Xendit |
| 26 | Integrasi EDC / Mesin Kartu (ECR) | Fitur | MISSING | EXT | ecr, cardterminal, cardreader: 0 hit (edc hanya label tender) |
| 27 | Gateway Alternatif & e-Wallet Langsung (Midtrans, DOKU, GoPay, OVO, ShopeePay) | Fitur | MISSING | EXT | midtrans, doku, faspay, gopay, ovo, shopeepay, linkaja: 0 hit; payment-gateway.js hanya Xendit |

### 2.2 Penjualan B2B

| No | Nama | Tipe | Status | Usaha | Bukti |
|---|---|---|---|---|---|
| 28 | Sales Order B2B (SO, DO, Faktur) | Menu | PARTIAL | BE+FE | sales-quotation-routes.js dan register quotation-conversions; salesorder, pesananpenjualan: 0 hit |
| 29 | Faktur Penjualan B2B & Proforma Invoice | Menu | PARTIAL | BE+FE | hanya register b2b-invoice-settlements dan b2b-consolidated-billing; proforma, fakturpenjualan, salesinvoice: 0 hit |
| 30 | Kunjungan Sales & Canvassing (check-in GPS, rencana rute) | Menu | MISSING | BE+FE | salesvisit, canvassing, visitplan, fieldvisit: 0 hit |
| 31 | Dropship Penjualan | Fitur | MISSING | BE+FE | dropship, directship: 0 hit |
| 32 | Blanket / Kontrak Sales Order | Fitur | MISSING | BE+FE | blanketorder, frameworkorder: 0 hit |
| 33 | Revisi / Versi Penawaran | Fitur | MISSING | BE+FE | quotationversion, quoterevision, revisionno: 0 hit |

### 2.3 Produk

| No | Nama | Tipe | Status | Usaha | Bukti |
|---|---|---|---|---|---|
| 34 | Master Merek (Brand) | Menu | PARTIAL | BE+FE | kolom brand varchar(100) di 013-frontend-erp-fields.sql tanpa master atau UI; productbrand, brandmaster: 0 hit |
| 35 | Kompatibilitas Produk (UI) | Menu | PARTIAL | FE | customer-engagement-routes.js rute /compatibilities tidak dipanggil FE mana pun |
| 36 | Data Nutrisi & Alergen Produk | Fitur | MISSING | BE+FE | nutrition, allergen: hanya register audit food-safety-allergen-audits, tanpa data per produk |

### 2.4 Persediaan & Gudang

| No | Nama | Tipe | Status | Usaha | Bukti |
|---|---|---|---|---|---|
| 37 | Klasifikasi ABC / XYZ | Menu | MISSING | BE+FE | abcanalysis, abcclass, paretoa, xyz: 0 hit |
| 38 | Packing Station (verifikasi kemas) | Menu | MISSING | BE+FE | packingstation, packstation, packinglist: 0 hit (fulfillment hanya picking dan shipment) |
| 39 | Cross-Docking | Fitur | MISSING | BE+FE | crossdock: 0 hit |
| 40 | Kitting / Perakitan Bundel Fisik | Fitur | MISSING | BE+FE | kitting, assemblyorder, disassembly: 0 hit |
| 41 | Revaluasi Persediaan | Fitur | MISSING | BE+FE | inventoryrevalu, revaluasipersediaan, costadjust: 0 hit (revaluasi kurs ada, bukan persediaan) |
| 42 | Gudang 3PL / Multi-Pemilik Stok | Fitur | MISSING | BE+FE | 3pl, thirdparty, clientwarehouse, multiowner: 0 hit |
| 43 | Label Pallet SSCC & GS1/GTIN | Fitur | MISSING | BE+FE | sscc, pallet, gs1, gtin: 0 hit |
| 44 | Integrasi RFID | Fitur | MISSING | EXT | rfid, nfc: 0 hit |

### 2.5 Pembelian & Pemasok

| No | Nama | Tipe | Status | Usaha | Bukti |
|---|---|---|---|---|---|
| 45 | Blanket PO / Release PO dari Kontrak | Fitur | PARTIAL | BE+FE | supplier-contract-routes.js menyimpan kontrak, tetapi tidak ada release PO; blanketpo: 0 hit |
| 46 | Anggaran Pembelian (Open-to-Buy) | Fitur | MISSING | BE+FE | purchasebudget, budgetpembelian, openbuy: 0 hit |
| 47 | Reverse Auction / e-Auction | Fitur | MISSING | BE+FE | auction, lelang: 0 hit (supplier-tender-evaluations hanya evaluasi tender) |
| 48 | Uang Muka Pemasok | Fitur | MISSING | BE+FE | vendoradvance, supplieradvance, vendordeposit, prepayment: 0 hit |
| 49 | Host-to-Host Bank untuk Pembayaran Pemasok | Fitur | MISSING | EXT | hosttohost, h2h, bankfile, klikbca, snap: 0 hit (export-bank.csv ada hanya untuk payroll) |
| 50 | EDI Pemasok | Fitur | MISSING | EXT | edi, edifact: 0 hit |
| 51 | Modul Impor & Kepabeanan (HS code, PIB, bea masuk) | Menu | MISSING | BE+FE | hscode, tariff, customs, beacukai, importpurchase: 0 hit (landed cost ada sebagai register) |
| 52 | Forecast Sharing / CPFR ke Pemasok | Fitur | MISSING | BE+FE | forecastshare, cpfr, supplierforecast: 0 hit |
| 53 | Vendor Managed Inventory (VMI) | Fitur | MISSING | BE+FE | vmi, vendormanaged: 0 hit |

### 2.6 Akuntansi

| No | Nama | Tipe | Status | Usaha | Bukti |
|---|---|---|---|---|---|
| 54 | Jurnal Pembalik (Reversal) Jurnal Umum | Fitur | MISSING | BE+FE | accounting-routes.js tidak punya rute reversal jurnal umum; revers hanya untuk payroll (hris-routes.js reverse-journal); revers di accounting-service.js: 0 hit |
| 55 | Hapus Piutang & Penyisihan Piutang (CKPN) | Fitur | MISSING | BE+FE | writeoff, baddebt, bad_debt, piutangmacet: 0 hit di accounting-service.js |
| 56 | Aging Utang Usaha (bucket umur) | Fitur | PARTIAL | BE+FE | accounting-service.js:933 receivablesAging hanya piutang; laporan payables kumulatif tanpa bucket |
| 57 | Anggaran Akuntansi & Budget vs Actual | Menu | PARTIAL | BE+FE | anggaran hanya per cabang di store-operations-routes.js /budgets dan business-planning-service.js; anggaran per akun GL: 0 hit |
| 58 | Cost Center & Profit Center Umum | Menu | PARTIAL | BE+FE | costcenter hanya di hris-finance-service.js (khusus payroll); profitcenter: 0 hit |
| 59 | Dimensi Analitik & Akuntansi Proyek | Menu | MISSING | BE+FE | projectaccounting, jobcost, analyticaccount, accountingdimension: 0 hit |
| 60 | Pelepasan / Penjualan Aset Tetap | Fitur | MISSING | BE+FE | accounting-routes.js /assets hanya acquisitions dan depreciations; assetdisposal, disposalaset: 0 hit |
| 61 | Biaya Dibayar Dimuka & Akrual (amortisasi) | Fitur | MISSING | BE+FE | prepaid, biayadibayardimuka, amortisasi: 0 hit |
| 62 | Pendapatan Diterima Dimuka (Deferred Revenue) | Fitur | MISSING | BE+FE | deferredrevenue, unearned, pendapatanditerimadimuka: 0 hit |
| 63 | Akuntansi Sewa PSAK 73 (ROU & liabilitas sewa) | Fitur | PARTIAL | BE+FE | hanya register branch-lease-obligations di operational-register-modules.js; psak73, rightofuse: 0 hit |
| 64 | Rasio Keuangan | Menu | MISSING | BE+FE | financialratio, rasiokeuangan, currentratio: 0 hit |
| 65 | Laporan Perubahan Ekuitas | Menu | MISSING | BE+FE | accounting-service.js:1845 hanya trial-balance, income-statement, balance-sheet, general-ledger, cash-flow, dst; perubahanekuitas: 0 hit |
| 66 | Catatan atas Laporan Keuangan (CALK) | Fitur | MISSING | BE+FE | calk, notestofinancial: 0 hit |
| 67 | Giro / Cek Mundur | Menu | MISSING | BE+FE | giro, cheque, bilyet, postdatedcheck: 0 hit |
| 68 | Pinjaman Bank & Jadwal Amortisasi | Menu | MISSING | BE+FE | bankloan, loanschedule, pinjamanbank: 0 hit (employee-loans hanya pinjaman karyawan) |
| 69 | Bank Garansi & Letter of Credit | Fitur | MISSING | BE+FE | bankguarantee, garansibank, letterofcredit: 0 hit |

### 2.7 Pajak (e-Faktur, Coretax, PPh)

| No | Nama | Tipe | Status | Usaha | Bukti |
|---|---|---|---|---|---|
| 70 | Data NPWP / NIK / NITKU Pelanggan & Vendor | Fitur | MISSING | BE+FE | npwp, nik, taxid di customer-service.js, vendor-service.js, 013-frontend-erp-fields.sql: 0 hit |
| 74 | PPh 23 atas Pembayaran Pemasok | Selesai | Opsi potong PPh 23 saat membayar tagihan pemasok (tarif 2%/15%, otomatis 2x tanpa NPWP/NIK), akun Utang PPh 23 (2130, migrasi 186), register per masa pajak dengan nomor bukti potong dan ekspor CSV di `/admin/accounting/pph23`. |
| 72 | SPT Masa PPN (rekap PK/PM) | Selesai | Rekap PPN keluaran (POS, tagihan piutang, dikurangi retur) dan register faktur pajak masukan (migrasi 187) dengan aturan PKP, batas 3 masa, dan satu kali kredit per faktur, di `/admin/accounting/vat`. PPN masukan belum dijurnal otomatis. |
| 71 | Integrasi Coretax / DJP (e-Faktur API) | Fitur | PARTIAL | EXT | manual-tax-submission-routes.js dan manual-tax-submissions-page.ts hanya mencatat pelaporan manual; coretax, djponline: 0 hit |
| 72 | SPT Masa PPN (rekap PK/PM, siap lapor) | Menu | PARTIAL | BE+FE | accounting-service.js:1846 laporan tax adalah saldo akun utang pajak; sptmasa, vatreturn: 0 hit |
| 73 | PPh 21 Skema TER (PMK 168/2023) | Fitur | PARTIAL | BE+FE | hris-payroll-calculator.js dan hris-finance-service.js memakai PTKP + brackets (pph21_brackets); tarifefektif, pp58, ter: 0 hit |
| 74 | PPh 23 (jasa, sewa, royalti) atas Pembayaran Pemasok | Fitur | MISSING | BE+FE | pph23, withholdingtax, potongpajak: 0 hit |
| 75 | PPh 4(2) Final (sewa, konstruksi, UMKM 0,5%) | Fitur | MISSING | BE+FE | pph42, pphfinal, umkm: 0 hit |
| 76 | PPh 22 (impor / pembelian) | Fitur | MISSING | BE+FE | pph22: 0 hit |
| 77 | PPh 25 Angsuran Bulanan | Fitur | MISSING | BE+FE | pph25: 0 hit |
| 78 | Rekonsiliasi Fiskal | Menu | MISSING | BE+FE | fiscalreconciliation, rekonsiliasifiskal, koreksifiskal: 0 hit |
| 79 | SPT Tahunan Badan | Menu | MISSING | BE+FE | spttahunan, pphbadan: 0 hit |
| 80 | e-Billing / Kode Billing Pajak | Fitur | MISSING | EXT | ebilling, kodebilling, ntpn: 0 hit |
| 81 | Validasi NPWP / NIK via DJP atau Dukcapil | Fitur | MISSING | EXT | validatenpwp, dukcapil, nikvalidation: 0 hit |
| 82 | Kalender & Pengingat Pajak | Menu | MISSING | BE+FE | taxcalendar, kalenderpajak, taxdeadline: 0 hit |
| 83 | e-Meterai (Peruri) | Fitur | MISSING | EXT | emeterai, materai, peruri: 0 hit |

### 2.8 HR & Payroll

| No | Nama | Tipe | Status | Usaha | Bukti |
|---|---|---|---|---|---|
| 84 | Absensi Face Recognition | Fitur | MISSING | EXT | facerecognition, faceattendance, selfieattendance: 0 hit |
| 85 | Integrasi Mesin Fingerprint (ADMS / ZKTeco) | Fitur | MISSING | EXT | fingerprintmachine, adms, zkteco, mesinfinger: 0 hit |
| 86 | Timesheet Proyek | Menu | MISSING | BE+FE | timesheet, projecthours: 0 hit |
| 87 | Perhitungan Pesangon / Uang Pisah PHK | Fitur | MISSING | BE+FE | pesangon, severance, terminationpay, uangpisah: 0 hit (offboarding checklist ada) |
| 88 | THR Otomatis | Fitur | MISSING | BE+FE | thr, tunjanganhariraya: 0 hit di hris-finance-service.js dan hris-payroll-calculator.js |
| 89 | Pelaporan BPJS (SIPP / e-Dabu) | Fitur | MISSING | EXT | sipp, edabu: 0 hit (iuran BPJS sudah dihitung di hris-finance-service.js) |
| 90 | Wajib Lapor Ketenagakerjaan (WLKP) | Fitur | MISSING | EXT | wlkp, wajiblapor, disnaker: 0 hit |
| 91 | Payroll Borongan & Upah Harian | Fitur | MISSING | BE+FE | piecerate, borongan, dailywage, upahharian: 0 hit |
| 92 | LMS / E-Learning (kursus, kuis) | Menu | PARTIAL | BE+FE | hris-routes.js /training/programs dan hris-governance-service.js training_resource; elearning, coursecatalog, quizscore: 0 hit |

### 2.9 CRM & Pelanggan

| No | Nama | Tipe | Status | Usaha | Bukti |
|---|---|---|---|---|---|
| 93 | Manajemen Lead | Menu | MISSING | BE+FE | leadscore, leadstatus, leadsource, prospect, crmlead: 0 hit |
| 94 | Pipeline / Opportunity Penjualan | Menu | MISSING | BE+FE | opportunity, salespipeline, dealpipeline, salesfunnel: 0 hit |
| 95 | Aktivitas & Tugas Tindak Lanjut Sales | Menu | MISSING | BE+FE | crmtask, crmactivity, salesactivity: 0 hit |
| 96 | SMS Gateway | Fitur | MISSING | EXT | smsgateway, zenziva, sendsms, twilio: 0 hit; saluran notifikasi hanya push, whatsapp, email |
| 97 | Chatbot Layanan Pelanggan | Fitur | MISSING | EXT | chatbot, autoreply, dialogflow: 0 hit (chat-routes.js tanpa bot) |
| 98 | Program Afiliasi | Menu | MISSING | BE+FE | affiliate, afiliasi: 0 hit (referral ada sebagai register) |
| 99 | Template Pesan Terkelola (Email / WhatsApp) | Menu | MISSING | BE+FE | emailtemplate, mailtemplate, templateemail: 0 hit |
| 100 | Integrasi Call Center / CTI | Fitur | MISSING | EXT | callcenter, telephony, cti, voip: 0 hit |
| 101 | Kartu Member Digital (Apple / Google Wallet) | Fitur | MISSING | EXT | walletpass, applewallet, googlewallet, memberqr, membercard: 0 hit |
| 102 | Otomasi Pemasaran (Customer Journey / Trigger) | Menu | MISSING | BE+FE | customerjourney, journey: 0 hit; crm-campaign-routes.js hanya audiens dan aktivasi manual |
| 103 | Promo Ulang Tahun Otomatis | Fitur | MISSING | BE+FE | birthdaypromo, dateofbirth, tanggallahir di customer-service.js dan migrasi customer: 0 hit |

### 2.10 E-Commerce & Kanal

| No | Nama | Tipe | Status | Usaha | Bukti |
|---|---|---|---|---|---|
| 104 | Flash Sale | Fitur | MISSING | BE+FE | flashsale: 0 hit |
| 105 | Pemulihan Keranjang Ditinggalkan | Fitur | MISSING | BE+FE | abandonedcart, cartreminder: 0 hit; keranjang storefront hanya signal klien (storefront-page.ts:54) |
| 106 | SEO Toko Online (meta, sitemap) | Fitur | MISSING | BE+FE | seo, metatitle, sitemap: 0 hit |
| 107 | CMS Banner & Halaman Toko | Menu | MISSING | BE+FE | bannermanagement, cmspage, homepagebanner, carousel: 0 hit |
| 108 | Portal Reseller / Agen | Menu | MISSING | BE+FE | reseller, agenportal, dealer: 0 hit |
| 109 | Marketplace Blibli / Bukalapak / Zalora | Fitur | MISSING | EXT | blibli, bukalapak, zalora: 0 hit (marketplace-oauth-routes.js hanya Tokopedia, Shopee, Lazada, TikTok Shop) |
| 110 | Paylater / Cicilan Kartu (Kredivo, Akulaku) | Fitur | MISSING | EXT | paylater, kredivo, akulaku: 0 hit |
| 111 | Ulasan & Rating Produk Storefront | Fitur | MISSING | BE+FE | productreview, customerreview, rating: 0 hit |

### 2.11 Logistik & Armada

| No | Nama | Tipe | Status | Usaha | Bukti |
|---|---|---|---|---|---|
| 112 | Master Kendaraan | Menu | MISSING | BE+FE | vehiclemaster, fleetvehicle, platnomor, licenseplate, fleet: 0 hit |
| 113 | Master Driver & Penugasan | Menu | MISSING | BE+FE | drivermaster, drivermanagement, sopir: 0 hit |
| 114 | Pemeliharaan Armada & Pengingat STNK / KIR / Pajak | Menu | MISSING | BE+FE | fleetmaintenance, servicekendaraan, stnk, kir, pajakkendaraan: 0 hit |
| 115 | Pelacakan BBM | Menu | MISSING | BE+FE | fueltracking, fuellog, bbm: 0 hit |
| 116 | GPS Tracking Armada (telematika) | Fitur | MISSING | EXT | gpstracking, telematics, vehicletracking: 0 hit (delivery-route-map.ts hanya peta rute) |
| 117 | Aplikasi Driver (POD digital, status rute) | Menu | MISSING | BE+FE | driverapp, drivermobile: 0 hit |
| 118 | Load Planning (muatan kendaraan) | Menu | MISSING | BE+FE | loadplanning, cargoplanning: 0 hit |
| 119 | Manifest Pengiriman | Menu | MISSING | BE+FE | shipmentmanifest, manifest: 0 hit |

### 2.12 Manufaktur

| No | Nama | Tipe | Status | Usaha | Bukti |
|---|---|---|---|---|---|
| 120 | BOM Multi-Level (sub-assembly) | Fitur | PARTIAL | BE+FE | production-routes.js /recipes bersifat datar; multilevelbom, subrecipe, subassembly: 0 hit |
| 121 | Routing & Work Center | Menu | MISSING | BE+FE | workcenter, workstation, productionline: 0 hit |
| 122 | Capacity Planning Produksi | Menu | MISSING | BE+FE | productioncapacity, machinecapacity: 0 hit (capacityplanning hanya register gudang dan fulfillment) |
| 123 | Shop Floor Terminal Operator | Menu | MISSING | BE+FE | shopfloor: 0 hit |
| 124 | Costing Produksi (overhead & tenaga kerja) | Fitur | PARTIAL | BE+FE | production-service.js:242-251 hanya menjumlah biaya bahan baku; productioncost, laborhour, overhead: 0 hit |
| 125 | Varians Biaya Standar vs Aktual | Fitur | MISSING | BE+FE | costvariance, standardcost, selisihbiaya: 0 hit |
| 126 | OEE | Menu | MISSING | BE+FE | oee, overallequipment: 0 hit |
| 127 | Subkontrak / Maklon | Menu | MISSING | BE+FE | maklon, subcontract: 0 hit |
| 128 | Sparepart Mesin | Menu | MISSING | BE+FE | sparepart, sukucadang: 0 hit |

### 2.13 Kepatuhan & Tata Kelola

| No | Nama | Tipe | Status | Usaha | Bukti |
|---|---|---|---|---|---|
| 129 | Segregation of Duties (matriks konflik peran) | Fitur | MISSING | BE+FE | segregationofduties, sod, conflictingroles: 0 hit (access-reviews di governance-analytics-routes.js hanya tinjauan akses) |
| 130 | Manajemen Kontrak Umum (pelanggan, sewa, layanan) | Menu | PARTIAL | BE+FE | supplier-contract-routes.js hanya kontrak pemasok; contractmanagement, contractlifecycle: 0 hit |
| 131 | Document Management System Umum | Menu | MISSING | BE+FE | documentmanagement, dms, documentrepository: 0 hit (dokumen hanya HR di hris-routes.js /documents) |
| 132 | Tanda Tangan Elektronik | Fitur | MISSING | EXT | esign, electronicsignature, privy, tandatangandigital: 0 hit |
| 133 | Kalender Kepatuhan & Regulasi | Menu | MISSING | BE+FE | regulatorycalendar, compliancecalendar, kalenderregulasi: 0 hit (internal_obligation hanya untuk HR) |

### 2.14 Platform & Admin

| No | Nama | Tipe | Status | Usaha | Bukti |
|---|---|---|---|---|---|
| 134 | Single Sign-On (SAML / OIDC) di UI Login | Fitur | PARTIAL | FE | sso-service.js, auth-routes.js, 141-sso-and-governance.sql ada; halaman login FE tidak memiliki alur SSO |
| 135 | Kebijakan Password & Lockout Login | Fitur | MISSING | BE+FE | passwordpolicy, lockout, failedlogin, locked_until: 0 hit di auth-service.js dan migrasi |
| 136 | IP Allowlist | Fitur | MISSING | BE+FE | ipwhitelist, ipallowlist, cidr: 0 hit |
| 137 | Riwayat Login Pengguna | Menu | MISSING | BE+FE | loginhistory, loginattempt, lastloginat: 0 hit (account-security-page ada tetapi hanya sesi dan MFA) |
| 138 | Multi-Tenant | Fitur | MISSING | BE+FE | multitenant, tenantid, tenancy: 0 hit |
| 139 | Billing & Lisensi Tenant (SaaS) | Menu | MISSING | BE+FE | saasbilling, subscriptionplan, tenantbilling: 0 hit |
| 140 | Multi-Bahasa (i18n) | Fitur | MISSING | FE | i18n, ngxtranslate, translateservice: 0 hit |
| 141 | Branding / White-Label | Menu | MISSING | BE+FE | whitelabel, companylogo, brandcolor: 0 hit |
| 142 | Workflow Builder | Menu | MISSING | BE+FE | workflowbuilder, workflowdesigner, workflowdefinition: 0 hit |
| 143 | Approval Matrix Generik | Menu | PARTIAL | BE+FE | hanya hr_expense_approval_tiers (089-hris-financial-extensions.sql) dan inventory_approvals; approvalmatrix, approvalrule: 0 hit |
| 144 | Monitor & Pemicu Job Terjadwal | Menu | PARTIAL | FE | banyak cron (accounting-recurring-journal-cron.js, asset-depreciation-cron.js, dst) tanpa UI; operations-monitoring-service.js |
| 145 | Setup Wizard Onboarding | Menu | MISSING | BE+FE | setupwizard, onboardingwizard, initialsetup: 0 hit |
| 146 | Template & Cetak Dokumen PDF (invoice, PO, surat jalan) | Menu | MISSING | BE+FE | pdfkit, puppeteer, jspdf, documenttemplate, invoicepdf: 0 hit |
| 147 | Penomoran Dokumen Terkonfigurasi | Menu | MISSING | BE+FE | numbersequence, numberingrule, docsequence: 0 hit (documentnumber hanya milik HR policy documents) |
| 148 | Dashboard Builder (widget kustom) | Menu | MISSING | BE+FE | dashboardbuilder, dashboardwidget, customdashboard: 0 hit |
| 149 | Kuota & Pemakaian API per Key | Fitur | MISSING | BE+FE | apiusage, apiquota, requestcount: 0 hit (api-keys ada di integration-routes.js) |
| 150 | Provisioning Pengguna LDAP / SCIM | Fitur | MISSING | EXT | ldap, scim, activedirectory: 0 hit |
| 151 | Tema Gelap | Fitur | MISSING | FE | darkmode, darktheme, prefers-color-scheme: 0 hit |

### 2.15 Analitik

| No | Nama | Tipe | Status | Usaha | Bukti |
|---|---|---|---|---|---|
| 152 | Penghitung Pengunjung (Footfall) | Menu | MISSING | EXT | footfall, peoplecount, storetraffic: 0 hit |
| 153 | Asisten AI / Query Bahasa Alami | Fitur | MISSING | EXT | openai, gemini, anthropic, aiassistant, naturallanguage: 0 hit |
| 154 | Report Builder Interaktif / Pivot | Menu | MISSING | BE+FE | reportbuilder, adhocreport, pivot, crosstab: 0 hit (hanya laporan terjadwal di scheduled-custom-report-service.js) |
| 155 | Konektor BI / Data Warehouse (Metabase, Looker, Power BI) | Fitur | MISSING | EXT | datawarehouse, bigquery, metabase, powerbi, looker: 0 hit |
| 156 | Dashboard Penjualan Real-Time (WebSocket) | Fitur | MISSING | BE+FE | socket.io hanya di support-ticket-socket.service.ts; realtimedashboard: 0 hit |

### 2.16 Mobile

| No | Nama | Tipe | Status | Usaha | Bukti |
|---|---|---|---|---|---|
| 157 | PWA (service worker, instal ke layar) | Fitur | MISSING | FE | serviceworker, ngsw, workbox, webmanifest: 0 hit di FE |
| 158 | Web Push (langganan di browser) | Fitur | PARTIAL | FE | push-device-service.js dan notification-service.js (kanal push) ada; FE tidak punya pendaftaran subscription |
| 159 | Aplikasi Mobile Karyawan (ESS) | Menu | MISSING | EXT | employeeapp, employeemobile, mobileapp: 0 hit (endpoint /me/* sudah ada di hris-routes.js) |
| 160 | Aplikasi Mobile Salesman | Menu | MISSING | EXT | salesmanapp, mobilesalesapp: 0 hit |
| 161 | Aplikasi Mobile Pelanggan | Menu | MISSING | EXT | customerapp, customermobile: 0 hit (endpoint /me/* sudah ada di customer-routes.js) |
| 162 | Passkey / WebAuthn | Fitur | MISSING | BE+FE | webauthn, passkey, biometric: 0 hit |

### 2.17 Vertikal Industri

| No | Nama | Tipe | Status | Usaha | Bukti |
|---|---|---|---|---|---|
| 163 | Modul Apotek (resep, racikan, SIPNAP, SATUSEHAT) | Menu | MISSING | EXT | resepdokter, prescription, apotek, sipnap, satusehat, narkotika: 0 hit |
| 164 | Trade-in / Tukar Tambah | Fitur | MISSING | BE+FE | tradein, tukartambah, buyback: 0 hit |
| 165 | PPOB (pulsa, token listrik, tagihan) | Menu | MISSING | EXT | ppob, tokenlistrik, pulsa: 0 hit |

### 2.18 Pemasaran

| No | Nama | Tipe | Status | Usaha | Bukti |
|---|---|---|---|---|---|
| 166 | Anggaran Pemasaran & ROI Kampanye | Menu | MISSING | BE+FE | marketingbudget, campaignroi, marketingroi: 0 hit |
| 167 | Generator Voucher Massal | Fitur | MISSING | BE+FE | bulkvoucher, generatevoucher, vouchercode, batchvoucher, bulkcoupon: 0 hit |

## 3. Ringkasan

### Per domain

| Domain | MISSING | PARTIAL | Total |
|---|---|---|---|
| POS & Kasir | 20 | 7 | 27 |
| Penjualan B2B | 4 | 2 | 6 |
| Produk | 1 | 2 | 3 |
| Persediaan & Gudang | 8 | 0 | 8 |
| Pembelian & Pemasok | 8 | 1 | 9 |
| Akuntansi | 12 | 4 | 16 |
| Pajak (e-Faktur, Coretax, PPh) | 11 | 3 | 14 |
| HR & Payroll | 8 | 1 | 9 |
| CRM & Pelanggan | 11 | 0 | 11 |
| E-Commerce & Kanal | 8 | 0 | 8 |
| Logistik & Armada | 8 | 0 | 8 |
| Manufaktur | 7 | 2 | 9 |
| Kepatuhan & Tata Kelola | 4 | 1 | 5 |
| Platform & Admin | 15 | 3 | 18 |
| Analitik | 5 | 0 | 5 |
| Mobile | 5 | 1 | 6 |
| Vertikal Industri | 3 | 0 | 3 |
| Pemasaran | 2 | 0 | 2 |
| **Total** | **140** | **27** | **167** |

### Per tag usaha

| Usaha | MISSING | PARTIAL | Total |
|---|---|---|---|
| FE | 4 | 4 | 8 |
| BE+FE | 106 | 21 | 127 |
| EXT | 30 | 2 | 32 |

### Per tipe

Menu: 68. Fitur: 99.

## 4. Top 30 Prioritas

Urutan menurut nilai bisnis dibanding usaha. Nomor merujuk ke daftar di bagian 2.

1. **#54 Jurnal Pembalik (Reversal) Jurnal Umum** [MISSING, BE+FE]: Koreksi jurnal tanpa edit data adalah kebutuhan audit dasar; hanya tambah satu endpoint dan tombol karena payroll sudah punya pola reverse-journal.
2. **#70 Data NPWP / NIK / NITKU Pelanggan & Vendor** [MISSING, BE+FE]: Prasyarat e-Faktur dan Coretax; hanya kolom dan form di customer/vendor, tetapi memblokir tiga item pajak lain.
3. **#74 PPh 23 (jasa, sewa, royalti) atas Pembayaran Pemasok** [MISSING, BE+FE]: Kewajiban potong pajak di tiap pembayaran jasa/sewa; jurnal dan akun utang pajak sudah ada.
4. **#71 Integrasi Coretax / DJP (e-Faktur API)** [PARTIAL, EXT]: Coretax wajib sejak 2025; pencatatan manual sudah ada, jadi tinggal adapter API (butuh vendor/kredensial DJP).
5. **#72 SPT Masa PPN (rekap PK/PM, siap lapor)** [PARTIAL, BE+FE]: Data PPN sudah ada di laporan tax; rekap PK/PM siap lapor memberi nilai tinggi dengan usaha kecil.
6. **#73 PPh 21 Skema TER (PMK 168/2023)** [PARTIAL, BE+FE]: Skema TER berlaku sejak Januari 2024; kalkulator PPh 21 sudah ada, cukup ganti metode tarif.
7. **#56 Aging Utang Usaha (bucket umur)** [PARTIAL, BE+FE]: Aging piutang sudah ada; menyalin logika bucket ke utang usaha murah dan penting untuk arus kas.
8. **#55 Hapus Piutang & Penyisihan Piutang (CKPN)** [MISSING, BE+FE]: Piutang macet tidak bisa dihapus saat ini; neraca jadi menggelembung.
9. **#60 Pelepasan / Penjualan Aset Tetap** [MISSING, BE+FE]: Depresiasi sudah ada tetapi aset tidak bisa dilepas, sehingga nilai buku salah setelah aset dijual.
10. **#57 Anggaran Akuntansi & Budget vs Actual** [PARTIAL, BE+FE]: Anggaran cabang sudah ada; anggaran per akun dan realisasi menjadi laporan manajemen utama.
11. **#135 Kebijakan Password & Lockout Login** [MISSING, BE+FE]: Tanpa lockout dan kebijakan password, endpoint login rentan brute force; perbaikan kecil di auth-service.
12. **#23 Persetujuan Diskon Manual (PIN supervisor)** [PARTIAL, BE+FE]: Mengurangi kebocoran diskon; pola void-requests dan pos-risk-control dapat dipakai ulang.
13. **#13 Login Kasir via PIN / Kartu Badge** [MISSING, BE+FE]: PIN kasir mempercepat login shift dan memperkuat jejak audit; kecil di backend dan FE.
14. **#21 Aturan Pembulatan Kas** [MISSING, BE+FE]: Pembulatan tunai lazim di ritel Indonesia karena koin; perubahan kecil di checkout.
15. **#24 Pajak per Produk (inklusif/eksklusif, PPN 0% / bebas)** [PARTIAL, BE+FE]: Barang PPN 0% atau bebas PPN tidak bisa dijual benar dengan satu tarif global.
16. **#16 Promo Buy X Get Y / Mix & Match** [PARTIAL, BE+FE]: Promo Buy X Get Y paling sering dipakai ritel; engine promosi dan bundle sudah ada.
17. **#134 Single Sign-On (SAML / OIDC) di UI Login** [PARTIAL, FE]: Backend SSO sudah jadi; tinggal tombol dan alur callback di halaman login.
18. **#158 Web Push (langganan di browser)** [PARTIAL, FE]: Kanal push sudah ada di backend; FE hanya perlu pendaftaran subscription dan service worker.
19. **#157 PWA (service worker, instal ke layar)** [MISSING, FE]: Antrean offline sudah ada; PWA membuat kasir dan gudang dapat dipasang di tablet tanpa biaya aplikasi native.
20. **#146 Template & Cetak Dokumen PDF (invoice, PO, surat jalan)** [MISSING, BE+FE]: Invoice, PO, dan surat jalan resmi belum bisa dicetak sebagai PDF; dibutuhkan pelanggan B2B dan auditor.
21. **#93 Manajemen Lead** [MISSING, BE+FE]: Sales B2B belum punya pipa prospek; CRM kampanye dan RFM sudah ada sebagai fondasi.
22. **#88 THR Otomatis** [MISSING, BE+FE]: THR dibayar tiap tahun dan salah hitung berisiko hukum; engine payroll sudah ada.
23. **#87 Perhitungan Pesangon / Uang Pisah PHK** [MISSING, BE+FE]: PHK memerlukan hitungan pesangon sesuai aturan; offboarding checklist sudah ada.
24. **#99 Template Pesan Terkelola (Email / WhatsApp)** [MISSING, BE+FE]: Pesan WhatsApp sudah terkirim dari kode, tetapi isi pesan tidak bisa diubah admin.
25. **#105 Pemulihan Keranjang Ditinggalkan** [MISSING, BE+FE]: Storefront dan kanal WhatsApp ada; pemulihan keranjang langsung menaikkan konversi.
26. **#104 Flash Sale** [MISSING, BE+FE]: Flash sale menggerakkan penjualan online; engine harga dan promo sudah ada.
27. **#37 Klasifikasi ABC / XYZ** [MISSING, BE+FE]: Forecast dan replenishment sudah ada; ABC/XYZ mengarahkan prioritas stok dengan query agregat.
28. **#25 QRIS Dinamis dengan Konfirmasi Otomatis** [PARTIAL, EXT]: QRIS dominan di Indonesia; saat ini hanya label tender sehingga konfirmasi pembayaran masih manual (butuh PSP).
29. **#48 Uang Muka Pemasok** [MISSING, BE+FE]: Uang muka pemasok umum di pembelian impor dan bahan baku; utang usaha sudah ada.
30. **#89 Pelaporan BPJS (SIPP / e-Dabu)** [MISSING, EXT]: Iuran BPJS sudah dihitung; pelaporan SIPP/e-Dabu menutup siklus kepatuhan (butuh integrasi BPJS).

## 5. Kandidat yang Tidak Pasti

Kandidat berikut dibuang dari daftar karena bukti cenderung menunjukkan fiturnya ada, tetapi belum dapat dipastikan tanpa menjalankan aplikasi:

- Tampilan Customer 360 (`customers-page` dan `customer-rfm-page` mungkin sudah menyajikan riwayat lengkap).
- Survei NPS/CSAT pelanggan (`customer-engagement-routes.js /surveys` ada; cakupannya belum dibaca).
- Nomor serial/IMEI saat penjualan di kasir (serial ada di `inventory-routes.js /items/:itemType/:id/serials`, belum dicek di checkout).
- Kasir multi-mata-uang (menu Kurs & Revaluasi ada, penggunaan di kasir tidak dicek).
- Blacklist vendor (hanya register `supplier-compliance`; status vendor belum dicek).
- Metode costing persediaan FIFO atau rata-rata (menu Persediaan & HPP ada, metode tidak dibaca).
- Kalender libur nasional (`/work-calendar` di HRIS governance ada, isi libur nasional belum dicek).
- Pengiriman instan/same-day (adapter Biteship mungkin mendukung kurir instan).
- Preventive maintenance terjadwal peralatan (menu Antrean Pemeliharaan dan Kalibrasi ada, jadwal berkala tidak dibaca).
- Kalender promosi terpusat (hanya register `promotional-display-plans`, `category-reset-calendar`).
- E-wallet langsung: kandidat #27 tetap dicatat karena hanya invoice Xendit yang terbukti; Xendit sendiri dapat mendukung e-wallet.
- Item PARTIAL berbasis registry saja (#9, #10, #63) dapat dianggap EXISTS bila registry diterima sebagai fitur.

## Status pengerjaan (diperbarui setelah audit)

| # | Item | Status | Catatan |
|---|---|---|---|
| 35 | Kompatibilitas Produk (UI) | Selesai | Halaman `/admin/product-compatibilities`. Backend ditambah GET daftar dan DELETE, dan pasangan terbalik tidak lagi tercatat ganda. |
| 11 | Price Checker Kiosk | Selesai | Halaman `/price-checker` untuk admin, kasir, dan salesman. Harga memakai aturan harga kanal/cabang seperti di kasir. |
| 134 | Single Sign-On di UI Login | Selesai | Tombol per provider dan route callback `/login/sso`. Bug backend ikut diperbaiki: login SSO sebelumnya selalu gagal (`sso-service.js`). |
| 54 | Jurnal Pembalik (Reversal) | Selesai | `POST /accounting/journals/:id/reverse` dan tombol di Jurnal Umum. Hanya jurnal manual; satu kali per jurnal (migrasi 184). |
| 70 | Data NPWP / NIK / NITKU Pelanggan & Vendor | Selesai | Migrasi 185, validasi format dan kecocokan NITKU, status PKP. Hanya admin yang menerima data pajak pelanggan; NIK ikut dihapus saat anonimisasi. |

Temuan lain saat pengerjaan: pembuatan eliminasi intercompany (`accounting-consolidation-service.js`) selalu ditolak karena bug yang sama, dan sudah diperbaiki.
