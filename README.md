# Retail POS API

Backend Point of Sale untuk retail menggunakan Node.js 20+, Express, Joi, PostgreSQL/Sequelize, Redis, Kafka, dan Socket.IO. Validasi request dan konfigurasi environment menggunakan Joi; mapper terpisah menerjemahkan DTO ke model dan response. PostgreSQL adalah sumber kebenaran untuk produk, stok, transaksi, chat, dan outbox. Semua koneksi database, Redis, dan Kafka hanya perlu dapat diakses dari jaringan aplikasi; manifest staging tidak mengekspos port-port tersebut ke internet.

## Kebutuhan

- Node.js 20 atau lebih baru dan npm
- Docker Engine + Docker Compose (opsional, untuk semua service lokal)
- PostgreSQL 16+, Redis 7+, Kafka 3.9+ bila menjalankan API tanpa Compose

## Instalasi lokal

1. Salin `.env.example` menjadi `.env`; isi `JWT_ACCESS_SECRET` dengan nilai acak minimal 32 karakter. Siapkan `MFA_ENCRYPTION_KEY` dengan perintah yang dicontohkan di `.env.example` sebelum mengaktifkan TOTP. Simpan key ini dengan aman dan jangan menggantinya tanpa prosedur rotasi karena diperlukan untuk mendekripsi secret authenticator yang tersimpan. `ADMIN_PASSWORD` minimal 12 karakter dan hanya dipakai saat bootstrap admin.
2. Jalankan `docker compose up -d postgres redis kafka`, atau arahkan `.env` ke layanan lokal Anda. Compose memetakan Kafka ke `localhost:9094` untuk proses Node yang berjalan di host.
3. Instal dependency dan migrasikan schema:

   ```sh
   npm ci
   npm run db:migrate
   npm run db:seed-roles
   ```

4. Buat admin pertama dengan `ADMIN_NAME`, `ADMIN_EMAIL`, dan `ADMIN_PASSWORD` di `.env`:

   ```sh
   npm run admin:create
   ```

   Skrip tidak menimpa akun yang sudah ada. Setelah berhasil, hapus/rotasi `ADMIN_PASSWORD` dari `.env`.
5. Untuk data development, jalankan `npm run db:seed-erp` (alias: `npm run db:seed-demo`).
   Seed idempotent ini membuat 100 produk, 15 kategori produk, dan 15 data untuk setiap
   entitas ERP demo yang didukung, termasuk pembelian dan inventory loss. Seed ditolak di
   `NODE_ENV=production`.
6. Jalankan `npm run dev` untuk mode watch atau `npm start` untuk menjalankan API.

API lokal: `http://localhost:3000`. Jika database belum tersedia, migrasi/startup akan gagal secara eksplisit; jalankan migration sebelum API.

## Environment dan secrets

`.env.example` berisi nama konfigurasi, bukan kredensial siap produksi. Siapkan:

- `DATABASE_URL`: kredensial PostgreSQL aplikasi.
- Alternatif untuk environment yang sudah memakai variabel terpisah: `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DATABASE`, dan `DB_DIALECT=postgres`. Jika set `DB_*` digunakan, konfigurasi ini diprioritaskan daripada `DATABASE_URL`; password tidak perlu di-URL-encode.
- `REDIS_URL`: URL koneksi Redis (wajib menggunakan password di staging/production).
- Alternatif Redis: `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`. Jika `REDIS_URL` tanpa password diberikan bersama `REDIS_PASSWORD`, password tersebut tetap dipakai saat koneksi.
- `JWT_ACCESS_SECRET`: rahasia acak kuat minimal 32 karakter.
- `KAFKA_BROKERS`, `KAFKA_CLIENT_ID`, `KAFKA_GROUP_ID`.
- `CORS_ORIGINS`: origin UI yang diizinkan, dipisahkan koma.
- `PAYMENT_PROVIDER=mock` hanya untuk development/staging. Production menolak mock saat startup. Adapter `PAYMENT_PROVIDER=xendit` membuat Invoice IDR dan memerlukan `XENDIT_SECRET_KEY` serta `XENDIT_CALLBACK_TOKEN`; gunakan secret key dari environment Xendit yang sesuai (test/live). Callback token diatur pada dashboard Xendit dan dibandingkan secara constant-time. Alternatif provider lain memakai `PAYMENT_PROVIDER=custom` dan `PAYMENT_ADAPTER_MODULE`. Semua kredensial hanya di secrets, bukan repository.
- `ADMIN_PASSWORD`: rahasia bootstrap sementara; jangan gunakan sebagai password operasional berulang.
- `ERROR_LOG_PATH`: lokasi append-only JSON Lines untuk error server, default `logs/error.log`.
  Log error tidak menyimpan query string atau header request.
