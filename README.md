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
   Seed idempotent ini membuat 20 produk induk dan 80 product variant, 15 kategori produk, 25 data untuk entitas ERP
   demo seperti pelanggan, pemasok, bahan baku, peralatan, pembelian, dan inventory loss,
   serta data contoh HRIS untuk karyawan, rekrutmen, lifecycle, dokumen, pelatihan,
   persetujuan, organisasi, reimbursement, cuti, pengembangan, dan audit. Seed ditolak di
   `NODE_ENV=production`.
   Seed demo juga memastikan 13 master satuan dan 18 konversi tersedia; untuk mengisi satuan saja, jalankan `npm run db:seed-units`.
   Untuk menambahkan contoh produk jual berbasis gram, mililiter, dan sentimeter beserta stok demo, jalankan `npm run db:seed-unit-sales`.
   Nama realistis customer, sales, vendor, bahan baku, peralatan, dan produk pada data demo lama dapat diterapkan tanpa mengubah stok atau transaksi pembelian dengan `npm run db:seed-real-names`; kategori dummy lama dinonaktifkan. Nama demo tidak mewakili pelanggan atau perusahaan nyata, dan kontak email seed tetap memakai domain `.example.test`.
6. Jalankan `npm run dev` untuk mode watch atau `npm start` untuk menjalankan API.

API lokal: `http://localhost:3000`. Jika database belum tersedia, migrasi/startup akan gagal secara eksplisit; jalankan migration sebelum API.

## Docker development dan VPS production

- `docker compose up -d --build` menjalankan API, PostgreSQL, Redis, dan Kafka dalam jaringan Docker. API memakai `.env.dev`, jadi koneksi antarkontainer memakai hostname service `postgres`, `redis`, dan `kafka`; tidak perlu mengisi IP Docker manual. Ubah password development lokal di `.env.dev` dan `docker-compose.yml` bila dipakai oleh orang lain.
- `.env.dev` dan `.env.production` sengaja tidak dilacak Git. Template production tersedia secara lokal dengan nilai endpoint dan secret kosong; isi alamat database/Redis/Kafka VPS, domain UI pada `CORS_ORIGINS`, secret JWT, kredensial provider, serta admin bootstrap sebelum menjalankan container.
- `docker-compose.production.yml` hanya menjalankan API, karena database, Redis, dan Kafka production diasumsikan sudah disediakan di VPS/VPC. API hanya bind ke `127.0.0.1:3000` untuk diproxy oleh Nginx/Caddy. Saat konfigurasi lengkap, jalankan `docker compose -f docker-compose.production.yml up -d --build` dari backend.
- Untuk deployment production, buat backup database/volume, pasang TLS dan firewall di reverse proxy, batasi port database/Redis/Kafka ke jaringan privat, dan simpan salinan environment di secret manager VPS.

Migration 141 menambahkan SSO OIDC, tinjauan akses, persetujuan ekspor sensitif dua pihak, definisi dan ringkasan KPI, serta pencatatan funnel toko. Governance dan analitik tersedia di `/api/v1/governance`; kirim event storefront lewat `POST /storefront/events`. Konfigurasikan `SSO_PROVIDERS_JSON` dan `SSO_FRONTEND_CALLBACK_URL` setelah membuat aplikasi OIDC. Akun SSO harus sudah ada di sistem dan emailnya harus terverifikasi.

API perbandingan harga pemasok membaca kontrak aktif pada `/api/v1/governance/vendors/price-comparison`. Marketplace payout saat ini direkonsiliasi lewat CSV provider; otomasi settlement API memerlukan kredensial dan akses endpoint dari masing-masing marketplace.

Migration 142 menambah histori perubahan produk, persetujuan perubahan harga oleh pengguna kedua, produk pengganti, pengumuman internal dengan tanda baca, kasus layanan pelanggan, serta preferensi dan tampilan tersimpan per pengguna. API-nya ada pada `/api/v1/internal`; frontend admin tersedia di `/admin/internal-workflows`. Scorecard pemasok menghitung ketepatan waktu, kelengkapan kuantitas, dan hasil inspeksi dari PO/penerimaan yang sudah dicatat.

## POS operational controls

Migration `080-pos-operational-controls` menambahkan dana kas kecil metode imprest, transaksi dan serah-terima kas, impor mutasi bank CSV, serta slot pickup dengan kapasitas per gudang. Jalankan migrasi melalui `npm run db:migrate` sebelum menggunakan endpoint `/api/v1/pos/cash-funds`, `/api/v1/pos/cash-handoffs`, `/api/v1/pos/bank-statements`, dan `/api/v1/pos/fulfillment/pickup-slots`.

Impor mutasi menerima header `transaction_date,reference,direction,amount` dan kolom opsional `description`; tanggal berformat ISO (`YYYY-MM-DD`), arah `credit` atau `debit`, dan nominal positif. Impor hanya mencatat hasil pencocokan untuk ditinjau—tidak mengubah transaksi atau jurnal. Slot pickup dibuat untuk gudang tertentu; kapasitasnya diperiksa kembali secara transaksional saat fulfillment pickup dibuat.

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
- Marketplace nonaktif secara default. Adapter resmi mendukung OAuth, pemetaan SKU, sinkronisasi harga/stok, penerbitan listing dengan payload kategori marketplace, dan impor pesanan untuk Shopee, TikTok Shop/Tokopedia, serta Lazada. Atur `MARKETPLACE_PROVIDER=official`, `MARKETPLACE_ENABLED=true`, `MARKETPLACE_TOKEN_ENCRYPTION_KEY`, dan `MARKETPLACE_APPLICATIONS_JSON`, lalu hubungkan toko dari menu Marketplace. Lihat [panduan konfigurasi marketplace](./docs/marketplace-setup.md). Blibli dan provider lain memerlukan adapter khusus melalui `MARKETPLACE_PROVIDER=custom` dan `MARKETPLACE_ADAPTER_MODULE`; adapter mengekspor `marketplaceAdapter` dengan fungsi `publishProduct`, `syncInventory`, `pullOrders`, dan `acknowledgeOrder`. Kurir tetap dikonfigurasi terpisah melalui adapter kurir atau provider Biteship.
- `ADMIN_PASSWORD`: rahasia bootstrap sementara; jangan gunakan sebagai password operasional berulang.
- `ERROR_LOG_PATH`: lokasi append-only JSON Lines untuk error server, default `logs/error.log`.
  Log error tidak menyimpan query string atau header request.
