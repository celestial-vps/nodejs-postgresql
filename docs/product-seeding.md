# Seed data produk skala besar

Seeder katalog produk dapat membuat hingga 1.000.000 produk dengan SKU deterministik. Data diproses per batch menggunakan PostgreSQL `generate_series`, sehingga seluruh produk tidak dimuat ke memori Node.js. Perintah aman dijalankan ulang: SKU yang sudah ada dilewati.

```powershell
npm run db:seed-products -- --count=1000000 --batch-size=5000 --prefix=BULK-SEED
```

`--count` dibatasi sampai 1.000.000, default 10.000, dan menentukan rentang total SKU untuk prefix tersebut. `--batch-size` default 5.000 dan maksimal 50.000. Prefix dapat diganti untuk dataset terpisah. Seeder membuat kategori seed jika belum ada, mengisi katalog dengan stok nol, dan tidak membuat mutasi inventori atau transaksi.

Untuk mengisi stok produk seed yang masih nol, gunakan seeder terpisah:

```powershell
npm run db:seed-product-stock -- --prefix=BULK-SEED --quantity=10 --batch-size=250
```

`--quantity` wajib diisi sebagai jumlah unit tambahan per produk. Seeder menulis penerimaan melalui inventory ledger ke lokasi storage gudang default, sehingga stok juga tercatat pada lot, mutasi, saldo, dan jurnal inventory. Seeder hanya memilih produk aktif dengan prefix tersebut yang stoknya nol, belum memiliki mutasi inventory, tidak memakai pelacakan batch/serial, dan tidak mempunyai sisa PO yang belum diterima. Produk yang sudah diproses tidak diisi ulang saat perintah dijalankan kembali. Memproses satu juta produk menambah satu juta lot dan mutasi, jadi proses dapat memakan waktu dan ruang database.

Seeder diblokir saat `NODE_ENV=production`, kecuali `ALLOW_PRODUCT_SEED_PRODUCTION=true` disetel secara eksplisit. Jalankan migrasi basis data lebih dulu.