- `UPLOADS_DIR`: direktori penyimpanan gambar produk, default `uploads`. Direktori ini harus persisten dan masuk backup.
- `HR_BANK_ACCOUNT_ENCRYPTION_KEY`: opsional sampai fitur rekening payroll digunakan; wajib berupa Base64 dari 32 byte acak untuk mengenkripsi rekening bank karyawan. Simpan sebagai secret dan jangan mengubah nilainya tanpa rencana rotasi/dekripsi data yang sudah tersimpan.
- Email struk opsional: atur `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, dan `SMTP_FROM`. Untuk server SMTP dengan autentikasi, isi `SMTP_USER` serta `SMTP_PASSWORD` sebagai secrets. Jika SMTP tidak dikonfigurasi, transaksi boleh dibuat tanpa `customerEmail`; permintaan struk dengan email customer ditolak.
- Laporan email harian opsional: isi `DAILY_REPORT_RECIPIENT` (alamat operasional yang dipilih), SMTP harus aktif. Default jadwal `DAILY_REPORT_CRON=0 21 * * *` dengan `DAILY_REPORT_TIMEZONE=Asia/Jakarta`.
- Push mobile/web ke user kasir/admin pembuat transaksi: siapkan Firebase project dan service account, lalu set `FIREBASE_SERVICE_ACCOUNT_JSON` dari secret. Token perangkat didaftarkan melalui API terautentikasi.
- WhatsApp customer opsional: set `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_TEMPLATE_NAME`, dan `WHATSAPP_GRAPH_API_VERSION` dari Meta WhatsApp Cloud API. Buat/approve template berbahasa yang dipilih dengan dua parameter body (ID transaksi dan status). `WHATSAPP_LANGUAGE_CODE` default `id`. Akses token adalah secret; Graph API version harus versi yang masih didukung akun Meta Anda.

Access token JWT berumur singkat. Refresh token berupa token opaque, hanya hash/digest token disimpan di Redis; refresh berotasi sekali pakai dan reuse mencabut sesi. Redis adalah penyimpanan sesi/rate-limit, sehingga persistensi/AOF dan backup Redis diperlukan bila sesi harus bertahan saat restart.

## Test dan pemeriksaan

```sh
npm test
node --check src/server.js
```

Unit test menggunakan dependency mock/fake dan tidak memerlukan PostgreSQL, Redis, atau Kafka aktif. Test integration, migrasi live, Docker Compose, dan deployment memerlukan layanan/tool tersebut.

## Docker Compose

Buat `.env` dari `.env.example`, lalu:

```sh
docker compose up --build
docker compose exec api npm run admin:create
```

Compose menyediakan PostgreSQL, Redis, dan Kafka dengan volume persisten; gambar produk disimpan pada volume `product-uploads`. Port service lokal hanya bind ke loopback host; jangan mengubah bind menjadi publik. Nilai password Compose adalah kredensial development dan harus diganti bila konfigurasi Compose digunakan di lingkungan bersama.

## Endpoint utama

Semua endpoint API berada di `/api/v1`.

### POS shifts, promotions, loyalty, and reconciliation

Migration `026-pos-extended.sql` menambahkan schema untuk shift kasir, promosi, ledger poin loyalty, impor settlement, antrean offline, dan metadata channel/fulfillment transaksi. Migration `032-xendit-settlement-sync.sql` menambahkan metadata sinkronisasi idempoten Xendit. Migration harus diterapkan melalui prosedur deployment database yang biasa sebelum memakai endpoint baru. Kas yang diharapkan dihitung dari saldo awal + penjualan tunai berhasil − refund tunai pada shift tersebut.

Checkout menerima channel `in_store`, `online`, `phone`, atau `marketplace`, fulfillment counter/pickup/delivery, kupon opsional, serta penukaran poin customer. Harga dan kelayakan promo dihitung ulang oleh backend. Nilai tukar poin, belanja untuk memperoleh poin, dan ambang tier dapat diatur admin melalui `GET/PATCH /api/v1/pos/business-policy`; default awalnya Rp1 per poin, 1 poin per Rp10.000, dan ambang 1.000/5.000/20.000 poin.

Settlement CSV memakai header `reference,payment_method,amount` dan kolom `paid_at` opsional. `reference` harus cocok dengan referensi pembayaran yang sudah tercatat; impor hanya menandai baris cocok, berbeda, duplikat, atau tidak ditemukan. Admin juga dapat menjalankan sinkronisasi Xendit selama maksimal 31 hari per permintaan. Pencocokan memakai `reference_id` sebagai ID sale dan `product_id` sebagai ID invoice, tanpa membandingkan channel Xendit dengan metode pembayaran lokal. Status `SETTLED` hanya menunjukkan settlement ke saldo Xendit, bukan payout ke rekening bank. Kedua proses rekonsiliasi hanya mencatat hasil dan tidak mengubah status pembayaran POS. Sinkronisasi memerlukan `XENDIT_SECRET_KEY`; rentang tanggal dan batas pagination menjaga ukuran permintaan.

Kasir dapat mengantrekan checkout di browser ketika offline. Sinkronisasi memakai idempotency key yang sama dengan checkout dan tetap menjalankan validasi stok serta alur pembayaran backend. Transaksi antrean tidak dianggap lunas; periksa status sinkronisasi/pembayaran dan selesaikan rekonsiliasi eksternal sesuai prosedur operasional.

| Method | Path | Akses | Deskripsi |
|---|---|---|---|
| POST | `/auth/login` | Publik, rate limited | Login email/password |
| POST | `/auth/login/mfa` | Publik, rate limited | Selesaikan challenge TOTP satu kali setelah password benar |
| POST | `/auth/refresh` | Publik, rate limited | Rotasi refresh token |
| POST | `/auth/logout` | Authenticated | Cabut sesi yang sedang digunakan |
| GET/POST | `/auth/mfa`, `/auth/mfa/enrollment` | Authenticated | Lihat status MFA dan mulai enrollment TOTP setelah verifikasi password |
| POST | `/auth/mfa/enrollment/confirm`, `/auth/mfa/disable` | Authenticated, rate limited | Verifikasi TOTP untuk mengaktifkan atau menonaktifkan MFA |
| POST | `/auth/mfa/recovery-codes` | Authenticated, rate limited | Buat ulang 10 recovery codes setelah verifikasi password dan TOTP; kode lama langsung tidak berlaku |
| GET/DELETE | `/auth/sessions`, `/auth/sessions/:id` | Authenticated | Lihat sesi perangkat sendiri dan cabut sesi lain; sesi aktif berakhir saat refresh token kedaluwarsa |

Recovery codes hanya ditampilkan saat dibuat, disimpan sebagai hash, dan hanya dapat dipakai satu kali sebagai pengganti TOTP. Enrollment MFA menampilkan kode sebelum meminta login ulang; simpan kode di tempat aman. Endpoint tulis autentikasi juga tercatat dalam audit log tanpa menyimpan password, kode MFA, atau recovery code.
| GET | `/users?role=admin\|kasir\|salesman\|customer` | Admin | Daftar user (hash password tidak pernah dikembalikan) |
| POST | `/users` | Admin | Buat user admin/kasir/salesman/customer |
| PATCH | `/users/:id` | Admin | Ubah nama, email, role, atau status aktif |
| DELETE | `/users/:id` | Admin | Nonaktifkan user |
| GET/POST/PATCH/DELETE | `/salesmen` | Admin | CRUD akun salesman; role ditetapkan sebagai salesman |
| GET | `/user-roles` | Admin | Daftar role user (termasuk role salesman/customer) |
| POST | `/user-roles` | Admin | Tambah role user |
| PATCH | `/user-roles/:id` | Admin | Aktifkan/nonaktifkan atau ubah nama role |
| POST | `/notifications/devices` | Authenticated | Daftarkan token Firebase device (`token`, `platform`: `android`, `ios`, `web`) |
| DELETE | `/notifications/devices` | Authenticated | Hapus token Firebase milik user (`token`) |
| GET | `/products?page=1&limit=20&search=...` | Authenticated | Cari dan paginasi produk aktif (admin juga dapat melihat nonaktif); `warehouseId` opsional membatasi stok ke lokasi POS gudang tersebut |
| GET | `/products/:id` | Authenticated | Detail produk |
| POST | `/products` | Admin | Buat produk |
| PATCH | `/products/:id` | Admin | Ubah field produk |
| POST | `/products/:id/image` | Admin | Upload satu gambar JPEG/PNG/WebP (field multipart `image`, maksimal 5 MB) |
| PATCH | `/products/:id/stock` | Admin | Tambah/kurangi stok dengan adjustment integer |
| DELETE | `/products/:id` | Admin | Nonaktifkan produk tanpa menghapus riwayat transaksi |
| GET/POST/PATCH/DELETE | `/customers` | Admin (GET juga salesman) | CRUD pelanggan; salesman hanya melihat pelanggan yang ditugaskan kepadanya |
| POST/DELETE | `/customers/:id/image` | Admin | Upload/hapus gambar pelanggan (`image`, JPEG/PNG/WebP, maks. 5 MB) |
| GET/POST/PATCH/DELETE | `/product-categories` | Admin | CRUD kategori produk, termasuk query paginasi frontend |
| POST/DELETE | `/salesmen/:id/image` | Admin | Upload/hapus gambar salesman (`image`, JPEG/PNG/WebP, maks. 5 MB) |
| GET/POST/PATCH/DELETE | `/vendors`, `/raw-materials`, `/equipment` | Admin | Kelola vendor, persediaan bahan baku, dan peralatan |
| GET/POST | `/purchases` | Admin | Daftar berpaginasi melalui `POST /purchases/q`; catat pembelian bahan baku dan tambah stok secara atomik |
| GET/POST | `/inventory-losses` | Admin | Daftar write-off berpaginasi melalui `POST /inventory-losses/q`; POST membuat permintaan approval sebelum stok dikurangi |
| GET/POST | `/inventory/warehouses`, `/inventory/warehouses/:id/locations` | Admin | Kelola gudang dan lokasi stok; `PUT /inventory/warehouses/:id/default` menentukan gudang POS |
| GET | `/inventory/pos/warehouses` | Authenticated | Gudang aktif yang dapat dipakai POS |
| GET | `/inventory/pos/scan/lookup?code=...&warehouseId=...` | Authenticated | Lookup barcode/SKU produk atau bahan baku beserta ketersediaan per gudang |
| GET/POST | `/inventory/pos/reservations` | Authenticated | Lihat reservasi POS milik kasir dan reservasi stok produk untuk checkout; checkout harus memakai ID, gudang, produk, dan kuantitas yang sama |
| GET | `/inventory/balances`, `/inventory/reorder-alerts`, `/inventory/movements`, `/inventory/expiring-lots` | Admin | Saldo per lokasi (paginasi dan pencarian SKU/nama), rekomendasi restock berdasar minimum stok, histori ledger, dan batch yang mendekati/kedaluwarsa |
| GET/PUT | `/inventory/reorder-settings` | Admin | Lihat atau simpan ambang minimum dan target restock per gudang/barang; alert per gudang mengutamakan pengaturan ini |
| POST | `/inventory/receipts`, `/inventory/adjustments`, `/inventory/transfers` | Admin | Penerimaan multi-baris dengan biaya rata-rata tertimbang, penyesuaian, serta transfer multi-barang antar lokasi secara atomik |
| PATCH/GET | `/inventory/items/:itemType/:id/tracking`, `/inventory/items/:itemType/:id/serials` | Admin | Atur mode `none`, `batch_expiry`, atau `serial_number`; serial hanya dapat dijual/ditransfer jika tersedia di lokasi |
| GET/POST | `/inventory/stocktakes`, `/inventory/stocktakes/:id/post` | Admin | Buat draft opname multi-barang; posting membuat permintaan approval, lalu admin lain dapat memposting selisih ke ledger |
| GET/POST | `/inventory/approvals`, `/inventory/approvals/:id/approve`, `/inventory/approvals/:id/reject` | Admin | Antrian approval penyesuaian, write-off, dan stock opname; pemohon tidak bisa memutuskan permintaannya sendiri |
| GET | `/inventory/reports/history?from=YYYY-MM-DD&to=YYYY-MM-DD&page=1&limit=20` | Admin | Valuasi ledger historis, HPP/perputaran, umur lot, dan dead stock; filter gudang, pencarian, serta ambang dead-stock dapat digunakan |
| GET | `/inventory/operations-metrics` | Admin | Snapshot operasional pending approval, draft stock opname, lot kedaluwarsa/akan kedaluwarsa, dan nilai stok saat ini |
| GET/POST | `/inventory/purchase-orders` | Admin | Buat PO multi-item untuk produk atau bahan baku, pesan, batalkan, dan terima seluruh atau sebagian kuantitas ke lokasi gudang |
| POST | `/inventory/purchase-orders/:id/order`, `/inventory/purchase-orders/:id/cancel`, `/inventory/purchase-orders/:id/receive` | Admin | Transisi PO dan penerimaan atomik; receipt masuk karantina, mendukung landed cost berbasis nilai barang, dan membuat inspeksi QC |
| GET | `/inventory/quality/inspections` | Admin | Daftar inspeksi penerimaan PO dan item yang menunggu pemeriksaan |
| POST | `/inventory/quality/inspection-lines/:id/decision` | Admin | Putuskan QC item; barang diterima dipindah ke penyimpanan, barang ditolak tetap di karantina |
| GET/POST | `/inventory/transfer-orders` | Admin | Buat transfer antar-gudang dengan persetujuan terlebih dahulu |
| POST | `/inventory/transfer-orders/:id/approve`, `/inventory/transfer-orders/:id/reject`, `/inventory/transfer-orders/:id/dispatch`, `/inventory/transfer-orders/:id/receive` | Admin | Persetujuan oleh admin selain pemohon, lalu perpindahan stok melalui lokasi transit sampai diterima |
| GET/POST/PATCH | `/inventory/supplier-returns` | Admin | Catat klaim retur supplier dan transisikan status pengajuan, pengiriman, hasil diterima/ditolak/dikreditkan |
| GET/POST/PATCH | `/inventory/cycle-count/schedules`, `/inventory/cycle-count/tasks` | Admin | Jadwalkan hitung stok, buat tugas saat jatuh tempo, tautkan tugas ke stock opname dan selesaikan saat posting disetujui |
| GET/POST | `/inventory/recall/targets`, `/inventory/recall/:targetType/:id/hold`, `/inventory/recall/:targetType/:id/release` | Admin | Telusuri lot/serial, tahan atau lepaskan stok recall, dan audit alasan serta aktor |
| GET | `/inventory/recall/lots/:id/trace`, `/inventory/recall/serials/:id/trace` | Admin | Riwayat mutasi dan recall lot atau serial |
| GET/POST/PATCH | `/inventory/fulfillment/eligible-sales`, `/inventory/fulfillment/orders` | Admin | Buat fulfillment dari penjualan POS selesai dan kelola picking, packing, kurir/resi manual, pengiriman, serta pembatalan |
| PATCH | `/inventory/fulfillment/orders/:id` | Admin | Transisikan delivery `pending → picking → packed → shipped → delivered` atau pickup `pending → picking → packed → ready → collected`; pickup tidak memerlukan kurir/resi |
| GET | `/inventory/planning/forecast` | Admin | Forecast demand dari penjualan POS selesai dan saran pengadaan berbasis periode, lead time, safety stock, serta gudang |
| GET/POST | `/inventory/reservations` | Admin | Buat reservasi stok yang mengurangi jumlah tersedia; permintaan yang tidak tercukupi masuk backorder |
| POST | `/inventory/reservations/:id/allocate`, `/inventory/reservations/:id/release` | Admin | Alokasikan backorder setelah stok tersedia atau lepaskan reservasi inventory planning |
| GET/POST | `/inventory/bins`, `/inventory/putaway/tasks` | Admin | Kelola bin lokasi dan buat tugas penempatan barang; penyelesaian putaway memindahkan saldo melalui ledger inventory |
| POST | `/inventory/putaway/tasks/:id/complete` | Admin | Selesaikan tugas putaway secara atomik dengan transfer inventory |
| GET | `/inventory/supplier-scorecards` | Admin | Nilai pemenuhan PO, ketepatan waktu, lead time, dan retur supplier pada rentang periode |
| GET | `/inventory/reports/audit` | Admin | Audit mutasi penerimaan, transfer, penyesuaian, stocktake, dan write-off beserta pengguna dan nilai |
| POST | `/sales` | Admin/kasir/salesman | Buat transaksi; kirim `Idempotency-Key` unik dan `warehouseId` opsional untuk memilih gudang POS aktif. Salesman hanya dapat memilih pelanggan yang ditugaskan kepadanya |
| GET | `/sales/:id` | Admin atau pembuat transaksi | Periksa status transaksi |
| GET/POST | `/pos/shifts`, `/pos/shifts/current`, `/pos/shifts/:id/close` | Admin/kasir/salesman | Buka/tutup shift kasir dengan saldo awal, uang tunai terhitung, ekspektasi kas, dan selisih; kasir hanya dapat menutup shift sendiri |
| GET/POST | `/pos/promotions`, `/pos/promotions/active` | Admin; active juga authenticated kasir | Kelola dan lihat promosi; checkout memvalidasi kupon dan harga promosi produk di server |
| GET/PATCH | `/pos/business-policy` | Admin | Atur nilai penukaran poin, syarat poin yang diperoleh, dan ambang tier loyalty; perubahan berlaku pada transaksi baru |
| GET/POST | `/pos/offline-queue`, `/pos/offline-queue/:id/sync` | Kasir; admin dapat melihat antrean semua kasir | Simpan transaksi offline dengan idempotency key dan sinkronkan melalui checkout normal; status pending/gagal tetap terlihat dan tidak dianggap pembayaran berhasil |
| GET/POST | `/pos/settlements/imports` | Admin | Impor CSV rekonsiliasi settlement manual serta tinjau hasil pencocokan; tidak mengubah status pembayaran dan bukan integrasi provider |
| POST | `/pos/settlements/xendit-sync` | Admin | Ambil transaksi sukses Xendit untuk rentang maks. 31 hari dan cocokkan secara idempoten dengan ID sale atau invoice; tidak mengubah status pembayaran atau memverifikasi payout bank |
| GET | `/pos/analytics` | Admin | Ringkasan operasional POS dengan filter rentang tanggal |
| GET | `/sales-returns/sales/:saleId` | Admin | Lihat kuantitas retur yang tersisa dan serial yang tersedia |
| GET/POST | `/sales-returns` dan `/sales-returns/sales/:saleId` | Admin | Riwayat dan retur parsial penjualan; POST wajib mengirim `Idempotency-Key`, alasan, jumlah item, pilihan restock, serta serial untuk item serial |
| GET | `/reports/daily?date=YYYY-MM-DD` | Admin | Omzet, jumlah transaksi, produk terlaris (hanya transaksi `done`) |
| GET | `/reports/monthly?month=YYYY-MM` | Admin | Laporan bulanan |
| GET | `/reports/sales?from=YYYY-MM-DD&to=YYYY-MM-DD` | Admin | Transaksi selesai, omzet, dan jumlah transaksi |
| GET | `/reports/purchases?from=YYYY-MM-DD&to=YYYY-MM-DD` | Admin | Pembelian dan total pembelian |
| GET | `/reports/raw-materials`, `/reports/equipment` | Admin | Inventaris beserta total valuasi |
| GET | `/reports/profit-loss?from=YYYY-MM-DD&to=YYYY-MM-DD` | Admin | Pendapatan, HPP, write-off, laba kotor dan bersih |
| GET/POST/PATCH | `/accounting/accounts` dan `/accounting/accounts/:id` | Admin | Daftar, tambah, ubah nama, aktifkan, dan nonaktifkan akun; akun yang sudah dipakai jurnal/mapping tidak dapat dinonaktifkan |
| GET/POST | `/accounting/journals?from=YYYY-MM-DD&to=YYYY-MM-DD` | Admin | Daftar jurnal dan pencatatan jurnal umum seimbang |
| POST | `/accounting/opening-balances` | Admin | Posting saldo awal, selisih debit/kredit diarahkan ke laba ditahan, satu kali per tanggal |
| POST | `/accounting/cash-transactions`, `/accounting/expenses` | Admin | Posting kas/bank masuk-keluar dan beban operasional sebagai jurnal seimbang |
| GET | `/accounting/parties/:kind`, `/accounting/open-items/:kind` | Admin | Daftar customer/vendor aktif dan tagihan piutang/utang |
| POST | `/accounting/receivables`, `/accounting/open-items/:id/payments` | Admin | Buat tagihan piutang dan catat pelunasan piutang atau utang |
| GET | `/accounting/assets` | Admin | Daftar aset, nilai buku, status kapitalisasi dan jadwal penyusutan |
| POST | `/accounting/assets/:id/acquisitions`, `/accounting/assets/:id/depreciations` | Admin | Catat perolehan aset dan posting penyusutan bulanan |
| PUT | `/accounting/assets/:id/depreciation-schedule` | Admin | Atur nilai residu, umur manfaat, dan tanggal mulai penyusutan |
| GET | `/accounting/pos-settings` | Authenticated | Tarif pajak yang dipakai checkout POS |
| GET | `/accounting/dashboard?from=YYYY-MM-DD&to=YYYY-MM-DD` | Admin | Ringkasan pendapatan, laba, kas/bank, piutang, dan utang |
| GET | `/accounting/reports/:type?from=YYYY-MM-DD&to=YYYY-MM-DD` | Admin | Laba rugi, neraca, arus kas, buku besar, neraca saldo, penjualan, pembelian, persediaan, pajak, utang, dan piutang |
| GET/PATCH | `/accounting/settings` | Admin | Tarif pajak POS, pemetaan akun transaksi, persediaan, aset, biaya, dan metode pembayaran |
| GET | `/accounting/periods` | Admin | Daftar periode yang ditutup |
| POST | `/accounting/periods/close` | Admin | Tutup periode; jurnal baru pada tanggal tertutup ditolak |
| GET/POST/PATCH | `/hris/employees` | Admin | Data karyawan, tautan opsional ke akun login, struktur jabatan, gaji, status PTKP, kepesertaan BPJS, dan kuota cuti |
| GET/POST | `/hris/shifts`, `/hris/shift-assignments` | Admin | Kelola template shift dan jadwal kerja harian karyawan |
| GET/POST | `/hris/attendance`, `/hris/attendance/adjustments` | Admin | Lihat catatan absensi dan lakukan koreksi beralasan |
| POST | `/hris/me/attendance/check-in`, `/hris/me/attendance/check-out` | Authenticated employee | Absensi mandiri tanpa GPS; akun harus ditautkan ke profil karyawan |
| GET/POST | `/hris/leave-policies`, `/hris/leave-requests` | Admin | Atur kuota cuti berbayar/tidak berbayar, lihat permohonan dan putuskan melalui `/hris/leave-requests/:id/decision` |
| GET/POST | `/hris/me/leave-requests`, `/hris/me/overtime-requests` | Authenticated employee | Ajukan cuti atau lembur; permohonan membutuhkan persetujuan admin |
| GET/POST | `/hris/overtime-requests`, `/hris/overtime-requests/:id/decision` | Admin | Tinjau lembur dan setujui sebelum dimasukkan ke payroll |
| GET/POST | `/hris/payroll/rules`, `/hris/payroll/runs` | Admin | Kelola aturan PPh 21/BPJS bertanggal efektif dan buat draft payroll bulanan |
| GET/POST | `/hris/payroll/runs/:id`, `/hris/payroll/runs/:id/approve` | Admin | Tinjau rincian dan finalisasi payroll oleh admin selain pembuat |
| GET | `/hris/me/pay-slips` | Authenticated employee | Slip gaji hanya untuk payroll yang telah difinalisasi dan profil akun sendiri |
| GET/POST | `/hris/kpi-reviews`, `/hris/kpi-reviews/:id/approve` | Admin | Kirim review berbobot dan setujui oleh pihak lain; karyawan hanya melihat review miliknya melalui `/hris/me/kpi-reviews` |
| GET/POST/PATCH | `/hris/recruitment/openings`, `/hris/recruitment/candidates` | Admin | Kelola lowongan, kandidat, dan tahapan pipeline rekrutmen |
| GET/POST/PATCH | `/hris/lifecycle/tasks` | Admin | Checklist onboarding/offboarding per karyawan dengan status dan tenggat |
| GET/POST | `/hris/documents` | Admin | Daftar metadata dokumen dan masa berlaku; file disimpan di object storage privat melalui storage key, bukan di database |
| GET/POST/PATCH | `/hris/training/programs`, `/hris/training/enrollments` | Admin | Kelola program, peserta, status penyelesaian, dan hasil pelatihan |
| GET | `/hris/reports`, `/hris/approvals`, `/hris/audit-logs` | Admin | Ringkasan HR, antrean persetujuan lintas modul HR, dan audit aksi HRIS |
| GET | `/audit-logs?page=1&limit=20` | Admin | Riwayat aksi tulis, hasil request, dan filter audit |
| GET | `/chat/messages?limit=50` | Authenticated | Riwayat chat |
| GET | `/health/live` | Publik | Liveness |
| GET | `/health/ready` | Publik | Readiness PostgreSQL, Redis, Kafka |
| POST | `/webhooks/xendit/invoice` | Xendit, header `X-CALLBACK-TOKEN` | Callback status invoice (`PAID`, `EXPIRED`, `FAILED`) |

`POST /products/:id/image` menerima multipart/form-data dengan file field `image`. Server membatasi ukuran, memeriksa signature konten (bukan hanya MIME dari client), menghasilkan nama file acak, dan menyimpan URL seperti `/uploads/products/<id>.jpg` pada produk. Upload customer/salesman memakai pemeriksaan konten yang sama dan URL `/uploads/erp/<id>.jpg`. File dilayani dari `/uploads/...`; route upload hanya admin. Ganti gambar membersihkan file lama setelah metadata baru tersimpan.

Contoh upload:

```sh
curl -X POST http://localhost:3000/api/v1/products/PRODUCT_UUID/image \
  -H "Authorization: Bearer ACCESS_TOKEN" \
  -F "image=@./product-photo.jpg"