- `UPLOADS_DIR`: direktori penyimpanan gambar produk, default `uploads`. Direktori ini harus persisten dan masuk backup.
- `HR_BANK_ACCOUNT_ENCRYPTION_KEY`: opsional sampai fitur rekening payroll digunakan; wajib berupa Base64 dari 32 byte acak untuk mengenkripsi rekening bank karyawan. Simpan sebagai secret dan jangan mengubah nilainya tanpa rencana rotasi/dekripsi data yang sudah tersimpan.
- Email struk opsional: atur `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, dan `SMTP_FROM`. Untuk server SMTP dengan autentikasi, isi `SMTP_USER` serta `SMTP_PASSWORD` sebagai secrets. Jika SMTP tidak dikonfigurasi, transaksi boleh dibuat tanpa `customerEmail`; permintaan struk dengan email customer ditolak.
- Laporan email harian opsional: isi `DAILY_REPORT_RECIPIENT` (alamat operasional yang dipilih), SMTP harus aktif. Default jadwal `DAILY_REPORT_CRON=0 21 * * *` dengan `DAILY_REPORT_TIMEZONE=Asia/Jakarta`.
- Backup PostgreSQL: `DATABASE_BACKUP_DIR` default `D:\RetailBackups`, retensi 30 hari, backup harian pukul 02.00 WIB, dan uji restore mingguan pukul 03.00 WIB. Direktori wajib di luar repository dan pada volume yang dilindungi BitLocker. Server memerlukan `pg_dump` dan `pg_restore`; atur `DATABASE_PG_DUMP_PATH`/`DATABASE_PG_RESTORE_PATH` ke path absolut jika tidak ada di `PATH`. Restore test membuat database sementara bernama acak, memverifikasi tabel hasil restore, lalu menghapus hanya database uji tersebut.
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

## Privasi pelanggan

Migration `074-customer-privacy-controls.sql` adds customer access/erasure requests and retention policies. Apply it through the normal migration process after checking the target database and backup; the migration is not run by this code change. Customers can submit requests and download an approved data export at `/shop/privacy`; administrators review/complete requests and manage policies at `/admin/customer-privacy`.

Customer endpoints are `GET/POST /api/v1/privacy/me/requests` and `GET /api/v1/privacy/me/export?requestId=...`. Admin endpoints are `GET /api/v1/privacy/requests`, `PATCH /api/v1/privacy/requests/:id/review`, `POST /api/v1/privacy/requests/:id/complete`, `GET/PUT /api/v1/privacy/retention-policies`, and `GET /api/v1/privacy/retention-candidates`. Data export is allowed only after approval and records its latest export time. Erasure requires a separate approval and completion, blocks while store credit, loyalty points, or receivables remain, invalidates the account, redacts direct identifiers and support/warranty text, removes recurring-order schedules, and preserves financial/audit records. Enabled profile policies list eligible candidates; enabled support-content policies list only resolved/closed tickets past the configured period. An admin must provide a review reason and explicitly redact a support candidate via `POST /api/v1/privacy/retention-candidates/support/:id/redact`; the subject and messages are redacted in one transaction and the reviewer/reason are retained in `customer_privacy_retention_actions` (migration `090`). No automatic deletion is performed. Customers can manage email, SMS, and WhatsApp marketing consent at `/shop/privacy`; changes are retained as consent events and included in approved exports. Address book entries are managed in the customer portal at `/shop/orders` and included in approved exports. Transactional notifications remain separate from marketing preferences.

## Endpoint utama

Semua endpoint API berada di `/api/v1`.

### Multi-cabang

Migration `036-store-branches.sql` membuat tabel cabang, menautkan gudang ke cabang, dan menetapkan semua pengguna/gudang lama ke `MAIN` agar data existing tetap dapat digunakan. Terapkan dengan `npm run db:migrate`. Admin mengelola cabang melalui `/api/v1/branches`, dan penetapan `branchIds` tersedia saat membuat atau memperbarui pengguna. Gudang baru menerima `branchId` opsional dan memakai cabang `MAIN` bila tidak dikirim.

Migration `101-pos-service-ticket-branches.sql` menambahkan asal cabang pada tiket servis POS. Tiket baru harus dikaitkan ke cabang yang dipilih; admin dengan satu cabang mendapat cabang itu sebagai default, sedangkan admin lintas cabang memilih cabang aktif di navigasi. Data tiket lama dengan cabang kosong tidak muncul bagi akun bercabang. Daftar dan tindakan tiket, rental, dan layaway memeriksa cabang tiket atau lokasi stok terkait.

Akses POS pengguna non-admin dan admin yang memiliki penugasan cabang dibatasi pada gudang cabangnya untuk scanner, reservasi, pembukaan shift, kutipan harga, checkout, dan detail transaksi. Admin tanpa penugasan eksplisit tetap memiliki akses global untuk kompatibilitas. Laporan penjualan, pembelian, bahan baku, peralatan, laba rugi, dan terjadwal menerapkan cakupan cabang. Daftar dan aksi gudang/inventory, purchase order, retur supplier, fulfillment, QC, cycle count, recall, biaya/budget cabang, operasi toko, capacity/replenishment, peralatan, retur penjualan, antrean void, tinjauan anomali transaksi, tiket servis, rental, dan layaway juga memeriksa penugasan cabang. Kas kecil, serah-terima kas, dan daftar shift POS sudah difilter per cabang. Data retur supplier dan tiket servis lama dengan `branch_id` kosong tidak ditampilkan kepada akun terbatas; migration `099-supplier-return-branches.sql`, `100-pos-cash-handoff-branches.sql`, dan `101-pos-service-ticket-branches.sql` menambahkan relasi untuk data baru. Katalog bersama (produk, vendor, bahan baku, kategori), akun pengguna/role, monitoring, audit log, dan pengaturan akuntansi adalah data lintas cabang. Audit cakupan lanjutan masih diperlukan untuk mutasi bank dan settlement, pesanan khusus POS, kontrak/keuangan supplier, aset akuntansi yang terhubung ke peralatan, serta sebagian alur POS operasional.

Migration `037-role-permissions.sql` menambahkan izin tugas per role, `038-inventory-approval-branches.sql` mengikat permintaan approval ke cabang asalnya, dan `039-customer-accounts.sql` menautkan akun pelanggan ke profil loyalty. Admin dapat memberi role `inventory.approvals.view` dan/atau `inventory.approvals.decide`; pemegang izin decide otomatis dapat melihat antrian hanya dari cabang yang ditugaskan, dan keputusan lintas cabang ditolak backend. Laporan tetap admin-only; endpoint yang belum menerapkan cakupan cabang menolak admin terbatas.

### POS shifts, promotions, loyalty, and reconciliation

Migration `026-pos-extended.sql` menambahkan schema untuk shift kasir, promosi, ledger poin loyalty, impor settlement, antrean offline, dan metadata channel/fulfillment transaksi. Migration `032-xendit-settlement-sync.sql` menambahkan metadata sinkronisasi idempoten Xendit. Migration `042-pos-payment-methods.sql` memperluas metode pembayaran untuk cicilan/tagihan, `046-promotion-stacking.sql` menambahkan kontrol izin tumpuk promosi (default eksklusif), `047-promotion-bundles.sql` menambahkan diskon nominal untuk komposisi bundle produk, `048-pos-gift-cards.sql` menambahkan kartu saldo, ledger penggunaan, kolom tender gift card pada transaksi, serta akun liabilitas 2200, dan `049-pos-gift-card-refunds.sql` menambahkan pengembalian saldo ke kartu asal. Bundle menerapkan diskon per set lengkap, tidak dapat ditumpuk, dan bersaing dengan kupon/promo lain berdasarkan penghematan terbesar. Gift card diterbitkan admin dengan tender berbayar dan dapat dipakai bersama tunai/QRIS/EDC; tender transfer/kartu asinkron tidak digabungkan. Saat refund default, porsi tender gift card dikembalikan ke kartu asal secara proporsional dan sisanya mengikuti metode eksternal transaksi; memilih metode refund manual mengalihkan seluruh refund ke metode tersebut. Migration harus diterapkan melalui prosedur deployment database yang biasa sebelum memakai endpoint baru. Kas yang diharapkan dihitung dari saldo awal + penjualan tunai setelah dikurangi tender gift card − refund tunai pada shift tersebut.
Migration `078-pos-cash-denominations.sql` menyimpan snapshot hitung kas shift berdasarkan pecahan Rp100 sampai Rp100.000; server memverifikasi jumlah pecahan sama dengan total kas yang dikirim. Kas kecil imprest, safe drop, dan serah-terima uang masih belum tercakup.
Migration `063-customer-store-credit.sql` menambahkan saldo akun store credit pelanggan, ledger kredit/pemakaian/pembalikan, dan akun liabilitas terpisah 2210. Store credit dapat diterbitkan melalui refund POS, dipakai sebagai tender penuh atau campuran pada checkout toko, dilihat bersama riwayatnya di portal pelanggan, dan dikembalikan otomatis ke saldo pada refund metode awal. Saldo pelanggan dikunci saat digunakan dan setiap perubahan saldo dicatat dalam transaksi database yang sama; pembelian online tidak menerima store credit. Migration ini belum dijalankan pada database target.
Migration `064-loyalty-point-expiration.sql` menambahkan lot poin, alokasi pemakaian FIFO, dan masa berlaku 12 bulan untuk poin yang diperoleh setelah migrasi. Saldo poin yang sudah ada saat migrasi dipertahankan sebagai saldo legacy tanpa kedaluwarsa karena tanggal perolehannya tidak dapat dibuktikan dari data lama. Job harian pukul 02.00 WIB mencatat poin yang kedaluwarsa ke ledger; pengurangan dan ledger berjalan dalam transaksi database. Migration ini belum dijalankan pada database target.
Migration `065-customer-order-schedules.sql` menambahkan jadwal pengingat pesanan mingguan/bulanan dari transaksi pelanggan yang sudah lunas. Job harian membuat notifikasi sekali per periode; pelanggan meninjau ulang katalog, harga, stok, dan pembayaran secara manual. Jadwal tidak membuat transaksi atau menarik pembayaran otomatis. Terapkan migrasi setelah memastikan database target dan backup; migrasi belum dijalankan.
Migration `043-customer-price-rules.sql` menambahkan harga kontrak per customer dan minimum kuantitas pada jadwal harga POS. Aturan customer mengungguli harga umum; aturan gudang mengungguli aturan semua gudang dalam cakupan customer yang sama. Checkout memeriksa harga dan minimum kuantitas kembali di backend; penawaran hanya berlaku mulai tanggal efektif dan untuk customer/kanal/gudang yang cocok.

Migration `094-pos-merchandising.sql` menambahkan status jual produk per cabang beserta riwayat immutable, permintaan/persetujuan quality hold, stok terpisah dengan `stockType` `display` atau `demo` (default `display`), kebijakan markdown, substitusi produk yang disetujui, layout rak dan inspeksi, serta checklist kesiapan produk baru. Checkout memblokir produk berstatus hold/discontinued dan quality hold aktif yang sudah disetujui; harga clearance mengikuti batas markdown/margin cabang. Admin mengelola fitur di `/admin/pos-merchandising`; katalog pratinjau kasir tersedia melalui `GET /api/v1/pos-merchandising/catalog-preview?branchId=...`. Terapkan migrasi melalui proses deployment database yang biasa sebelum memakai endpoint tersebut; migrasi belum dijalankan pada database target.

Checkout menerima channel `in_store`, `online`, `phone`, atau `marketplace`, fulfillment counter/pickup/delivery, kupon opsional, serta penukaran poin customer. Poin yang ditukar dialokasikan ke lot dengan masa kedaluwarsa terdekat terlebih dahulu; poin dari sale yang gagal dikembalikan ke lot asal hanya bila lot belum kedaluwarsa. Harga dan kelayakan promo dihitung ulang oleh backend. Promosi hanya digabung jika seluruh aturan yang terlibat secara eksplisit mengizinkannya; jika tidak, backend memilih kombinasi eligible dengan penghematan terbesar. Nilai tukar poin, belanja untuk memperoleh poin, dan ambang tier dapat diatur admin melalui `GET/PATCH /api/v1/pos/business-policy`; default awalnya Rp1 per poin, 1 poin per Rp10.000, dan ambang 1.000/5.000/20.000 poin. Pelanggan dapat melihat saldo, tier, dan hingga 100 transaksi ledger loyalty terbaru melalui `GET /api/v1/customers/me/loyalty`.

Toko online menggunakan `POST /api/v1/auth/register/customer` untuk membuat akun pelanggan dan profil loyalty yang tertaut. `GET /api/v1/products` dan detail produk dapat dibaca publik; harga pokok, barcode, stok aktual/minimum, dan referensi supplier tidak disertakan pada respons publik. Perubahan katalog tetap admin-only. Checkout online hanya dapat dibuat oleh role `customer`, tidak menerima `amountPaid`, dan mengikat customer/email dari profil akun, bukan dari ID profil yang dikirim browser. Pesanan menunggu pembayaran sampai gateway mengonfirmasi invoice. `GET /api/v1/sales/mine` menampilkan transaksi akun sendiri dan `GET /api/v1/customers/me` menampilkan profil serta poin loyalty; `GET /api/v1/sales/:id` tetap memeriksa kepemilikan.

Settlement CSV memakai header `reference,payment_method,amount` dan kolom `paid_at` opsional; metode yang diterima `cash`, `bank_transfer`, `card`, `qris`, dan `edc`. `reference` harus cocok dengan referensi pembayaran yang sudah tercatat; impor hanya menandai baris cocok, berbeda, duplikat, atau tidak ditemukan. Admin juga dapat menjalankan sinkronisasi Xendit selama maksimal 31 hari per permintaan. Pencocokan memakai `reference_id` sebagai ID sale dan `product_id` sebagai ID invoice, tanpa membandingkan channel Xendit dengan metode pembayaran lokal. Status `SETTLED` hanya menunjukkan settlement ke saldo Xendit, bukan payout ke rekening bank. Kedua proses rekonsiliasi hanya mencatat hasil dan tidak mengubah status pembayaran POS. Sinkronisasi memerlukan `XENDIT_SECRET_KEY`; rentang tanggal dan batas pagination menjaga ukuran permintaan.

Kasir dapat mengantrekan checkout di browser ketika offline. Sinkronisasi memakai idempotency key yang sama dengan checkout dan tetap menjalankan validasi stok serta alur pembayaran backend. Transaksi antrean tidak dianggap lunas; periksa status sinkronisasi/pembayaran dan selesaikan rekonsiliasi eksternal sesuai prosedur operasional. Metode POS `cash`, `qris`, dan `edc` dikonfirmasi manual oleh kasir; QRIS/EDC wajib tepat sebesar total dan tidak dapat diproses offline. Pembayaran online tetap memakai gateway serta callback settlement. Pemetaan akun QRIS/EDC dapat dipisahkan dari transfer bank/kartu pada pengaturan akuntansi.

| Method | Path | Akses | Deskripsi |
|---|---|---|---|
| POST | `/auth/login` | Publik, rate limited | Login email/password |
| POST | `/auth/register/customer` | Publik, rate limited | Buat akun pelanggan dan profil loyalty tertaut |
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
| POST | `/users/:id/reset-access` | Admin | Ganti password, cabut seluruh sesi, nonaktifkan MFA/recovery code, dan opsional aktifkan kembali akun; tercatat di audit log |
| DELETE | `/users/:id` | Admin | Nonaktifkan user |
| GET/POST/PATCH/DELETE | `/salesmen` | Admin | CRUD akun salesman; role ditetapkan sebagai salesman |
| GET | `/user-roles` | Admin | Daftar role user (termasuk role salesman/customer) |
| POST | `/user-roles` | Admin | Tambah role user |
| PATCH | `/user-roles/:id` | Admin | Aktifkan/nonaktifkan, ubah nama, atau atur izin tugas role |
| POST | `/notifications/devices` | Authenticated | Daftarkan token Firebase device (`token`, `platform`: `android`, `ios`, `web`) |
| DELETE | `/notifications/devices` | Authenticated | Hapus token Firebase milik user (`token`) |
| GET | `/notification-center?page=1&limit=20` | Authenticated | Inbox notifikasi milik user; mengembalikan unread count dan paginasi |
| POST | `/notification-center/:id/read`, `/notification-center/read-all` | Authenticated | Tandai notifikasi milik user sendiri sebagai dibaca |
| GET | `/products?page=1&limit=20&search=...` | Publik | Cari dan paginasi produk aktif; admin juga dapat melihat nonaktif |
| GET | `/products/:id` | Publik | Detail produk tanpa harga pokok |
| POST | `/products` | Admin | Buat produk |
| PATCH | `/products/:id` | Admin | Ubah field produk |
| POST | `/products/:id/image` | Admin | Upload satu gambar JPEG/PNG/WebP (field multipart `image`, maksimal 5 MB) |
| PATCH | `/products/:id/stock` | Admin | Tambah/kurangi stok dengan adjustment integer |
| DELETE | `/products/:id` | Admin | Nonaktifkan produk tanpa menghapus riwayat transaksi |
| GET/POST/PATCH/DELETE | `/customers` | Admin (GET juga salesman) | CRUD pelanggan; salesman hanya melihat pelanggan yang ditugaskan kepadanya |
| GET | `/customers/me` | Customer | Profil akun sendiri dan saldo poin loyalty |
| GET | `/customers/me/loyalty` | Customer | Saldo, tier, dan hingga 100 transaksi loyalty terbaru |
| GET | `/sales-returns/mine` | Customer | Riwayat retur yang hanya terkait dengan transaksi akun tersebut |
| POST/DELETE | `/customers/:id/image` | Admin | Upload/hapus gambar pelanggan (`image`, JPEG/PNG/WebP, maks. 5 MB) |
| GET/POST/PATCH/DELETE | `/product-categories` | Admin | CRUD kategori produk, termasuk query paginasi frontend |
| POST/DELETE | `/salesmen/:id/image` | Admin | Upload/hapus gambar salesman (`image`, JPEG/PNG/WebP, maks. 5 MB) |
| GET/POST/PATCH/DELETE | `/vendors`, `/raw-materials`, `/equipment` | Admin | Kelola vendor, persediaan bahan baku, dan peralatan |
| GET/POST | `/purchases` | Admin | Daftar berpaginasi melalui `POST /purchases/q`; catat pembelian bahan baku dan tambah stok secara atomik |
| GET/POST | `/inventory-losses` | Admin | Daftar write-off berpaginasi melalui `POST /inventory-losses/q`; POST membuat permintaan approval sebelum stok dikurangi |
| GET/POST | `/inventory/warehouses`, `/inventory/warehouses/:id/locations` | Admin | Kelola gudang dan lokasi stok; `PUT /inventory/warehouses/:id/default` menentukan gudang POS |
| GET | `/inventory/pos/warehouses` | Authenticated | Gudang aktif pada cabang yang ditugaskan, termasuk akun pelanggan |
| GET | `/inventory/pos/scan/lookup?code=...&warehouseId=...` | Authenticated | Lookup barcode/SKU produk atau bahan baku beserta ketersediaan per gudang |
| GET/POST | `/inventory/pos/reservations` | Authenticated | Lihat reservasi POS milik kasir dan reservasi stok produk untuk checkout; checkout harus memakai ID, gudang, produk, dan kuantitas yang sama |
| GET | `/inventory/balances`, `/inventory/reorder-alerts`, `/inventory/movements`, `/inventory/expiring-lots` | Admin | Saldo per lokasi (paginasi dan pencarian SKU/nama), rekomendasi restock berdasar minimum stok, histori ledger, dan batch yang mendekati/kedaluwarsa |
| GET/PUT | `/inventory/reorder-settings` | Admin | Lihat atau simpan ambang minimum dan target restock per gudang/barang; alert per gudang mengutamakan pengaturan ini |
| POST | `/inventory/receipts`, `/inventory/adjustments`, `/inventory/transfers` | Admin | Penerimaan multi-baris dengan biaya rata-rata tertimbang, penyesuaian, serta transfer multi-barang antar lokasi secara atomik |
| PATCH/GET | `/inventory/items/:itemType/:id/tracking`, `/inventory/items/:itemType/:id/serials` | Admin | Atur mode `none`, `batch_expiry`, atau `serial_number`; serial hanya dapat dijual/ditransfer jika tersedia di lokasi |
| GET/POST | `/inventory/stocktakes`, `/inventory/stocktakes/:id/post` | Admin | Buat draft opname multi-barang; posting membuat permintaan approval, lalu admin lain dapat memposting selisih ke ledger |
| GET | `/inventory/approvals` | Admin atau role dengan `inventory.approvals.view`/`inventory.approvals.decide` | Antrian approval penyesuaian, write-off, dan stock opname; user non-admin hanya melihat cabang penugasannya |
| POST | `/inventory/approvals/:id/approve`, `/inventory/approvals/:id/reject` | Admin atau role dengan `inventory.approvals.decide` | Putuskan approval di cabang penugasan; pemohon tidak bisa memutuskan permintaannya sendiri |
| GET | `/inventory/reports/history?from=YYYY-MM-DD&to=YYYY-MM-DD&page=1&limit=20` | Admin | Valuasi ledger historis, HPP/perputaran, umur lot, dan dead stock; filter gudang, pencarian, serta ambang dead-stock dapat digunakan |
| GET | `/monitoring/errors`, `/monitoring/backups` | Admin | Ringkasan error API tanpa stack trace dan daftar backup database lokal |
| POST | `/monitoring/backups` | Admin | Jalankan backup PostgreSQL sekarang; jadwal otomatis tetap aktif |
| POST | `/monitoring/backups/restore-test` | Admin | Pulihkan backup terbaru ke database sementara terisolasi, verifikasi tabel, lalu hapus database uji |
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
| POST | `/sales` | Admin/kasir/salesman; customer untuk channel online | Buat transaksi dengan `Idempotency-Key`; checkout online mengikat profil pelanggan dari akun dan tidak menerima pembayaran yang belum dikonfirmasi |
| GET | `/sales/mine` | Customer | Daftar transaksi milik akun sendiri untuk portal pelanggan |
| GET | `/sales/:id` | Admin atau pembuat transaksi | Periksa status transaksi |
| POST | `/sales/:id/void-requests` | Admin/kasir/salesman | Ajukan void transaksi selesai milik sendiri dengan alasan (minimal 3 karakter); transaksi yang sudah diretur, tempo, atau fulfillment-nya dimulai ditolak |
| GET/PATCH | `/sales/void-requests`, `/sales/void-requests/:id/decision` | Admin | Tinjau permintaan; admin selain pemohon dapat menyetujui/menolak dengan catatan. Persetujuan membuat retur penuh, mengembalikan stok dan menandai transaksi `voided` secara atomik |
| GET/PATCH | `/sales/anomaly-review` | Admin | Tinjau penjelasan refund, pengajuan void, dan diskon minimal 10% subtotal; status review dan catatannya tersimpan dengan riwayat perubahan |
| GET/POST | `/pos/shifts`, `/pos/shifts/current`, `/pos/shifts/:id/close` | Admin/kasir/salesman | Buka/tutup shift kasir dengan saldo awal, uang tunai terhitung, ekspektasi kas, dan selisih; kasir hanya dapat menutup shift sendiri |
| GET/POST | `/pos/promotions`, `/pos/promotions/active` | Admin; active juga authenticated kasir | Kelola promosi, kupon, harga produk, dan komposisi bundle; checkout memvalidasi aturan di server |
| GET/POST | `/pos/gift-cards`, `/pos/gift-cards/lookup`, `/pos/gift-cards/:id` | Admin; lookup juga kasir | Terbitkan gift card dengan jurnal liabilitas, periksa saldo, dan lihat riwayat; kode penuh hanya dikembalikan saat diterbitkan |
| GET | `/customers/me/store-credit` | Pelanggan | Lihat saldo store credit akun dan hingga 100 transaksi terbaru |
| GET/PATCH | `/pos/business-policy` | Admin | Atur nilai penukaran poin, syarat poin yang diperoleh, dan ambang tier loyalty; perubahan berlaku pada transaksi baru |
| GET/POST | `/pos/offline-queue`, `/pos/offline-queue/:id/sync` | Kasir; admin dapat melihat antrean semua kasir | Simpan transaksi offline dengan idempotency key dan sinkronkan melalui checkout normal; status pending/gagal tetap terlihat dan tidak dianggap pembayaran berhasil |
| GET/POST | `/pos/settlements/imports` | Admin | Impor CSV rekonsiliasi settlement manual serta tinjau hasil pencocokan; tidak mengubah status pembayaran dan bukan integrasi provider |
| POST | `/pos/settlements/xendit-sync` | Admin | Ambil transaksi sukses Xendit untuk rentang maks. 31 hari dan cocokkan secara idempoten dengan ID sale atau invoice; tidak mengubah status pembayaran atau memverifikasi payout bank |
| GET | `/pos/analytics` | Admin | Ringkasan operasional POS dengan filter rentang tanggal |
| GET | `/pos/analytics/profitability` | Admin | Margin kotor per produk/kategori/cabang, performa promosi, retur dan penukaran per kategori, serta rekonsiliasi jurnal per shift; rentang tanggal wajib dan gudang opsional |
| GET/POST/PATCH | `/pos/service-orders/tickets`, `/pos/service-orders/tickets/report`, `/pos/service-orders/rentals`, `/pos/service-orders/layaways`, `/pos/service-orders/special-orders` | Admin/kasir/salesman | Kelola tiket servis dengan estimasi/biaya aktual, template instruksi berulang, laporan tiket terbuka/terlambat per kategori, rental dengan deposit/kondisi barang, layaway dengan jadwal pembayaran, serta antrean pesanan khusus internal |
| GET/POST/PATCH | `/pos-productivity/*` | Pengguna POS sesuai izin | Target cabang per jam, komisi berbagi kredit staf, logbook, tugas supervisor, coaching privat, template prosedur, audit checkout, jadwal review, dan gate pelatihan |
| GET/POST/PATCH | `/pos-merchandising/*` | Admin; beberapa lookup tersedia untuk staf POS | Atur kelayakan jual per cabang, quality hold, stok display, markdown, produk pengganti, penataan rak, kesiapan produk, dan pratinjau katalog kasir |
| GET | `/sales-returns/sales/:saleId` | Admin; Customer hanya transaksi miliknya | Lihat kuantitas retur yang tersisa dan serial yang tersedia |
| GET/POST | `/sales-returns` dan `/sales-returns/sales/:saleId` | Admin | Riwayat dan retur parsial penjualan; POST wajib mengirim `Idempotency-Key`, alasan, jumlah item, pilihan restock, serta serial untuk item serial |
| GET/POST | `/sales-returns/requests/mine`, `/sales-returns/requests/sales/:saleId` | Customer | Ajukan retur untuk transaksi milik sendiri dan lacak statusnya; pengajuan memakai `Idempotency-Key` |
| GET/PATCH | `/sales-returns/requests` | Admin | Tinjau pengajuan; persetujuan memproses retur dan jurnal dalam transaksi yang sama |
| GET | `/reports/daily?date=YYYY-MM-DD` | Admin | Omzet, jumlah transaksi, produk terlaris (hanya transaksi `done`) |
| GET | `/reports/monthly?month=YYYY-MM` | Admin | Laporan bulanan |
| GET | `/reports/sales?from=YYYY-MM-DD&to=YYYY-MM-DD` | Admin | Transaksi selesai, omzet, dan jumlah transaksi |
| GET | `/reports/purchases?from=YYYY-MM-DD&to=YYYY-MM-DD` | Admin | Pembelian dan total pembelian |
| GET | `/reports/raw-materials`, `/reports/equipment` | Admin | Inventaris beserta total valuasi |
| GET | `/reports/profit-loss?from=YYYY-MM-DD&to=YYYY-MM-DD` | Admin | Pendapatan, HPP, write-off, laba kotor dan bersih |
| GET/POST | `/reports/schedules?page=1&limit=20` | Admin | Daftar dan buat jadwal laporan email; POST membutuhkan SMTP aktif |
| DELETE | `/reports/schedules/:id` | Admin | Nonaktifkan jadwal laporan tanpa menghapus riwayatnya |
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
| GET/POST | `/chat/tickets` | Authenticated | Daftar tiket milik user (admin melihat semua) dan membuat tiket dukungan |
| GET/POST | `/chat/tickets/:id/messages` | Pemilik tiket/admin | Riwayat percakapan dan balasan tiket |
| PATCH | `/chat/tickets/:id/status` | Admin | Mengubah status tiket (`open`, `in_progress`, `resolved`, `closed`) |
| GET/POST | `/store-operations/expenses` | Admin | Daftar dan catat biaya operasional per cabang |
| GET | `/store-operations/expenses/trends` | Admin | Ringkasan bulanan biaya per cabang dan kategori |
| GET | `/inventory/planning/capacity`, `/inventory/planning/replenishment` | Admin | Utilisasi bin/gudang dan saran pengisian stok antar-cabang |
| POST/PATCH | `/sales/:id/void-requests`, `/sales/void-requests/:id/decision` | Pengguna/approver | Pengajuan void beralasan dan approval oleh pengguna lain |
| GET/PATCH | `/sales/anomaly-review` | Admin | Review explainable untuk refund, void, atau diskon tinggi |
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

POS menyediakan shift kasir dan rekonsiliasi kas, promosi/kupon (termasuk diskon per set bundle), gift card dengan saldo dan ledger penggunaan, konfigurasi loyalty, channel dan fulfillment, antrean offline ber-idempotency, impor settlement CSV manual, sinkronisasi transaksi Xendit, analytics operasional, serta pencatatan sengketa pembayaran/chargeback dengan tenggat respons, ringkasan bukti, transisi hasil, dan riwayat audit. Pengajuan void mewajibkan alasan; persetujuan admin yang berbeda mencatat retur/refund penuh melalui alur retur/jurnal yang sama dan mengembalikan stok, sementara transaksi tempo, transaksi yang sudah diretur, atau fulfillment yang sudah dimulai memerlukan proses khusus dan tidak dapat di-void. Proses ini mencatat kewajiban refund dan jurnal tetapi tidak mengirim pembayaran eksternal; operator tetap menyelesaikan tender refund sesuai prosedur provider/kas. Menu admin POS `Void & Anomali` menampilkan semua refund dan void serta diskon >=10% subtotal; tiap sinyal memuat nilai, alasan/sumber dan perhitungan pemicu, bukan skor model yang tidak dapat dijelaskan. Status review beserta catatan perubahan disimpan untuk audit. Sengketa pembayaran dicatat melalui `POST /api/v1/pos/payment-disputes`, ditinjau melalui `GET /api/v1/pos/payment-disputes`, dan diperbarui melalui `PATCH /api/v1/pos/payment-disputes/:id/status`; status hasil akhir memerlukan catatan dan tidak dapat diubah kembali. Bukti sengketa disimpan sebagai ringkasan/referensi dokumen; unggahan file bukti perlu dihubungkan ke object storage privat. Mode offline hanya menerima tunai; gift card dan metode lain memerlukan koneksi. Antrean harus disinkronkan ketika koneksi pulih; stok, harga, pajak, dan status pembayaran tetap divalidasi server sehingga mode ini tidak menjamin stok tersedia atau pembayaran tervalidasi saat offline. Rekonsiliasi settlement mencocokkan referensi dan nominal; Xendit `SETTLED` merujuk saldo Xendit, bukan payout bank, dan tidak mengubah status pembayaran POS. Tinjau kebijakan loyalty sebelum produksi.

POS mendukung register fisik per cabang melalui `/api/v1/pos/registers`; admin dapat membuat, memperbarui, dan menonaktifkan register. Preferensi checkout dan favorit produk/kategori tersimpan per register dan per pengguna. Migrasi `092-pos-physical-registers` harus diterapkan sebelum memakai pengelolaan register. UI kasir menyediakan pemindaian SKU/barcode, peringatan kategori dan pemindaian ganda, riwayat koreksi keranjang selama sesi, pratinjau total, konfirmasi checkout/pengosongan/tutup shift, serta pengaturan aksesibilitas lokal per pengguna. Riwayat scan saat ini bersifat sesi browser; untuk audit lintas perangkat diperlukan penyimpanan event server-side.

Ekspor aktivitas audit tersedia untuk admin melalui `GET /api/v1/audit-logs/export.csv` dengan `from` dan `to` format `YYYY-MM-DD` (inklusif, maksimal 366 hari). Ekspor di-cap pada 10.000 baris; rentang yang lebih besar harus dipersempit. Preview impor katalog mengecek SKU berulang pada berkas dan SKU yang sudah tersimpan melalui `POST /api/v1/products/import-preview`; konflik membatalkan batch sebelum pembuatan produk dimulai.

Menu POS admin `Kesiapan Layanan` menampilkan hasil readiness database, Redis, dan Kafka dari `/health/ready`; ini bukan pengganti metrics, alerting, atau monitoring riwayat. Sambungkan ke sistem observability eksternal untuk alert backlog outbox/Kafka, kegagalan backup, kapasitas, serta error pembayaran.

HRIS menghitung perkiraan potongan PPh 21 menggunakan annualisasi tarif progresif, PTKP, dan rekonsiliasi Desember; BPJS memakai rate/plafon yang dapat dikonfigurasi dengan tanggal efektif. Nilai awal wajib diverifikasi dan disesuaikan oleh petugas payroll terhadap ketentuan serta kelas risiko perusahaan sebelum pembayaran. Modul ini tidak menggantikan e-Bupot/e-Filing dan tidak mengirim transfer bank. Payroll hanya dapat dibuat setelah bulan kerja berakhir; draft harus disetujui admin berbeda sebelum slip gaji terlihat karyawan. Absensi mandiri tidak mengambil data lokasi.

Migrasi `025-hris-extended` menambahkan rekrutmen, checklist onboarding/offboarding, metadata dokumen, pelatihan, laporan, antrean persetujuan, dan audit HR. Migrasi `026-pos-extended` menambahkan operasi POS dan fulfillment; `027-hris-people-compensation` menambahkan organisasi, reimbursement, saldo cuti, pengembangan, komponen payroll, dan rekening payout terenkripsi; `028-pos-business-policies` menambahkan kebijakan loyalty yang dapat diatur; `057-payment-disputes` menambahkan kasus sengketa pembayaran dan log transisi status; `059-pos-risk-controls` menambahkan pengajuan void, review transaksi, serta status sale `voided`. Dokumen HR masih metadata/storage key; unggah/unduh file harus dihubungkan ke object storage privat sebelum menyimpan berkas asli. Migrasi berjalan berurutan melalui `npm run db:migrate`; pastikan target `DATABASE_URL` dan backup sebelum menjalankannya. Migrasi `064` memerlukan penerapan skema sebelum fitur kedaluwarsa poin digunakan.

### Operasional toko

Migration `035-store-operations` menambahkan checklist tutup hari/bulan, tugas cabang,
insiden toko, riwayat pemeliharaan aset, dan log limbah/kemasan. Endpoint admin berada di
`/api/v1/store-operations`: `GET /warehouses`, `GET/POST /checklists`, `POST
/checklists/:id/complete`, `GET/POST/PATCH /tasks`, `GET/POST /incidents`,
`POST /incidents/:id/resolve`, `GET/POST /maintenance`, dan `GET/POST /waste`.
Checklist meminta tinjauan manual kas, persediaan, pembelian, dan jurnal serta memeriksa shift
yang masih terbuka, selisih kas, persetujuan stok yang tertunda, PO belum selesai, dan jurnal
tidak seimbang. Tutup buku akuntansi untuk satu bulan penuh ditolak sampai semua cabang aktif
menyelesaikan checklist bulan yang sama; kontrol otomatis juga diperiksa ulang saat periode
dikunci. Selisih kas dan PO terbuka harus ditinjau serta dijelaskan dalam catatan checklist;
shift yang masih terbuka, persetujuan stok tertunda, atau jurnal tidak seimbang tetap memblokir
penutupan. Log limbah hanya untuk analisis operasional dan tidak mengubah stok; gunakan endpoint
inventory loss untuk write-off barang rusak/kedaluwarsa.

Jalankan `npm run db:migrate` setelah memastikan target database dan backup tersedia. Akses
endpoint operasional saat ini dibatasi untuk admin karena akun belum memiliki relasi hak akses
ke cabang; jangan mengekspos endpoint ini ke staf cabang sebelum pembatasan cabang dimodelkan.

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

`POST /sales` menghitung harga dari data produk server, mereservasi stok dari gudang POS aktif yang dipilih (atau gudang POS default jika `warehouseId` tidak dikirim untuk admin global/pelanggan) dengan transaksi PostgreSQL, membuat snapshot item dan outbox secara atomik, lalu mengembalikan status `waiting` (HTTP 202). Staf serta admin dengan penugasan cabang wajib mengirim `warehouseId` dari cabang yang ditugaskan. Dengan `PAYMENT_PROVIDER=xendit`, worker membuat Invoice IDR dengan `external_id` sama dengan UUID sale; `paymentUrl` muncul pada `GET /api/v1/sales/:id` setelah invoice dibuat. Nilai total harus berupa rupiah bulat. Atur callback URL Xendit ke `https://<domain>/webhooks/xendit/invoice` dan samakan callback verification token dengan secret `XENDIT_CALLBACK_TOKEN`. Callback memvalidasi token, sale ID, currency IDR, dan paid amount sebelum mengubah status. Callback berulang aman: status terminal hanya diterapkan sekali. Endpoint membalas HTTP 200 sesudah status/outbox tersimpan; kasus salah token, sale tak dikenal, atau mismatch tidak dianggap berhasil. Gunakan HTTPS dan jangan expose database, Redis, Kafka atau Kubernetes API.

Migrasi `014-accounting-ledger` membuat bagan akun dan pemetaan default; `015-accounting-operations` membuat sub-ledger piutang/utang dan jadwal aset. Saat pembayaran POS berhasil, jurnal kas/bank, pendapatan, pajak, HPP, dan persediaan diposting atomik bersama perubahan status pembayaran. Tarif pajak checkout hanya berasal dari `taxRate` di pengaturan akuntansi; tarif yang dikirim client tidak menjadi sumber perhitungan. Pembelian bahan baku dan penerimaan PO diposting sebagai persediaan dan utang usaha serta membuat tagihan supplier dalam transaksi yang sama. Jatuh tempo tagihan penerimaan PO dapat ditentukan pada saat menerima; nilai kosong berarti jatuh tempo pada tanggal penerimaan. Write-off stok juga mengurangi persediaan dan membukukan bebannya secara atomik.

Penyusutan bulanan dapat dijalankan otomatis dengan mengaktifkan `ACCOUNTING_DEPRECIATION_ENABLED=true`; jadwal bawaan memproses tanggal 1 pukul 05.00 zona `Asia/Jakarta`. Job memproses periode tertinggal secara berurutan, tidak memposting aset nonaktif/dilepas, dan mencatat kegagalan per aset ke log. Verifikasi pemetaan akun, jadwal aset, penutupan periode, dan backup sebelum mengaktifkannya. Opsi ini mati secara default agar jurnal tidak dibuat tanpa persetujuan operasional.

Migrasi `088-accounting-multicurrency.sql` menambahkan mata uang fungsional, kurs historis yang dicatat manual, jurnal berdenominasi mata uang asing, dan revaluasi saldo pada tanggal tertentu. Admin mengatur mata uang fungsional dan kurs di `/admin/accounting/settings`; kurs jurnal dapat diambil dari kurs tersimpan atau diisi manual. Revaluasi memakai akun laba/rugi selisih kurs dan hanya dapat diposting satu kali per tanggal. Tidak ada feed kurs pihak ketiga. Terapkan migrasi setelah memeriksa target database dan backup; migrasi belum dijalankan.

Template jurnal bulanan dapat dikelola administrator melalui `/api/v1/accounting/recurring-journals`. Setiap template memerlukan baris debit/kredit seimbang dan tanggal posting 1–28. Pemroses mengejar periode jatuh tempo, menyimpan status setiap periode, dan memakai referensi unik agar retry tidak menggandakan jurnal. Scheduler mati secara default; aktifkan `ACCOUNTING_RECURRING_JOURNALS_ENABLED=true` setelah migrasi `082-accounting-recurring-journals` diterapkan. Atur `ACCOUNTING_RECURRING_JOURNALS_CRON` dan `ACCOUNTING_RECURRING_JOURNALS_TIMEZONE` sesuai jadwal operasional.

Migrasi `016-inventory-ledger` membuat gudang/lokasi utama, saldo opening dari stok lama, ledger mutasi, lot, serial, dan stock opname. POS mengurangi stok dari gudang POS default (dapat diubah oleh admin); biaya HPP menggunakan biaya rata-rata tertimbang per lokasi, sedangkan item batch dipilih FEFO. Penerimaan pembelian, POS, write-off, transfer, penyesuaian dan stock opname memperbarui ledger serta cache stok produk/bahan baku dalam transaksi. Atur mode batch atau serial saat saldo barang sudah nol; stok legacy tetap `none` setelah migrasi. Jalankan `npm run db:migrate` setelah mem-backup dan mengonfirmasi target database; migrasi belum otomatis dijalankan oleh perubahan kode.

Migrasi `017-sales-returns` menambahkan pencatatan retur POS. Retur mengunci transaksi asal, membatasi kuantitas terhadap penjualan dan retur sebelumnya, mengembalikan serial/lot ke lokasi penjualan hanya jika restock dipilih, serta membuat jurnal refund dan pembalikan HPP dalam transaksi yang sama. Admin membuka `/admin/sales-returns` dan mencari berdasarkan ID transaksi pada struk. Jalankan `npm run db:migrate` untuk menerapkan migrasi ini; jangan jalankan ke database produksi tanpa memastikan target dan backup.

Migrasi `044-customer-return-requests` menambahkan pengajuan retur pelanggan. Satu transaksi hanya dapat memiliki satu pengajuan yang menunggu; hanya pemilik profil pelanggan yang dapat mengajukan, dan admin dapat menyetujui atau menolak. Persetujuan membuat retur aktual beserta perubahan stok dan jurnal secara atomik. Terapkan migrasi setelah memastikan target database dan backup; migrasi belum dijalankan.

Migrasi `018-warehouse-reorder-settings` menambahkan konfigurasi minimum dan target restock per gudang. Tanpa konfigurasi khusus, ambang alert tetap mengikuti minimum stok global produk/bahan baku yang sudah ada.

Migrasi `019-inventory-approvals` menambahkan kontrol dua pihak untuk penyesuaian stok, write-off, dan posting stock opname. Permintaan yang menunggu tidak mengubah saldo; hanya admin lain yang dapat menyetujui dan melakukan posting secara atomik. Migrasi `020-inventory-expiry-index` menambahkan indeks untuk metrik lot kedaluwarsa. Terapkan migrasi menggunakan `npm run db:migrate` setelah memastikan `DATABASE_URL` menunjuk database yang benar dan backup tersedia.

Migrasi `021-inventory-operations` menambahkan purchase order/receipt, klaim retur supplier, jadwal dan tugas cycle count, hold/audit recall lot-serial, serta fulfillment. Penerimaan PO membukukan persediaan dan utang supplier secara atomik serta membuat tagihan per penerimaan; jatuh tempo dapat diisi saat penerimaan, dan jika dikosongkan jatuh tempo mengikuti tanggal diterima. Pembayaran sebagian/pelunasan dicatat melalui `/accounting/open-items/:id/payments`. Retur supplier masih berupa pencatatan klaim/status dan belum mengurangi stok atau membukukan settlement. Penjualan POS sudah mengurangi stok saat checkout, sehingga fulfillment tidak mengurangi stok lagi. Pengiriman memakai kurir/resi manual tanpa API eksternal. Hold recall mencegah stok terkait dipilih POS maupun transfer. Tugas cycle count harus dimulai sebelum dibuatkan stock opname; task selesai hanya setelah approval stock opname diposting. Terapkan migrasi dengan `npm run db:migrate` setelah memastikan target database dan backup; migrasi belum dijalankan oleh perubahan kode.

`channelAdapterService` menyediakan konektor resmi marketplace dan kontrak adapter khusus untuk marketplace/kurir lain. Konektor marketplace mendukung otorisasi toko dan operasi yang tercantum pada [panduan konfigurasi marketplace](./docs/marketplace-setup.md); operasi fulfillment order tertentu tetap memerlukan implementasi transisi khusus provider. Integrasi dinonaktifkan secara default dan butuh aplikasi serta persetujuan akses API dari provider. Jangan menyimpan kredensial di repository.

Migrasi `022-inventory-planning` menambahkan tipe lokasi/bin, reservasi dan backorder, serta tugas putaway. Migrasi `040-reservation-expiry` menambahkan masa berlaku reservasi (default 24 jam) dan status expired. Job berjalan setiap 15 menit secara default, melepas stok dan nomor seri reservasi yang kedaluwarsa, lalu mengalokasikan backorder yang masih aktif secara FIFO ketika saldo tersedia cukup. Ubah `INVENTORY_RESERVATION_TTL_HOURS` atau jadwal/timezone melalui konfigurasi; `INVENTORY_RESERVATION_MAINTENANCE_ENABLED=false` menonaktifkan job. Reservasi belum terhubung otomatis ke checkout POS atau penjualan. Forecast adalah rekomendasi sederhana dari rata-rata penjualan selesai, bukan model statistik; halaman forecast dapat membuat draft PO berdasarkan item terpilih dan supplier yang dipilih, tetapi draft tidak dikirim atau disetujui secara otomatis. Scorecard supplier dihitung dari PO/penerimaan/retur yang tercatat dalam aplikasi; audit melaporkan mutasi inventory yang tersimpan di ledger. Sebelum migrasi, pastikan `DATABASE_URL` menunjuk database yang benar dan backup tersedia; jangan anggap skema siap sampai `npm run db:migrate` berhasil.

Migrasi `058-inventory-capacity-mobile-cycle.sql` menambahkan kapasitas gudang/bin, faktor risiko cycle count, dan tabel idempotensi untuk stocktake serta penerimaan PO. Antrean mobile menyimpan payload di IndexedDB per akun, mengirim ulang dengan UUID idempotency key, dan mempertahankan data lokal jika server menolak atau belum dapat dijangkau. Lookup barcode yang dipakai offline hanya cache; saldo dan kelayakan penerimaan tetap diperiksa server saat sinkronisasi. Jangan jalankan migrasi sebelum memastikan target `DATABASE_URL` dan backup tersedia.

Laporan inventory historis menghitung kuantitas/nilai saldo dari ledger hingga tanggal akhir yang dipilih, HPP dari mutasi penjualan/retur, umur berdasarkan sisa mutasi per lot, dan dead stock berdasarkan hari sejak mutasi terakhir. Nilai umur yang tidak terhubung ke lot ditampilkan terpisah. Snapshot `/inventory/operations-metrics` adalah metrik operasional untuk monitoring, bukan pengganti alerting/observability produksi.

Skrip uji beban pembacaan inventory dibatasi ke `localhost`, maksimal 500 request, dan concurrency maksimal 10. Jalankan hanya pada backend lokal:

```powershell
$env:LOAD_TEST_TOKEN = "<local-admin-access-token>"
$env:LOAD_TEST_REQUESTS = "50"
$env:LOAD_TEST_CONCURRENCY = "5"
npm run inventory:load-test
```

Skrip hanya memanggil endpoint metrik baca dan menolak host selain localhost; jangan gunakan konfigurasi ini untuk menguji production.

Tagihan pelanggan dan pelunasan piutang/utang membuat jurnal pada transaksi yang sama dengan pembaruan sub-ledger. Transaksi kas/bank, beban operasional, dan saldo awal juga divalidasi serta diposting sebagai jurnal seimbang. Saldo awal menggunakan satu jurnal per tanggal; selisihnya diposting ke akun laba ditahan. Aset peralatan harus dikapitalisasi secara eksplisit dengan memilih akun pembayaran, baru kemudian jadwal garis lurus dapat dibuat. Penyusutan diposting per bulan secara berurutan; periode yang sudah pernah diposting atau tertutup ditolak. Metode pembayaran (`cash`, `bank_transfer`, `card`, `qris`, `edc`) dapat dipetakan ke akun aset. Penutupan periode bersifat permanen melalui API aplikasi.

Field opsional `customerEmail` meminta notifikasi email; sukses berisi struk, sedangkan kegagalan berisi status dan alasan. `customerPhone` menggunakan format E.164 (`+628...`) dan `whatsappOptIn: true` adalah persetujuan eksplisit untuk notifikasi WhatsApp. Jika opt-in aktif, nomor wajib tersedia dan konfigurasi WhatsApp harus aktif. Email/WhatsApp hanya untuk customer; push FCM dikirim ke user kasir/admin pembuat transaksi yang perangkatnya terdaftar. Web menerima status transaksi real-time melalui Socket.IO `sale:status`. Semua outbox status notifikasi dibuat dalam transaksi yang sama dengan perubahan status pembayaran; worker retry menggunakan backoff. Pengiriman bersifat at-least-once sehingga crash setelah provider menerima pesan dapat menyebabkan duplikasi. Kegagalan pembayaran mengembalikan stok dan notifikasi diberi status gagal. Status juga tersedia lewat `GET /sales/:id`. Endpoint laporan API memakai UTC; email ringkasan harian menggunakan zona waktu yang dikonfigurasi.

Laporan profit/loss menghitung pendapatan transaksi `done` dikurangi HPP snapshot dan write-off; pembelian bahan baku menambah persediaan, bukan beban langsung. Net profit tidak memasukkan beban operasional lain. Data penjualan sebelum migrasi HPP menggunakan harga pokok produk yang tersedia saat migrasi untuk mengisi snapshot historis.

Cron laporan harian berjalan di proses API setiap hari pukul 21.00 waktu Asia/Jakarta (dapat diubah melalui `DAILY_REPORT_CRON` dan `DAILY_REPORT_TIMEZONE`). Email merangkum transaksi `done` pada tanggal kalender tersebut beserta produk terlaris. Scheduler harian memerlukan SMTP dan `DAILY_REPORT_RECIPIENT`; tabel `daily_report_runs` menghindari pengiriman ganda untuk tanggal yang sama.

Jadwal laporan kustom dapat dibuat di `/admin/reports/scheduled` atau melalui API di atas. Jadwal mendukung laporan penjualan, pembelian, laba rugi, bahan baku, dan peralatan; frekuensi harian/mingguan/bulanan; serta email CSV pada zona waktu yang dipilih UI (Asia/Jakarta). Hasil berisi ringkasan dan baris data JSON dalam kolom CSV. SMTP harus dikonfigurasi untuk membuat jadwal; migrasi `045-scheduled-custom-reports.sql` harus diterapkan sebelum endpoint/UI digunakan. Scheduler berjalan per menit di proses API dan menangani kegagalan kirim dengan membuka kembali periode untuk percobaan ulang. Pada deployment multi-replika, gunakan worker scheduler tunggal untuk menghindari kemungkinan pengiriman ganda.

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

Mobile/web client harus meminta izin notifikasi sesuai platform, memperoleh token melalui Firebase Client SDK, mengirimnya ke `POST /api/v1/notifications/devices`, dan menghapusnya saat sign-out/opt-out. Web client juga perlu Firebase Messaging service worker dan konfigurasi Firebase public web app; kredensial service account hanya untuk backend dan tidak boleh dikirim ke client. Siapkan template WhatsApp transactional yang disetujui Meta sebelum mencoba pengiriman. Migration `041-user-notifications` menambahkan inbox in-app milik user; notifikasi mencakup pesanan pelanggan, pembayaran, keputusan approval inventory, dan produk yang baru melintasi batas minimum stok untuk pengguna cabang terkait serta admin.

Socket.IO menerima JWT access token di `handshake.auth.accessToken`. Client harus meminta room `store` dengan `chat:join` sebelum menerima chat; `chat:send` memvalidasi pesan, membatasi rate per user, dan menyimpan pesan sebelum broadcast. Room `user:<id>` untuk status transaksi hanya diikuti socket user tersebut; admin mendapat notifikasi admin.

Tiket dukungan tersimpan terpisah dari chat store publik. Pemilik hanya dapat membaca tiketnya sendiri, admin dapat meninjau seluruh tiket, pesan dibatasi hingga 2.000 karakter, dan tiket tertutup tidak menerima balasan. Terapkan migrasi `062-customer-support-tickets` sebelum menggunakan endpoint tiket.

Biaya operasional cabang dicatat menurut kategori dan tanggal, lalu diringkas per bulan, cabang, dan kategori. Operasional alert dinonaktifkan secara default; atur `OPERATIONS_ALERT_PROVIDER=webhook` beserta URL webhook, atau `email` beserta tujuan dan SMTP. Nilai URL/tujuan boleh kosong selama provider `disabled`; percobaan uji kirim yang belum dikonfigurasi menghasilkan error eksplisit. Restore drill membuat database sementara yang terisolasi, memverifikasi restore backup, dan menghapus hanya database sementara tersebut.

Migrasi baru `057`–`059` dan `061`–`062` didaftarkan pada runner migrasi. `060` tidak diperlukan untuk perubahan skema. Pastikan backup dan target `DATABASE_URL` benar sebelum menjalankan `npm run db:migrate`; migrasi tidak dijalankan otomatis oleh perubahan kode ini.

Migrasi `066-price-margin-policy.sql` menambahkan ambang peringatan margin minimum. Admin dapat menyimulasikan harga terhadap biaya produk saat menjadwalkan aturan harga; simulasi hanya menghitung margin kotor dan tidak menyimpan atau memblokir perubahan. Nilai ambang `0%` menonaktifkan peringatan. Pastikan target database dan backup sebelum menjalankan migrasi.

Migrasi `067-loyalty-reward-catalog.sql` menambahkan katalog reward dengan kuota dan masa berlaku, serta penukaran poin yang idempotent dan diproses dalam transaksi. Penukaran mengurangi poin/kuota atomik; admin menandai pemenuhan reward. Pastikan seluruh migrasi diterapkan sebelum fitur digunakan.

Migrasi `068-recurring-order-drafts.sql` menyimpan draft pesanan saat jadwal berulang jatuh tempo. Pelanggan meninjau draft dan melanjutkan checkout sendiri; tidak ada pembayaran otomatis atau reservasi stok. Jadwal dan draft hanya dapat dibaca/diubah oleh pemilik profil pelanggan.

Migrasi `069-sale-exchanges.sql` mencatat pertukaran POS yang mengembalikan barang lama dan membuat transaksi replacement dalam satu transaksi database. Admin memprosesnya dari `/admin/sales-returns` atau `POST /api/v1/sales-returns/sales/:saleId/exchanges`. Nilai retur masuk ke store credit pelanggan; replacement memakai kredit hingga sebesar nilai retur, sedangkan selisih yang kurang dibayar melalui metode tender yang dipilih. Kegagalan pada retur, stok, pembayaran, atau jurnal membatalkan kedua sisi pertukaran. Pastikan target database dan backup sebelum migrasi diterapkan.

Migrasi `070-supplier-portal.sql` menambahkan tautan akun supplier satu-ke-satu pada vendor dan respons PO yang idempotent. Admin membuat akun dengan role `supplier`, lalu menautkannya dari halaman Vendor; supplier masuk ke `/supplier/orders` untuk menerima/menolak PO, menyampaikan jadwal, dan mengirim ASN. ASN hanya dapat mengacu pada baris serta sisa kuantitas PO tersebut; penerimaan stok tetap dilakukan staf gudang melalui alur penerimaan yang ada. Jalankan `npm run db:seed-roles` setelah migrasi untuk menambahkan role supplier, dan pastikan target database serta backup sebelum migrasi.

Migrasi `071-branch-budgets.sql` menambahkan anggaran bulanan per cabang dan kategori biaya. Admin dapat mengatur anggaran melalui halaman Biaya Operasional Cabang; laporan membandingkan nilai anggaran dengan biaya aktual pada bulan dan cabang terpilih. Endpoint berada di `/api/v1/store-operations/budgets` dan `/api/v1/store-operations/budgets/report`. Simpan target database dan backup sebelum menerapkan migrasi; migrasi tidak dijalankan oleh perubahan kode.

Simulasi perubahan harga di POS kini menerima estimasi unit bulanan dan asumsi elastisitas harga (-5 sampai 0) untuk memperkirakan dampak pada volume, omzet, dan laba kotor. Hasil volume adalah skenario asumsi, bukan forecast historis; endpoint lama tetap mengembalikan simulasi margin jika parameter volume tidak dikirim.

Migrasi `072-accounting-period-reopen-audit.sql` memungkinkan admin membuka kembali periode yang terkunci dengan alasan wajib. Status dan setiap peristiwa tutup/buka kembali tercatat di audit periode; jurnal pada periode berstatus tertutup tetap ditolak. Pastikan target database dan backup sebelum migrasi dijalankan.

Prakiraan arus kas dapat dibuka di `/admin/accounting/cash-flow-forecast` atau melalui `GET /api/v1/accounting/cash-flow/forecast`. Prakiraan menggunakan saldo kas/bank dari jurnal, piutang dan utang yang belum lunas sesuai jatuh tempo, serta rerata 90 hari untuk penjualan POS, refund, dan biaya operasional. Nilai ini estimasi operasional, bukan rekonsiliasi atau jaminan saldo bank.

Simulasi skenario keuangan tersedia pada halaman prakiraan atau melalui `GET /api/v1/accounting/financial-scenarios` dengan perubahan persentase penjualan, harga, dan biaya (-100% sampai 500%). Laporan membandingkan kas akhir dan laba proyeksi terhadap baseline 90 hari. Ini simulasi berbasis asumsi: perubahan penjualan memengaruhi volume, perubahan harga hanya memengaruhi pendapatan, perubahan biaya memengaruhi beban historis, dan piutang/utang terbuka tetap.

Basis pengetahuan dukungan tersedia di `/support`. Admin dapat membuat, mengedit, dan menerbitkan artikel; pelanggan dapat mencari artikel terbit dan menautkannya saat membuat tiket. Jalankan migrasi `073-support-knowledge-base.sql` setelah memastikan target database dan backup.

Analitik RFM pelanggan tersedia di `/admin/customer-analytics` dan `GET /api/v1/customers/analytics/rfm?asOf=YYYY-MM-DD&page=1&limit=100`. Skor kuintil recency, frequency, dan monetary hanya mencakup pelanggan aktif dengan transaksi selesai. Nilai umur yang ditampilkan adalah total penjualan historis (bukan prediksi CLV dan belum dikurangi retur).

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

Jurnal operasional akuntansi menyimpan cabang pada `accounting_journals.branch_id` (migration `102-accounting-journal-branches.sql`). Daftar jurnal, jurnal manual, saldo awal, transaksi kas, dan beban operasional mengikuti penugasan cabang; akun dengan satu cabang mendapat pilihan otomatis, sedangkan akun multi-cabang harus mengirim `branchId`. Jurnal yang dibuat oleh alur transaksi terkait gudang atau aset mengambil cabang sumbernya. Jurnal lama tanpa cabang tidak ditampilkan bagi pengguna dengan penugasan cabang. Terapkan skema dengan `npm run db:migrate`.

Jurnal manual dapat disimpan sebagai draft, ditinjau pada bagian **Jurnal belum diposting**, lalu diposting secara eksplisit. Draft disimpan terpisah dan belum memengaruhi laporan atau saldo buku besar; saat posting, periode dan keseimbangan jurnal diperiksa kembali. Draft dan posting dibatasi pada cabang pengguna. Migration `103-accounting-journal-drafts.sql` membuat penyimpanan draft; terapkan dengan `npm run db:migrate`.

Void POS dan perubahan stok berisiko (penyesuaian, write-off, serta posting stock opname) memerlukan dua persetujuan admin yang berbeda. Persetujuan pertama hanya mencatat review; dampak pada stok, retur, dan transaksi baru dijalankan setelah persetujuan kedua. Penolakan dan setiap tahap approval disimpan pada tabel riwayat. Terapkan migration `104-pos-void-two-step-approval.sql` dan `105-inventory-two-step-approval.sql` melalui `npm run db:migrate`.

Admin dapat mengatur batas nominal checkout per pengguna pada menu **Pengguna**. Batas kosong berarti tanpa batas; checkout yang total akhirnya melampaui batas ditolak sebelum reservasi stok atau pembuatan transaksi. Nilai batas disimpan di `users.max_transaction_amount` melalui migration `106-user-pos-transaction-limits.sql`.

Perubahan izin role pada menu **Role** wajib memiliki alasan minimal 5 karakter. Izin dan audit berisi pelaku, role, kolom yang berubah, serta alasan ditulis dalam satu transaksi. Migration `107-audit-log-change-reasons.sql` menambahkan alasan pada audit log; alasan tersedia pada API `/api/v1/audit-logs` dan ekspor CSV.

Dashboard cabang tersedia di `/branch-dashboard` dan `/api/v1/branches/dashboard`. Berikan izin `branch.dashboard.view` pada role manajer dan tugaskan user ke cabang yang sesuai. API hanya mengagregasi penjualan, pengadaan, persediaan, biaya operasional, dan approval dari cabang aktif yang ditugaskan; filter cabang di server menolak ID di luar penugasan.

Riwayat penugasan cabang pengguna disimpan pada `user_branch_access_history`, termasuk cabang sebelum/sesudah, pelaku, alasan, dan waktu. Admin dapat membaca hingga 200 perubahan terbaru lewat `GET /api/v1/users/:id/branch-access-history`. Perubahan cabang saat mengubah pengguna memerlukan alasan minimal 5 karakter. Terapkan migration `108-user-branch-access-history.sql` dengan `npm run db:migrate`.

Admin dapat mengatur izin cabang per pengguna (`view`, `approve`, `change`, `export`) lewat `GET/PUT /api/v1/users/:id/branch-permissions`. Perubahan wajib menyertakan alasan dan dicatat dalam audit log; cabang yang dimasukkan harus tepat sama dengan penugasan pengguna. Izin cabang membatasi izin role yang sudah ada. Pengecekan aktif pada dashboard dan CSV cabang, checkout POS, detail penjualan, reservasi persediaan, serta daftar/keputusan approval stok. Cabang yang belum memiliki kebijakan memakai perilaku akses sebelumnya. Jalankan migration `109-user-branch-permissions.sql` sebelum mengaktifkan pengaturan ini.

Tutup operasional harian tersedia di `GET/POST /api/v1/branches/:id/daily-close`. Pemeriksaan mencakup transaksi yang masih menunggu, shift kasir terbuka, serah-terima kas tertunda, dan selisih kas shift yang sudah ditutup. Tutup ditolak selama transaksi/shift/serah-terima belum selesai; selisih kas memerlukan catatan. Tutup yang tersimpan tidak dapat diulang untuk cabang dan tanggal yang sama. Berikan izin role `branch.daily-close.close` dan izin cabang `change`; migration `110-branch-daily-closures.sql` menyimpan snapshot pemeriksaan dan penanggung jawab.

Dashboard menyediakan CSV dan halaman cetak laporan periode/cabang. Tombol **Cetak / simpan PDF** membuka halaman siap cetak yang sudah diberi identitas dan periode; pilih **Simpan sebagai PDF** pada dialog cetak browser. CSV dan halaman cetak sama-sama mensyaratkan izin cabang `export`.

Di POS, reservasi dengan stok cukup dapat dipilih pada baris keranjang dan dipakai oleh checkout. Jika stok belum cukup, tombol reservasi membuat backorder POS tanpa mengurangi saldo tersedia. Job reservasi mengalokasikannya otomatis saat stok masuk; kasir dapat memuat ulang daftar, memilih reservasi yang sudah berstatus `reserved`, lalu checkout. Reservasi dan backorder POS mengikuti `INVENTORY_RESERVATION_TTL_HOURS` (default 24 jam).
