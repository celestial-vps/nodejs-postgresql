# Konfigurasi marketplace

Adapter resmi yang tersedia saat ini: Shopee, TikTok Shop/Tokopedia, dan Lazada. Blibli belum memiliki adapter bawaan; koneksinya perlu implementasi adapter khusus dan persetujuan akses API Blibli.

## Persiapan akun developer

1. Daftarkan aplikasi pada portal developer marketplace dan minta izin API minimum untuk produk, harga/stok, pesanan, dan otorisasi toko.
2. Daftarkan callback URL sesuai kanal. URL harus HTTPS dan dapat dijangkau oleh marketplace:
   - `https://API-ANDA/api/v1/marketplace/oauth/shopee/callback`
   - `https://API-ANDA/api/v1/marketplace/oauth/tiktok_shop/callback`
   - `https://API-ANDA/api/v1/marketplace/oauth/tokopedia/callback`
   - `https://API-ANDA/api/v1/marketplace/oauth/lazada/callback`
3. Gunakan akun toko uji/sandbox lebih dahulu bila portal menyediakan akses tersebut. API dan izin yang tersedia tergantung wilayah, tipe aplikasi, serta persetujuan marketplace.

TikTok Shop dan Tokopedia sekarang dikelola melalui ekosistem Seller Center yang terhubung. Pastikan toko Tokopedia yang akan dipakai sudah ditautkan ke akun Seller Center dan aplikasi Partner Center memperoleh izin yang sesuai.

Untuk Shopee, siapkan `partner_id` dan `partner_key` dari aplikasi Open Platform. OAuth menghubungkan tiap toko dan mengembalikan token khusus toko.

Untuk Blibli, dokumentasi resmi meminta pendaftaran Seller API/Enabler. Siapkan API Client ID dan Client Key, Seller Key toko, kode toko, serta username Seller Center. Jika Signature Key diaktifkan, integrasi juga harus menghitung signature dan mengirim waktu signature. Kredensial Blibli tidak kompatibel dengan OAuth adapter Shopee/TikTok.

## Konfigurasi backend

Buat kunci enkripsi token 32 byte untuk environment backend:

```powershell
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64') + '\n')"
```

Masukkan hasilnya sebagai `MARKETPLACE_TOKEN_ENCRYPTION_KEY`. Jangan kirim kunci ini ke frontend atau commit ke Git.

Atur environment backend berikut (contoh, ganti semua placeholder):

```dotenv
MARKETPLACE_PROVIDER=official
MARKETPLACE_ENABLED=true
MARKETPLACE_TOKEN_ENCRYPTION_KEY=<hasil-kunci-base64>
MARKETPLACE_APPLICATIONS_JSON={"shopee":{"appKey":"<partner-id>","appSecret":"<partner-key>","redirectUri":"https://API-ANDA/api/v1/marketplace/oauth/shopee/callback"},"tiktok_shop":{"appKey":"<app-key>","appSecret":"<app-secret>","serviceId":"<service-id>","warehouseId":"<warehouse-id>","redirectUri":"https://API-ANDA/api/v1/marketplace/oauth/tiktok_shop/callback"},"tokopedia":{"appKey":"<app-key>","appSecret":"<app-secret>","serviceId":"<service-id>","warehouseId":"<warehouse-id>","redirectUri":"https://API-ANDA/api/v1/marketplace/oauth/tokopedia/callback"},"lazada":{"appKey":"<app-key>","appSecret":"<app-secret>","redirectUri":"https://API-ANDA/api/v1/marketplace/oauth/lazada/callback"}}
```

Simpan nilai itu pada `.env` development atau secret manager environment deployment. Jangan menaruhnya di konfigurasi Angular. Mulai ulang backend setelah perubahan environment.

## Hubungkan toko

1. Masuk sebagai admin dan buka menu Marketplace.
2. Pilih **Hubungkan Shopee**, **Hubungkan TikTok Shop**, **Hubungkan Tokopedia**, atau **Hubungkan Lazada**. Backend membuat URL otorisasi dengan `state` satu kali dan masa berlaku 10 menit.
3. Masuk ke akun toko yang benar dan setujui izin aplikasi. Koneksi tersimpan di database, token dienkripsi, dan refresh token dikelola backend.
4. Pastikan koneksi berstatus aktif. Untuk TikTok Shop/Tokopedia, izin informasi toko diperlukan agar sistem mendapat `shop_cipher`.
5. Buat pemetaan SKU marketplace ke produk lokal, isi ID varian eksternal sesuai petunjuk pada halaman, lalu uji sinkronisasi harga/stok dan impor pesanan.

Endpoint admin yang dipakai halaman Marketplace:

- `POST /api/v1/marketplace/connections/:channel/authorize` memulai OAuth.
- `GET /api/v1/marketplace/connections` melihat status toko yang terhubung.
- `DELETE /api/v1/marketplace/connections/:channel/:storeKey` mencabut koneksi.
- Operasi pemetaan, sinkronisasi, penerbitan listing, dan impor pesanan tersedia di `/api/v1/marketplace`.

Impor pesanan marketplace masuk ke antrean untuk ditinjau dan dipetakan; koneksi tidak otomatis menyelesaikan pembayaran atau fulfillment POS. Adapter saat ini belum mengirim konfirmasi fulfillment (`acknowledgeOrder` belum didukung pada kanal resmi).

## Blibli atau marketplace lain

Untuk Blibli, isi pendaftaran API dan dapatkan persetujuan dari Blibli terlebih dahulu. Setelah itu buat modul backend yang mengekspor `marketplaceAdapter` dengan fungsi `publishProduct`, `syncInventory`, `pullOrders`, dan `acknowledgeOrder`. Atur `MARKETPLACE_PROVIDER=custom`, `MARKETPLACE_ENABLED=true`, dan `MARKETPLACE_ADAPTER_MODULE` ke path modul lokal. Terapkan autentikasi Basic Client ID/Client Key, Seller Key, signature bila diwajibkan, pemetaan SKU, pembatasan request, retry, dan validasi webhook sesuai dokumentasi Blibli.

Jangan mengirim API key, secret, Seller Key, access token, refresh token, atau data pelanggan ke log. Jangan aktifkan sinkronisasi tulis ke toko live sebelum menguji pemetaan SKU, harga, dan stok pada akun uji.