```

Setiap response produk menyediakan field `imageUrl`; nilainya `null` sampai gambar diunggah.

POS menyediakan shift kasir dan rekonsiliasi kas, promosi/kupon, konfigurasi loyalty, channel dan fulfillment, antrean offline ber-idempotency, impor settlement CSV manual, sinkronisasi transaksi Xendit, dan analytics operasional. Rekonsiliasi mencocokkan referensi dan nominal; Xendit `SETTLED` merujuk saldo Xendit, bukan payout bank, dan tidak mengubah status pembayaran POS. Antrean offline harus disinkronkan ketika koneksi pulih; stok, harga, pajak, dan status pembayaran tetap divalidasi server saat sinkronisasi sehingga mode ini bukan checkout offline yang menjamin stok atau pembayaran. Tinjau kebijakan loyalty sebelum produksi.

Menu POS admin `Kesiapan Layanan` menampilkan hasil readiness database, Redis, dan Kafka dari `/health/ready`; ini bukan pengganti metrics, alerting, atau monitoring riwayat. Sambungkan ke sistem observability eksternal untuk alert backlog outbox/Kafka, kegagalan backup, kapasitas, serta error pembayaran.

HRIS menghitung perkiraan potongan PPh 21 menggunakan annualisasi tarif progresif, PTKP, dan rekonsiliasi Desember; BPJS memakai rate/plafon yang dapat dikonfigurasi dengan tanggal efektif. Nilai awal wajib diverifikasi dan disesuaikan oleh petugas payroll terhadap ketentuan serta kelas risiko perusahaan sebelum pembayaran. Modul ini tidak menggantikan e-Bupot/e-Filing dan tidak mengirim transfer bank. Payroll hanya dapat dibuat setelah bulan kerja berakhir; draft harus disetujui admin berbeda sebelum slip gaji terlihat karyawan. Absensi mandiri tidak mengambil data lokasi.

Migrasi `025-hris-extended` menambahkan rekrutmen, checklist onboarding/offboarding, metadata dokumen, pelatihan, laporan, antrean persetujuan, dan audit HR. Migrasi `026-pos-extended` menambahkan operasi POS dan fulfillment; `027-hris-people-compensation` menambahkan organisasi, reimbursement, saldo cuti, pengembangan, komponen payroll, dan rekening payout terenkripsi; `028-pos-business-policies` menambahkan kebijakan loyalty yang dapat diatur. Dokumen HR masih metadata/storage key; unggah/unduh file harus dihubungkan ke object storage privat sebelum menyimpan berkas asli. Migrasi berjalan berurutan melalui `npm run db:migrate`; pastikan target `DATABASE_URL` dan backup sebelum menjalankannya.

### Kontrak API ERP untuk frontend

Endpoint ERP mengikuti envelope API yang sama: `{ "message": "Success", "data": ... }`.
Frontend mengonsumsi `data` sebagai array untuk daftar dan sebagai objek untuk hasil create/update.
Nilai kolom PostgreSQL `DECIMAL` dikirim sebagai string; frontend mengubahnya ke angka untuk
tampilan dan perhitungan.

Data salesman dikelola sebagai user dengan `role: "salesman"` melalui
`GET/POST/PATCH/DELETE /users` (gunakan `GET /users?role=salesman` untuk daftar khusus).
Penghapusan user menonaktifkan akun, bukan menghapus riwayat. Customer memiliki `salesmanId`
yang menunjuk ke user salesman aktif; satu salesman dapat menangani banyak customer. Salesman
hanya dapat melihat customer yang ditugaskan kepadanya.

Daftar customer mengembalikan array customer dengan `salesmanName`. Daftar pembelian
mengembalikan `items` dengan field `id`, `rawMaterialId`, `materialName`, `sku`, `quantity`,
`unitCost`, dan `lineTotal`. Pembuatan pembelian dan write-off memperbarui stok beserta catatan
transaksi secara atomik.

`POST /sales` menghitung harga dari data produk server, mereservasi stok dari gudang POS aktif yang dipilih (atau gudang POS default jika `warehouseId` tidak dikirim) dengan transaksi PostgreSQL, membuat snapshot item dan outbox secara atomik, lalu mengembalikan status `waiting` (HTTP 202). Dengan `PAYMENT_PROVIDER=xendit`, worker membuat Invoice IDR dengan `external_id` sama dengan UUID sale; `paymentUrl` muncul pada `GET /api/v1/sales/:id` setelah invoice dibuat. Nilai total harus berupa rupiah bulat. Atur callback URL Xendit ke `https://<domain>/webhooks/xendit/invoice` dan samakan callback verification token dengan secret `XENDIT_CALLBACK_TOKEN`. Callback memvalidasi token, sale ID, currency IDR, dan paid amount sebelum mengubah status. Callback berulang aman: status terminal hanya diterapkan sekali. Endpoint membalas HTTP 200 sesudah status/outbox tersimpan; kasus salah token, sale tak dikenal, atau mismatch tidak dianggap berhasil. Gunakan HTTPS dan jangan expose database, Redis, Kafka atau Kubernetes API.

