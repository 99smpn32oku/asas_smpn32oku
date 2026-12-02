# CBT SMP Online (PWA - Multi-Mata Pelajaran & Tata Usaha)

Aplikasi ujian sekolah online untuk SMP berbasis **Progressive Web App (PWA)** yang disesuaikan dengan alur kerja nyata di sekolah: dikelola terpusat oleh **Staff Tata Usaha (Admin)**, dilengkapi jadwal ujian resmi berkas kepala sekolah, kontrol buka/tutup ujian untuk mencegah kebocoran/tebakan token, serta integrasi langsung ke **Google Sheets**.

---

## 📁 Struktur Berkas Proyek

```
cbt-smp-pwa/
├── admin.html                    # PORTAL ADMIN TATA USAHA (Kelola Semua Mapel, Semua Kelas, & Jadwal)
├── index.html                    # PORTAL SISWA & CBT RUNNER (Lobby Mapel, Jadwal Gambar, Ujian Murid)
├── guru.html                     # EDITOR SOAL (PG Biasa, PG Kompleks, Menjodohkan, Esai, Rumus/Gambar)
├── manifest.json                 # PWA Manifest (Add to Home Screen di Android & iPhone)
├── sw.js                         # Service Worker PWA (Offline-first & Hemat Kuota)
├── sample-soal.json              # Bank Soal Contoh Siap Pakai
└── google-apps-script/
    ├── Code.gs                   # Backend Script Penerima Jawaban Otomatis ke Google Sheets
    └── PANDUAN_SETUP.md          # Panduan 3 Langkah Mudah Pasang Script di Google Drive
```

---

## 🏫 Alur Kerja Sistem Sekolah:

### 1. Bagi Staff Tata Usaha (Admin) — [admin.html](admin.html)
- **Keamanan Akses Admin (Zero-Hardcode Password):**
  - Tidak ada sandi bawaan yang di-*hardcode* di HTML. Saat pertama kali dibuka, Admin TU membuat sandi sendiri yang dienkripsi menggunakan **PBKDF2-SHA256** (100.000 iterasi + *salt* acak) dan dapat disinkronkan ke server **Google Apps Script** (`PropertiesService`).
  - Dilengkapi **Anti-Brute-Force** (5x salah kunci otomatis 5 menit), **Auto-Lock 30 menit** jika tidak aktif, tombol **Kunci** manual, `<meta name="robots" content="noindex, nofollow">`, serta cache PWA (`sw.js`) yang tidak menyimpan halaman guru/admin.
- **Sinkronisasi Cloud (GitHub Pages &harr; HP Murid via Google Apps Script):**
  - Admin TU dapat menekan **Sinkron Cloud** (otomatis tersinkron saat ada perubahan) untuk menyimpan paket soal, jadwal, daftar siswa, dan status buka/tutup ujian ke Google Drive lewat `Code.gs`.
  - Murid yang membuka portal lewat GitHub Pages otomatis menerima pembaruan setiap 15 detik / saat klik **Muat Ulang** (dengan soal & token ujian yang masih **DITUTUP** disembunyikan oleh server).
  - Tersedia berkas `config.js` (atau generator link `?gas=...`) agar seluruh HP murid otomatis terhubung ke URL Google Apps Script sekolah.
- **Kelola Seluruh Mata Pelajaran & Kelas:** Mengelola mata pelajaran untuk Kelas VII, VIII, IX dalam satu dasbor terpusat.
- **Data Peserta Ujian & Whitelist Nomor Peserta (Baru):**
  - Mengelola data seluruh siswa peserta ujian (Nomor Peserta, Nama Siswa, dan Kelas).
  - **Impor Salin-Tempel dari Excel:** Cukup salin kolom dari Microsoft Excel atau Google Sheets lalu tempel (*paste*) langsung ke dialog impor; sistem otomatis mendeteksi kolom No Peserta, Nama, dan Kelas.
  - **Saklar Validasi Whitelist (Default: ON):** Admin dapat mengaktifkan atau menonaktifkan validasi wajib terdaftar secara fleksibel (mode ketat vs mode simulasi bebas).
  - **Fitur Penyelamat Sesi & Salah Nomor (Solusi Kasus Khusus):**
    - *Buka Kunci / Reset Murid Ini:* Reset status pengerjaan atau diskualifikasi hanya untuk 1 nomor murid tertentu tanpa menghapus data murid lainnya di kelas.
    - *Alihkan Nilai:* Jika terjadi insiden murid tidak sengaja mengerjakan memakai nomor peserta temannya, Admin TU dapat memindahkan seluruh nilai dan riwayat pengerjaan dari nomor yang keliru ke nomor peserta murid yang sebenarnya dengan 1 kali klik.
