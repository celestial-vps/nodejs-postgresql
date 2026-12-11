# Operasi order marketplace

Migrasi `129-marketplace-channel-operations` menambahkan pemetaan SKU per kanal dan toko, aturan harga/komisi, stok aman, antrean order impor, dan jadwal sinkronisasi. Setelah migrasi, admin dapat membuka `/admin/marketplace`.

## Pemetaan dan stok

- Simpan SKU produk eksternal per kanal dan per `storeKey`.
- Atur harga produk, harga tambah markup, atau harga tetap. Perhitungan harga kanal memasukkan persentase komisi.
- Sinkronisasi stok menghitung `stok produk - reservasi aktif - stok aman` dan tidak mengirim angka negatif.
- Jalur adapter server yang dipanggil adalah `marketplace.publishProduct`, `marketplace.syncInventory`, dan `marketplace.pullOrders`.

## Impor order

CSV menggunakan kolom `order_id,sku,quantity,unit_price,status,created_at,buyer_phone,total`. Admin dapat melihat pratinjau lebih dulu. SKU yang belum dipetakan serta order yang sudah pernah diimpor dilewati. Order dengan nomor telepon (disimpan sebagai hash), nominal, dan waktu yang mirip ditandai sebagai kemungkinan duplikat lintas kanal untuk ditinjau; order tersebut tidak otomatis dibuang.

Impor terjadwal berjalan setiap menit untuk job yang jatuh tempo. Tiap job meminta adapter mengambil order menggunakan cursor, menyimpan cursor baru setelah berhasil, dan menjadwalkan impor berikutnya lima menit kemudian. Kegagalan dicatat di job, lalu dicoba lagi setelah dua menit. Menjadwalkan job memerlukan `MARKETPLACE_ENABLED=true`; provider `official` memakai konektor bawaan, sedangkan provider `custom` memerlukan `MARKETPLACE_ADAPTER_MODULE`.

## Hubungkan akun marketplace

Migrasi `138-marketplace-oauth-connections` menambahkan koneksi OAuth toko. Admin menghubungkan akun dari halaman Marketplace & Kanal; callback memvalidasi state sekali pakai, menukar authorization code, dan menyimpan access/refresh token dengan AES-256-GCM. Token tidak pernah dikembalikan ke browser. Refresh token dijalankan saat access token kedaluwarsa.

Migrasi lanjutan `139-courier-shipment-webhooks` menambah ID provider pada paket fulfillment dan inbox event kurir. Migrasi `140-marketplace-payout-reconciliation` menambah penyimpanan impor payout per order.

Sebelum menghubungkan akun, buat aplikasi di portal developer provider, daftarkan callback yang sama persis, dan minta izin produk/order yang diperlukan. Buat kunci enkripsi 32 byte base64, simpan seluruh kredensial di secret manager atau `.env` lokal, lalu atur:

```env
MARKETPLACE_TOKEN_ENCRYPTION_KEY=<base64-32-byte-key>
MARKETPLACE_APPLICATIONS_JSON={...}
```

Objek JSON memuat `appKey`, `appSecret`, dan `redirectUri` per kanal; provider dapat menerima `authorizeUrl`, `apiBaseUrl`, dan `tokenUrl` untuk sandbox atau konfigurasi akun khusus. TikTok Shop memakai `serviceId`; set `warehouseId` untuk sinkronisasi stok. `tokopedia` mengikuti Seller Center TikTok Shop by Tokopedia dan memerlukan kredensial/izin yang disediakan untuk aplikasi tersebut. Callback yang didaftarkan adalah `/api/v1/marketplace/oauth/<channel>/callback`. Jangan commit `.env` atau kredensial aplikasi.

Konektor `official` menyediakan update harga/stok, impor pesanan, serta pengiriman status order terbaru dari polling berkala untuk Shopee, TikTok Shop, dan Lazada. Isi `ID variasi eksternal` pada pemetaan: `itemId:modelId` untuk Shopee, `productId:skuId` untuk TikTok Shop, dan `itemId:skuId` untuk Lazada. Untuk membuat listing baru, gunakan `POST /api/v1/marketplace/listings/publish` dengan `channel`, `productId`, `externalSku`, dan `listingPayload` berisi atribut spesifik kategori provider. Listing yang berhasil otomatis dibuatkan pemetaan SKU lokal. Kebutuhan kategori dan atribut berbeda per provider; akun aplikasi tetap harus memiliki scope listing yang disetujui.

Rekonsiliasi payout dapat diimpor melalui halaman Marketplace atau `POST /api/v1/marketplace/payouts/csv/import?channel=shopee&storeKey=default` dengan CSV berkolom `payout_id,order_id,gross,commission,shipping_fee,other_fee,net,currency,settled_at`. Baris dicocokkan dengan pesanan marketplace lokal, diperiksa terhadap gross dan perhitungan potongan, lalu ditampilkan sebagai matched, variance, atau unmatched. Payout belum ditarik otomatis dari API provider.

Konektor marketplace dan kurir menerima `signal` serta `apiVersion` pada setiap pemanggilan adapter. Atur batas waktu, jumlah percobaan (1-5), dan versi API melalui `MARKETPLACE_*` serta `COURIER_*` di environment. Retry hanya berlaku untuk operasi yang aman diulang; `createShipment` tidak di-retry otomatis untuk mencegah label atau paket ganda. Adapter wajib meneruskan `signal` ke request HTTP agar timeout menghentikan request yang sedang berjalan.

## Kurir Biteship

Konektor kurir bawaan dapat diaktifkan dengan `COURIER_PROVIDER=biteship`, `COURIER_ENABLED=true`, dan `COURIER_API_KEY`. Isi kontak dan alamat asal melalui `COURIER_ORIGIN_*`. Biteship mensyaratkan aktivasi Order API pada akun untuk membuat order pengiriman. Endpoint admin di `/api/v1/store-shipping/carriers` menyediakan `POST /quote`, `POST /shipments`, `GET /shipments/:trackingId`, dan `POST /shipments/:shipmentId/cancel`. Untuk membuat shipment eksternal dan menyimpannya ke record fulfillment, `POST /shipments` meminta `localShipmentId` dari paket fulfillment yang sudah dibuat, ditambah payload Biteship. Buat shipment tidak diulang otomatis.

Daftarkan URL `https://<host>/webhooks/biteship` pada dashboard Biteship untuk event `order.status` dan `order.waybill_id`. Atur secret yang sama pada `COURIER_WEBHOOK_SECRET` dan sebagai header webhook bernama `x-biteship-webhook-secret`. Endpoint menerima request verifikasi kosong Biteship, memeriksa secret pada event, menolak delivery duplikat, memperbarui status shipment lokal, dan menyimpan event ke inbox Integrasi. Event unmatched dapat diputar ulang setelah shipment lokal terhubung. Biteship mengirim `X-Biteship-Delivery-Id` sebagai ID delivery stabil, yang dipakai untuk idempotensi ([panduan webhook Biteship](https://biteship.com/en/docs/api/webhook/overview)).

Konektor kurir siap pakai masih Biteship. Adapter `custom` dapat menjadi tempat implementasi JNE/J&T/Sicepat sesuai kredensial dan API account masing-masing; belum ada konektor resmi bawaan untuk provider lain.