Migrasi `014-accounting-ledger` membuat bagan akun dan pemetaan default; `015-accounting-operations` membuat sub-ledger piutang/utang dan jadwal aset. Saat pembayaran POS berhasil, jurnal kas/bank, pendapatan, pajak, HPP, dan persediaan diposting atomik bersama perubahan status pembayaran. Tarif pajak checkout hanya berasal dari `taxRate` di pengaturan akuntansi; tarif yang dikirim client tidak menjadi sumber perhitungan. Pembelian bahan baku diposting sebagai persediaan dan utang usaha serta membuat tagihan supplier dalam transaksi yang sama. Write-off stok juga mengurangi persediaan dan membukukan bebannya secara atomik.

Migrasi `016-inventory-ledger` membuat gudang/lokasi utama, saldo opening dari stok lama, ledger mutasi, lot, serial, dan stock opname. POS mengurangi stok dari gudang POS default (dapat diubah oleh admin); biaya HPP menggunakan biaya rata-rata tertimbang per lokasi, sedangkan item batch dipilih FEFO. Penerimaan pembelian, POS, write-off, transfer, penyesuaian dan stock opname memperbarui ledger serta cache stok produk/bahan baku dalam transaksi. Atur mode batch atau serial saat saldo barang sudah nol; stok legacy tetap `none` setelah migrasi. Jalankan `npm run db:migrate` setelah mem-backup dan mengonfirmasi target database; migrasi belum otomatis dijalankan oleh perubahan kode.