- **Kontrol Akses Ujian (Buka / Tutup):** Admin dapat menyalakan/mematikan tombol status **DIBUKA** atau **DITUTUP** dengan 1 klik. Murid tidak bisa menebak atau masuk ujian sebelum jamnya tiba.
- **Pengaturan Penampilan Nilai Siswa:** Admin dapat mengaktifkan atau menonaktifkan tampilan skor kepada murid setelah selesai ujian (baik secara global sekolah maupun per mata pelajaran). Jika dinonaktifkan, skor dirahasiakan dari murid namun tetap masuk ke Google Sheets pengawas.
- **Pengaturan Penampilan Bobot / Poin Soal:** Admin dapat menampilkan atau menyembunyikan bobot nilai/poin per butir soal (misalnya badge "4 Poin", "Total Kisi: 16 Poin") di layar ujian murid, baik secara terpusat untuk semua ujian maupun override per mata pelajaran.
- **Jadwal Ujian Resmi (Gambar Kepala Sekolah):** Cukup screenshot atau foto dokumen jadwal yang telah ditandatangani Kepala Sekolah, lalu tekan `Ctrl + V` di tab jadwal. Jadwal otomatis tampil di HP murid.
- **Pencadangan Database (.json):** Bisa mengunduh seluruh arsip ujian sekolah dalam 1 file JSON.

### 2. Bagi Siswa (Android & iPhone) — [index.html](index.html)
- **Lobby Siswa:** Siswa memilih kelasnya (misal: *Kelas VII A*).
- **Tab Jadwal Resmi:** Siswa dapat melihat foto jadwal ujian resmi lengkap dengan fitur perbesar (zoom).
- **Verifikasi Nomor Peserta & Anti-Salah Orang:**
  - Siswa mengetikkan Nomor Peserta $\rightarrow$ Nama Lengkap otomatis terdeteksi dari database dan terkunci (*read-only*).
  - Muncul **Kartu Konfirmasi Identitas Siswa** dengan kotak centang pernyataan wajib: *"Saya menyatakan bahwa saya adalah siswa di atas dan mengerjakan ujian ini atas nama saya sendiri."*
  - Jika nomor tidak terdaftar atau kelasnya tidak cocok, sistem langsung menolak akses dengan peringatan yang jelas.
- **Daftar Ujian Mata Pelajaran:**
  - Jika **DIBUKA**: Siswa memasukkan Token ujian untuk mulai mengerjakan.
  - Jika **DITUTUP**: Kartu berwarna merah dengan status *Akses Terkunci*, tombol dinonaktifkan sehingga siswa tidak bisa masuk sembarangan.
- **Lembar Kerja Ujian (CBT):**
  - **Banner Identitas Permanen di Bar Atas:** Menampilkan Nama Siswa dan No. Peserta secara mencolok di header agar pengawas ruang ujian dapat mencocokkan identitas siswa di bangku kelas.
  - Mendukung PG Biasa, PG Kompleks (centang >1), Menjodohkan (Multiple Choice Grid dinilai mandiri per baris seperti Google Form), dan Soal Esai.
  - Fitur anti-curang aktif (3x peringatan keluar $\rightarrow$ seketika terkunci permanen, auto-submit, & anti-bypass meskipun aplikasi ditutup paksa).
  - Timer mundur otomatis.
  - Tahan kuota drop / sinyal hilang (*Local Storage Cache*).

