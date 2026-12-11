# Integrasi API dan webhook

Fondasi integrasi tersedia pada `/api/v1/integrations` dan halaman admin `/admin/integrations`.

## Persiapan

1. Jalankan migrasi database seperti biasa (`npm run db:migrate`). Migrasi `127-integration-webhooks` membuat penyimpanan API key, endpoint, dan riwayat webhook.
2. Masuk sebagai admin dan buka **Integrasi & Webhook**.
3. Buat API key dengan scope dan batas request. Secret API key hanya dikembalikan saat pembuatan; simpan di secret manager.
4. Daftarkan endpoint HTTPS publik dan event yang ingin diterima. Secret tanda tangan webhook hanya ditampilkan saat pembuatan.

Semua endpoint pengelolaan memerlukan sesi admin. API konsumen awal tersedia pada `GET /api/v1/external/products` menggunakan header `x-api-key` dan scope `products:read`; batas request per menit mengikuti konfigurasi masing-masing key. Route pengelolaan mencakup status, pembuatan dan pencabutan key, pendaftaran/pengubahan endpoint webhook, riwayat pengiriman, percobaan ulang, dan dispatch event uji. Payload webhook ditandatangani dengan HMAC-SHA256 pada header `x-retail-signature`; header `x-retail-event` dan `x-retail-delivery` mengidentifikasi event dan delivery. Redirect ditolak, waktu tunggu dibatasi 10 detik, dan alamat jaringan privat tidak diterima sebagai tujuan.

Dispatch event tersedia melalui endpoint admin `POST /api/v1/integrations/webhooks/:id/dispatch` dengan body `{ "eventName": "sale.created", "payload": { ... } }`. Pelanggan yang login dapat membuat tautan pelacakan 30 hari melalui `POST /api/v1/sales/:id/tracking-link`; status publik tersedia di `GET /api/v1/public/order-tracking/:token` dan hanya mengembalikan status order/pemenuhan serta nomor resi.

Adapter provider marketplace, kurir, payment, dan kanal pesan tetap mengikuti konfigurasi adapter di `.env`; kredensial provider tidak disimpan di tabel webhook.

## Batas implementasi saat ini

API key saat ini membatasi integrasi eksternal pada baca katalog produk; route penjualan dan data sensitif belum dipublikasikan. Event `sale.created` dikirim setelah transaksi tersimpan, lalu delivery disimpan sebelum request jaringan dan dicoba ulang otomatis oleh worker dengan jeda bertahap hingga delapan kali. Delivery gagal atau dead dapat dicoba ulang manual selama endpoint aktif. Contoh respons kegagalan disamarkan sebelum disimpan. Halaman integrasi menampilkan volume webhook per jam dan menandai lonjakan terhadap rerata tujuh hari.

Adapter kurir dan marketplace memakai timeout, percobaan ulang untuk operasi aman, dan versi API yang dikonfigurasi melalui `.env`; ringkasan konfigurasi tampil di halaman Integrasi. Job impor marketplace yang tertinggal dalam status `running` lebih dari sepuluh menit dipulihkan agar dapat dicoba ulang. Perubahan ini memerlukan migrasi `130-webhook-retry-queue`.

Adapter spesifik marketplace, WhatsApp, email/SMS, bank, pajak, dan biometrik tetap memerlukan provider dan kredensial yang sesuai. Event webhook berjalan setelah transaksi selesai, bukan dalam transaksi/outbox yang sama.