Migrasi `017-sales-returns` menambahkan pencatatan retur POS. Retur mengunci transaksi asal, membatasi kuantitas terhadap penjualan dan retur sebelumnya, mengembalikan serial/lot ke lokasi penjualan hanya jika restock dipilih, serta membuat jurnal refund dan pembalikan HPP dalam transaksi yang sama. Admin membuka `/admin/sales-returns` dan mencari berdasarkan ID transaksi pada struk. Jalankan `npm run db:migrate` untuk menerapkan migrasi ini; jangan jalankan ke database produksi tanpa memastikan target dan backup.

Migrasi `018-warehouse-reorder-settings` menambahkan konfigurasi minimum dan target restock per gudang. Tanpa konfigurasi khusus, ambang alert tetap mengikuti minimum stok global produk/bahan baku yang sudah ada.

Migrasi `019-inventory-approvals` menambahkan kontrol dua pihak untuk penyesuaian stok, write-off, dan posting stock opname. Permintaan yang menunggu tidak mengubah saldo; hanya admin lain yang dapat menyetujui dan melakukan posting secara atomik. Migrasi `020-inventory-expiry-index` menambahkan indeks untuk metrik lot kedaluwarsa. Terapkan migrasi menggunakan `npm run db:migrate` setelah memastikan `DATABASE_URL` menunjuk database yang benar dan backup tersedia.