### 3. Bagi Guru Pembuat Soal — [guru.html](guru.html)
- **Salin / Impor Banyak Soal Sekaligus (Bulk Import):** Guru dan Staff TU dapat langsung menyalin puluhan soal dari dokumen Microsoft Word atau Google Docs dan menempelkannya (*copy-paste*). Sistem dilengkapi *smart parser* yang otomatis mendeteksi format susunan opsi (baik vertikal 1 opsi per baris, berdampingan 2x2 seperti A-B di atas dan C-D di bawah, maupun mendatar 4 opsi dalam 1 baris), nomor soal, teks pertanyaan, opsi pilihan (A, B, C, D), kunci jawaban (otomatis mendeteksi PG Biasa atau PG Kompleks jika kunci lebih dari satu, serta soal Menjodohkan), skor per butir, serta menyediakan pratinjau langsung sebelum dimasukkan ke ujian. Juga mendukung impor dari berkas/kode JSON bank soal.
- **Editor Soal Lengkap:** PG Biasa, PG Kompleks (multi-jawaban), Menjodohkan / Multiple Choice Grid (dinilai mandiri per baris), dan Esai.
- **Pengaturan Skor/Bobot per Soal & per Baris:** Guru dapat mengatur skor/bobot nilai untuk masing-masing butir soal atau per baris kisi secara fleksibel (default 4 poin).
- **Dukungan Gambar:** Paste screenshot rumus/gambar (`Ctrl + V`) langsung ke soal atau opsi pilihan, dengan opsi posisi gambar di atas atau di bawah teks soal.

---

## 🚀 Cara Menjalankan Uji Coba:

