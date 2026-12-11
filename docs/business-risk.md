# Peta dependensi dan risiko bisnis

Admin membuka halaman **Admin → Laporan → Peta Risiko Bisnis** untuk melihat dependensi penjualan/stok per cabang, gudang, pemasok produk, dan kanal. Angka dependensi menggunakan jendela 90 hari untuk penjualan.

Simulasi tutup gudang membandingkan stok dan permintaan 90 hari SKU di gudang tersebut dengan stok yang terpantau di gudang lain dalam cakupan akses. Simulasi tutup cabang menghitung penjualan, transaksi, HPP, dan nilai stok historis; asumsi persentase pengalihan penjualan dapat diubah, dan cabang penerima dapat dipilih untuk melihat nilai stok yang tersedia. Hasil simulasi adalah perkiraan berbasis data historis dan asumsi yang dimasukkan.

Daftar risiko menyimpan kategori, dampak, kemungkinan, pemilik, mitigasi, status, dan tanggal tinjauan. Setiap pembuatan/perubahan menghasilkan snapshot riwayat dengan alasan perubahan. Migrasi `137-business-risk-register` menambahkan tabel risiko dan histori.

Skenario Perencanaan Bisnis juga menerima perubahan kurs impor, porsi HPP impor, perubahan biaya tenaga kerja, biaya transisi pemasok, dan sensitivitas biaya logistik.