Migrasi `021-inventory-operations` menambahkan purchase order/receipt, klaim retur supplier, jadwal dan tugas cycle count, hold/audit recall lot-serial, serta fulfillment. Penerimaan PO menambah ledger inventory tetapi tidak membuat jurnal utang supplier; retur supplier hanya pencatatan klaim/status dan tidak mengurangi stok maupun membuat jurnal settlement. Penjualan POS sudah mengurangi stok saat checkout, sehingga fulfillment tidak mengurangi stok lagi. Pengiriman memakai kurir/resi manual tanpa API eksternal. Hold recall mencegah stok terkait dipilih POS maupun transfer. Tugas cycle count harus dimulai sebelum dibuatkan stock opname; task selesai hanya setelah approval stock opname diposting. Terapkan migrasi dengan `npm run db:migrate` setelah memastikan target database dan backup; migrasi belum dijalankan oleh perubahan kode.

Migrasi `022-inventory-planning` menambahkan tipe lokasi/bin, reservasi dan backorder, serta tugas putaway. Reservasi mengurangi available-to-promise tetapi belum terhubung otomatis ke checkout POS, expiry otomatis, atau penjualan; admin mengalokasikan backorder secara manual. Forecast adalah rekomendasi sederhana dari rata-rata penjualan selesai, bukan model statistik dan tidak membuat PO otomatis. Scorecard supplier dihitung dari PO/penerimaan/retur yang tercatat dalam aplikasi; audit melaporkan mutasi inventory yang tersimpan di ledger. Sebelum migrasi, pastikan `DATABASE_URL` menunjuk database yang benar dan backup tersedia; jangan anggap skema siap sampai `npm run db:migrate` berhasil.