1. Buka [**admin.html**](file:///C:/Users/USER/.gemini/antigravity/scratch/cbt-smp-pwa/admin.html) di browser laptop Anda.
   - Klik **"Muat Data Contoh"** untuk memuat data sekolah demo:
     - Paket soal otomatis dibuat per jenjang: **Matematika (Kelas VII)**, **IPA (Kelas VII)**, **B. Indonesia (Kelas VII)**, dan **Matematika (Kelas VIII)**.
     - Data murid tetap tersimpan rapi dengan rombel aslinya: Kelas VII A (Ahmad Fauzi, Siti Rahma, Budi), Kelas VII B (Fajar, Gita), dan Kelas VIII B (Hendra).
   - Buka tab **"Data Peserta Ujian (Siswa)"**:
     - Perhatikan saklar toggle: **"Wajibkan Nomor Peserta Terdaftar (Whitelist)"** (Default: Aktif).
     - Perhatikan aksi **"Buka Kunci / Reset Murid Ini"** dan **"Alihkan Nilai"** di setiap baris siswa.
2. Buka [**index.html**](file:///C:/Users/USER/.gemini/antigravity/scratch/cbt-smp-pwa/index.html) di tab baru (sebagai simulasi siswa):
   - **Simulasi Siswa Kelas VII A:**
     - Pilih kelas **VII A** di dropdown lobby. Paket soal **Matematika (Kelas VII)** otomatis tampil!
     - Klik **"Masuk Ujian Sekarang"**, ketik nomor peserta `01-001` $\rightarrow$ Nama **Ahmad Fauzi** otomatis muncul dan terverifikasi untuk **Kelas VII A**.
     - Masukkan Token `MTK-7`, centang pernyataan identitas, lalu mulai ujian.
     - Di bar header atas ujian, tertulis: **`Ahmad Fauzi • VII A (01-001)`**.
   - **Simulasi Siswa Kelas VII B (Soal Sama, Rombel Tetap VII B):**
     - Pilih kelas **VII B** di dropdown lobby. Paket soal yang sama (**Matematika Kelas VII**) tetap muncul!
     - Klik **"Masuk Ujian Sekarang"**, ketik nomor `02-001` $\rightarrow$ Nama **Fajar Hidayat** otomatis muncul dan terverifikasi untuk **Kelas VII B**.
     - Masukkan Token `MTK-7`, mulai ujian $\rightarrow$ Di lembar ujian dan laporan Google Sheets, kelasnya **tetap tercatat Kelas VII B**, bukan tercampur aduk.
   - **Simulasi Siswa Kelas VIII B (Anti-Salah Jenjang):**
     - Jika siswa mengetik nomor `03-001` (milik Hendra Wijaya kelas VIII B) pada ujian Kelas VII $\rightarrow$ Sistem langsung menolak karena nomor tersebut terdaftar di jenjang Kelas VIII, bukan Kelas VII.
   - **Simulasi Penguncian Perangkat (Anti-Joki & Anti-Sabotase Teman):**
     - Setelah seorang murid (misal `01-001 Ahmad Fauzi`) menyelesaikan ujian Matematika di HP tersebut, coba masuk kembali ke ujian Matematika dengan nomor murid lain (`01-002`) pada HP yang sama.
     - Sistem langsung menolak di pintu masuk: *"PERANGKAT SUDAH TERIKAT PESERTA LAIN"*.
     - **Buka Kunci Pengawas di HP:** Pengawas ruang dapat membuka kunci perangkat dengan mengklik tombol **"Buka Kunci Pengawas"** dan memasukkan **PIN Rahasia Pengawas** (Default: `32OKU`). *Catatan: Token ujian sengaja tidak dapat digunakan agar murid tidak bisa membuka kunci sendiri.*
     - **Buka Kunci via Admin TU:** Admin TU atau Pengawas Ruang cukup menekan tombol **"Reset Kunci Perangkat HP"** di `admin.html` (tersedia di tab Pengaturan dan tab Data Siswa) untuk membebaskan ikatan seluruh HP tanpa menghapus hasil ujian murid.
     - Jalur keluar sengaja curang diblokir secara otomatis sehingga tidak dapat digunakan untuk menyabotase akun teman.

---

## ☁️ Catatan Mode Cloud (GitHub Pages + Google Apps Script)

Saat dijalankan lokal, Admin dan murid memakai browser yang sama sehingga status pengerjaan otomatis terlihat. Di GitHub Pages, data pengerjaan ada di **HP masing-masing murid**, jadi semua status dicatat lewat server (Google Apps Script):

- **Catatan status pengerjaan (tab Data Peserta):** HP murid melapor ke server saat *mulai mengerjakan*, saat *melanggar* (jumlah pelanggaran), dan saat *mengumpulkan / diskualifikasi*. Status disimpan di sheet tersembunyi `__CBT_STATUS__` dan tampil di komputer Admin (**Mengerjakan / Selesai / Diskualifikasi**), diperbarui otomatis tiap 10 detik.
- **Buka Kunci (per murid):** baris nilai murid dipindah ke sheet tersembunyi `__CBT_ARSIP__` (tidak hilang), status dibebaskan, dan HP murid membersihkan data lokalnya otomatis (±15 detik).
- **Alihkan:** baris nilai di Google Sheets benar-benar dipindah ke nomor/nama/kelas target, nomor sumber dibebaskan, dan nomor target tercatat selesai di server (ditolak jika target sudah punya hasil).
- **Reset Seluruh Sesi:** semua baris nilai di sheet hasil ujian diarsipkan, status dikosongkan, dan perintah reset disebarkan ke semua HP murid. Sheet lain di spreadsheet yang sama tidak disentuh.
- **Reset Kunci Perangkat HP:** kini ikut disebarkan ke seluruh HP murid lewat Cloud.
- **Service Worker:** halaman aplikasi memakai *network-first*, jadi pembaruan di GitHub langsung terpakai. Tetap naikkan `CACHE_NAME` di `sw.js` setiap rilis.

> **PENTING saat memperbarui:** `Code.gs` yang baru harus di-*deploy ulang* — Apps Script → **Terapkan → Kelola penerapan → ikon pensil → Versi: Versi baru → Terapkan** (URL tetap sama). Tanpa langkah ini, server masih menjalankan kode lama.
