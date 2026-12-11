# Fitur tambahan operasional

## Pengingat angsuran layaway

Migrasi `131-layaway-installment-reminders` menambah penanda bahwa pengingat jadwal angsuran telah dikirim. Worker harian berjalan pukul 08.15 WIB dan membuat notifikasi di aplikasi untuk akun pelanggan (jika ada) serta sales yang ditugaskan. Pengingat dibuat sekali saat tanggal jatuh tempo atau sehari sebelumnya. Worker terhubung di startup server.

## Laporan umur persediaan

`GET /api/v1/inventory/reports/stock-ageing` menyediakan kuantitas dan nilai stok per lokasi dalam kelompok umur 0-30, 31-60, 61-90, dan lebih dari 90 hari. Umur stok yang memiliki lot menggunakan tanggal penerimaan. Sisa saldo yang tidak terlacak sebagai lot memakai tanggal perubahan saldo terakhir sebagai perkiraan umur. Laporan tersedia pada tab **Umur Stok** di halaman perencanaan inventory dan dapat diekspor ke CSV atau Excel.

Laporan menerapkan cakupan cabang pengguna. Nilai stok memakai biaya lot atau biaya rata-rata pada saldo untuk stok tanpa lot.

## Estimasi antrean kasir

`GET /api/v1/public/order-tracking/queue/:branchId` mengembalikan jumlah kasir dengan shift terbuka, transaksi yang menunggu dalam dua jam terakhir, rata-rata durasi transaksi selesai 30 hari terakhir, dan estimasi waktu tunggu. Jika tidak ada kasir aktif, estimasi dikembalikan sebagai `null`. Endpoint ini tidak memuat data pelanggan atau transaksi individual.

## Pencarian katalog dari foto

`POST /api/v1/products/search-by-image` menerima multipart field `image` (JPEG/PNG/WebP, maksimum 5 MB), memakai Google Cloud Vision label detection dan OCR, lalu mencari produk di katalog lokal. Konfigurasikan `GOOGLE_VISION_API_KEY` untuk mengaktifkannya. Foto dikirim ke Google Cloud Vision; endpoint mengembalikan label/teks yang terdeteksi dan produk cocok, bukan menyimpan foto.

## Serah transaksi kasir dan catatan internal

Migrasi `133-sale-handoffs-and-notes` dan `134-sale-handoff-confirmations` menambah riwayat serah transaksi dan catatan internal append-only. Kasir shift asal membuat permintaan; hanya kasir tujuan yang dapat menyetujui atau menolak. Saat disetujui, transaksi berstatus `waiting` berpindah ke shift aktif dalam gudang yang sama. Riwayat mencatat kedua kasir, pengambil keputusan, alasan, status, dan waktu. Catatan transaksi terpisah dari struk pelanggan. Admin POS menyediakan tab **Serah Transaksi**.

## Pencarian produk toleran typo

Migrasi `132-product-fuzzy-search` mengaktifkan `pg_trgm` dan indeks trigram untuk nama, SKU, kategori, barcode, serta alias barcode. Pencarian katalog tetap mengutamakan kecocokan biasa; jika tidak ada hasil dan kueri memiliki setidaknya tiga karakter, API mencoba kecocokan trigram dan mengurutkan kandidat berdasarkan kemiripan. POS dan halaman katalog memakai API produk yang sama.