Laporan inventory historis menghitung kuantitas/nilai saldo dari ledger hingga tanggal akhir yang dipilih, HPP dari mutasi penjualan/retur, umur berdasarkan sisa mutasi per lot, dan dead stock berdasarkan hari sejak mutasi terakhir. Nilai umur yang tidak terhubung ke lot ditampilkan terpisah. Snapshot `/inventory/operations-metrics` adalah metrik operasional untuk monitoring, bukan pengganti alerting/observability produksi.

Skrip uji beban pembacaan inventory dibatasi ke `localhost`, maksimal 500 request, dan concurrency maksimal 10. Jalankan hanya pada backend lokal:

```powershell
$env:LOAD_TEST_TOKEN = "<local-admin-access-token>"
$env:LOAD_TEST_REQUESTS = "50"
$env:LOAD_TEST_CONCURRENCY = "5"
npm run inventory:load-test
```

Skrip hanya memanggil endpoint metrik baca dan menolak host selain localhost; jangan gunakan konfigurasi ini untuk menguji production.

Tagihan pelanggan dan pelunasan piutang/utang membuat jurnal pada transaksi yang sama dengan pembaruan sub-ledger. Transaksi kas/bank, beban operasional, dan saldo awal juga divalidasi serta diposting sebagai jurnal seimbang. Saldo awal menggunakan satu jurnal per tanggal; selisihnya diposting ke akun laba ditahan. Aset peralatan harus dikapitalisasi secara eksplisit dengan memilih akun pembayaran, baru kemudian jadwal garis lurus dapat dibuat. Penyusutan diposting per bulan secara berurutan; periode yang sudah pernah diposting atau tertutup ditolak. Metode pembayaran (`cash`, `bank_transfer`, `card`) dapat dipetakan ke akun aset. Penutupan periode bersifat permanen melalui API aplikasi.

Field opsional `customerEmail` meminta notifikasi email; sukses berisi struk, sedangkan kegagalan berisi status dan alasan. `customerPhone` menggunakan format E.164 (`+628...`) dan `whatsappOptIn: true` adalah persetujuan eksplisit untuk notifikasi WhatsApp. Jika opt-in aktif, nomor wajib tersedia dan konfigurasi WhatsApp harus aktif. Email/WhatsApp hanya untuk customer; push FCM dikirim ke user kasir/admin pembuat transaksi yang perangkatnya terdaftar. Web menerima status transaksi real-time melalui Socket.IO `sale:status`. Semua outbox status notifikasi dibuat dalam transaksi yang sama dengan perubahan status pembayaran; worker retry menggunakan backoff. Pengiriman bersifat at-least-once sehingga crash setelah provider menerima pesan dapat menyebabkan duplikasi. Kegagalan pembayaran mengembalikan stok dan notifikasi diberi status gagal. Status juga tersedia lewat `GET /sales/:id`. Endpoint laporan API memakai UTC; email ringkasan harian menggunakan zona waktu yang dikonfigurasi.

Laporan profit/loss menghitung pendapatan transaksi `done` dikurangi HPP snapshot dan write-off; pembelian bahan baku menambah persediaan, bukan beban langsung. Net profit tidak memasukkan beban operasional lain. Data penjualan sebelum migrasi HPP menggunakan harga pokok produk yang tersedia saat migrasi untuk mengisi snapshot historis.

Cron laporan berjalan di proses API setiap hari pukul 21.00 waktu Asia/Jakarta (dapat diubah melalui `DAILY_REPORT_CRON` dan `DAILY_REPORT_TIMEZONE`). Email merangkum transaksi `done` pada tanggal kalender tersebut beserta produk terlaris. Scheduler memerlukan SMTP dan `DAILY_REPORT_RECIPIENT`; tabel `daily_report_runs` menghindari pengiriman ganda untuk tanggal yang sama. Saat menjalankan lebih dari satu replika, lease database mengurangi duplikasi, namun untuk production disarankan menjalankan scheduler sebagai worker tunggal khusus.

Audit trail otomatis mencatat operasi tulis API (termasuk login/refresh/logout dan callback pembayaran), aktor bila terautentikasi, aksi, jenis/ID resource, status hasil, nama field yang dikirim, waktu, IP, user-agent, dan request ID. Nilai body tidak disimpan agar password, token, pesan, dan data customer tidak masuk ke audit log. Admin dapat membaca data melalui `GET /api/v1/audit-logs` dengan filter `page`, `limit`, `userId`, `action`, `resourceType`, `outcome`, `from`, dan `to` (ISO date-time; batas `to` eksklusif). Akses tulis ke tabel hanya melalui migrasi/database operator; audit write failure dicatat ke logger tetapi tidak membatalkan respons bisnis, sehingga konfigurasi backup, monitoring, retensi, dan kontrol akses database tetap diperlukan. Untuk kepatuhan yang mensyaratkan jejak yang tidak dapat diubah atau transaksi audit atomik, tambahkan penyimpanan append-only/WORM dan desain transaksi audit khusus.

Contoh body transaksi dengan email dan WhatsApp:

```json
{
  "items": [{ "productId": "PRODUCT_UUID", "quantity": 1 }],
  "discount": { "type": "amount", "value": "0" },
  "taxRate": "0",
  "amountPaid": "15000",
  "customerEmail": "customer@example.com",
  "customerPhone": "+6281234567890",
  "whatsappOptIn": true
}
```

Mobile/web client harus meminta izin notifikasi sesuai platform, memperoleh token melalui Firebase Client SDK, mengirimnya ke `POST /api/v1/notifications/devices`, dan menghapusnya saat sign-out/opt-out. Web client juga perlu Firebase Messaging service worker dan konfigurasi Firebase public web app; kredensial service account hanya untuk backend dan tidak boleh dikirim ke client. Siapkan template WhatsApp transactional yang disetujui Meta sebelum mencoba pengiriman.

Socket.IO menerima JWT access token di `handshake.auth.accessToken`. Client harus meminta room `store` dengan `chat:join` sebelum menerima chat; `chat:send` memvalidasi pesan, membatasi rate per user, dan menyimpan pesan sebelum broadcast. Room `user:<id>` untuk status transaksi hanya diikuti socket user tersebut; admin mendapat notifikasi admin.

## K3s staging satu VPS

Manifest berada di `k8s/staging`. Ini konfigurasi **staging satu VPS, single replica, non-HA**, bukan target produksi:

1. Siapkan K3s, storage class default dengan PVC persisten, Traefik, dan firewall. Dari internet buka hanya 80/443 (serta SSH yang dibatasi sumber tepercaya). Jangan expose Kubernetes API, PostgreSQL, Redis, atau Kafka ke publik.
2. Buat DNS `pos.example.com` mengarah ke IP VPS. Ganti host placeholder `pos.example.com` di ConfigMap dan Ingress. Siapkan sertifikat dan secret TLS `pos-tls` di namespace `staging`:

   ```sh
   kubectl create namespace staging
   kubectl -n staging create secret tls pos-tls --cert=fullchain.pem --key=privkey.pem
   ```

3. Siapkan file secret environment di luar repository dengan keys `DATABASE_URL`, `REDIS_URL`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `JWT_ACCESS_SECRET`, `ADMIN_NAME`, `ADMIN_EMAIL`, dan `ADMIN_PASSWORD`. Untuk Xendit, tambahkan `XENDIT_SECRET_KEY` serta `XENDIT_CALLBACK_TOKEN`, dan ubah `PAYMENT_PROVIDER` di ConfigMap menjadi `xendit`. Untuk cron harian, tambahkan `DAILY_REPORT_RECIPIENT` dan kredensial SMTP ke secret; set `SMTP_HOST`/`SMTP_FROM` (serta `SMTP_PORT`/`SMTP_SECURE` bila perlu) sesuai server email. Jika push/WhatsApp digunakan, tambahkan `FIREBASE_SERVICE_ACCOUNT_JSON`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_LANGUAGE_CODE`, dan `WHATSAPP_GRAPH_API_VERSION` ke secret `pos-secrets`. Semua variabel integrasi opsional kecuali fitur terkait dipakai. Samakan kredensial database/Redis antara URL aplikasi dan service:

   ```sh
   kubectl -n staging create secret generic pos-secrets --from-env-file=/path/aman/pos-secrets.env
   ```

   File secret harus hanya dapat dibaca operator dan tidak boleh dimasukkan ke repository, image, issue, atau log. Buat juga secret `ghcr-pull` bertipe `kubernetes.io/dockerconfigjson` dengan token GHCR berizin `read:packages`; gunakan token minimal-privilege dan jangan simpan file Docker config di repository.
4. Ganti image placeholder di `k8s/staging/api.yaml` dengan image GHCR yang sudah dipush, lalu jalankan `kubectl apply -k k8s/staging`. Tunggu PostgreSQL, Redis, Kafka dan API ready. Kustomize membuat PVC untuk database, Redis, Kafka, dan gambar produk; data tetap ada saat pod restart, tetapi PVC satu VPS bukan backup.
5. Buat admin pertama dengan menjalankan `node scripts/create-admin.js` di container API setelah secret bootstrap tersedia. Setelah berhasil, rotasi/hapus `ADMIN_PASSWORD` dari secret dan restart deployment.

Kustomize tidak membuat resource `Secret`; `pos-secrets`, `ghcr-pull`, dan `pos-tls` harus disediakan operator. Untuk bootstrap admin, jalankan `kubectl -n staging exec deploy/pos-api -- node scripts/create-admin.js`, lalu hapus key `ADMIN_PASSWORD` dari secret dan restart deployment. Untuk production, gunakan secret manager/external secrets, TLS lifecycle terkelola, PostgreSQL HA, Redis/Kafka yang sesuai kebutuhan, dan image policy.

## GitHub Actions CI/CD

Workflow `.github/workflows/ci-cd.yml` menjalankan `npm ci`, unit test, syntax check, dan Docker build; pada push ke `main` ia push image ke GHCR, lalu deploy melalui SSH ke VPS dengan `kubectl set image` dan `rollout status`. Runner tidak mengakses Kubernetes API secara publik. Deployment awal Kustomize harus sudah dibuat manual.

Set GitHub Actions secrets:

- `DEPLOY_HOST`, `DEPLOY_USER`: VPS dan user deploy.
- `DEPLOY_SSH_KEY`: private SSH key khusus deployment.
- `DEPLOY_KNOWN_HOSTS`: host key VPS yang diverifikasi sebelumnya.

Repository workflow `GITHUB_TOKEN` dipakai untuk push GHCR. Buat `ghcr-pull` di cluster terpisah untuk pull image private. Batasi user SSH ke operasi kubectl yang diperlukan dan lindungi branch `main`; deploy SSH tidak membuka port Kubernetes API ke runner.

## Backup, persistensi, dan batasan

- Buat backup PostgreSQL terjadwal/encrypted ke storage terpisah dari VPS (contoh: dump konsisten + WAL/PITR sesuai RPO), dan lakukan uji restore berkala. PVC saja bukan backup; kehilangan VPS/disk dapat menghilangkan seluruh data.
- Backup isi direktori/volume gambar produk bersama database dan uji pemulihannya; metadata produk saja tidak menyimpan berkas gambar.
- Aktifkan backup/persistensi Redis yang sesuai karena allowlist sesi, refresh-token digest, dan rate-limit disimpan di sana. Kafka dan Redis pada manifest masing-masing hanya satu replica.
- Outbox persisten di PostgreSQL menjadi sumber retry publish ke Kafka. Tetap monitor lag Kafka, backlog outbox, kapasitas disk, kegagalan backup, dan alert readiness.
- Sebelum rilis schema, buat backup terverifikasi, jalankan migrasi berurutan pada salinan/staging, jalankan tes serta smoke test POS/HRIS, dan verifikasi readiness. Siapkan prosedur restore/rollback dan lakukan simulasi pemulihan; jangan menganggap migrasi otomatis dapat dibatalkan.
- Staging satu VPS bersifat non-HA dan memiliki single points of failure. Payment mock hanya untuk development/staging dan ditolak pada startup production.
- Xendit tersedia sebagai adapter invoice. Sebelum production, pemilik harus memilih secara eksplisit environment key Xendit (test atau live), memasukkan secret yang sesuai, menyiapkan callback URL/token, dan menguji alur serta rekonsiliasi di lingkungan yang dipilih. Jangan menaruh credentials di repo atau manifest. Jangan klaim pembayaran live berfungsi sebelum konfigurasi provider diverifikasi.




cd C:\kafka
.\bin\windows\zookeeper-server-start.bat .\config\zookeeper.properties

cd C:\kafka
.\bin\windows\kafka-server-start.bat .\config\server.properties
