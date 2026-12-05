# CBT SMP Online (PWA - Multi-Mata Pelajaran & Tata Usaha)

Aplikasi ujian sekolah online untuk **SMP Negeri 32 OKU** berbasis **Progressive Web App (PWA)**. Aplikasi ini berjalan **sepenuhnya di sisi browser** (HTML/JS statis), di-*hosting* di **GitHub Pages** (atau hosting statis lain), dengan **Google Apps Script + Google Sheets** sebagai server/database cloud.

Dikelola terpusat oleh **Staff Tata Usaha (Admin)**, dilengkapi jadwal ujian resmi berkas kepala sekolah, kontrol buka/tutup ujian untuk mencegah kebocoran soal/token, serta rekap nilai otomatis ke Google Sheets.

---

## 🏗️ Arsitektur (Cloud)

```
┌──────────────────────┐   Sinkron Cloud (POST, butuh sesi admin)   ┌────────────────────────────┐
│ Laptop Admin TU      │ ─────────────────────────────────────────▶ │ Google Apps Script (Web App)│
│ admin.html + guru.html│ ◀───────────────────────────────────────── │  Code.gs                    │
│ (data kerja di        │      Tarik data (admin_pull_db)            │                             │
│  localStorage browser)│                                            │  Google Spreadsheet         │
└──────────────────────┘                                            │  ├─ Sheet per mapel (nilai) │
                                                                     │  └─ Sheet tersembunyi       │
┌──────────────────────┐   GET get_public_db tiap 15 detik          │     __CBT_CLOUD_DB__ (DB)   │
│ HP Murid             │ ◀───────────────────────────────────────── │  ScriptProperties (sandi    │
│ index.html (PWA)     │ ─────────────────────────────────────────▶ │  admin & sesi)              │
└──────────────────────┘   POST jawaban + GET mark_status           └────────────────────────────┘
        ▲
        │ dibuka lewat URL GitHub Pages (hosting statis: admin/guru/index/config.js/sw.js)
```

Poin penting:

- **Database ujian di cloud** (paket soal, jadwal, daftar siswa, status buka/tutup, pengaturan) disimpan sebagai JSON di **sheet tersembunyi `__CBT_CLOUD_DB__`** pada spreadsheet yang sama dengan rekap nilai. *Jangan hapus atau menyunting sheet ini secara manual.*
- **Sandi admin server** disimpan di `PropertiesService` (ScriptProperties) Apps Script, bukan di spreadsheet dan bukan di HTML.
- **Admin dipakai dari satu perangkat.** Server hanya menyimpan **satu sesi admin aktif** (token 6 jam). Login admin dari perangkat lain mengambil alih sesi tersebut, sehingga perangkat sebelumnya akan menerima pesan sesi tidak valid saat sinkron dan perlu login ulang. Gunakan satu laptop TU sebagai perangkat admin.
- **Ikatan sesi & perangkat peserta** (`activeSessions`, `activeDevices`) dan status selesai/diskualifikasi juga disimpan di database cloud tersebut.
- **Data kerja Admin & Guru** tersimpan di `localStorage` browser. Karena `localStorage` terikat per-browser dan per-alamat (domain), **admin.html dan guru.html harus dibuka di browser dan domain yang sama** (mis. keduanya dari alamat GitHub Pages yang sama di laptop TU). Setelah mengubah soal di `guru.html`, tekan **Sinkron Cloud** di `admin.html` agar perubahan sampai ke HP murid.
- **Penyimpanan browser dipisah per peran.** Data kerja Admin/Guru memakai kunci `cbt_master_sekolah`, sedangkan `index.html` menyimpan salinan data murid di kunci terpisah `cbt_public_db_murid` (dan `cbt_jadwal_gambar_murid`). Hal ini penting karena salinan untuk murid sudah **dipangkas server** (soal dan token ujian berstatus DITUTUP dikosongkan). Dengan kunci terpisah, membuka `index.html` di browser yang sama dengan admin tidak lagi menimpa soal milik admin menjadi "0 Soal".
- **Murid hanya membaca** data dari cloud. Soal, esai, dan token untuk ujian berstatus **DITUTUP** otomatis disembunyikan oleh server (`Code.gs`) sebelum dikirim ke HP murid.

---

## 📁 Struktur Berkas Proyek

```
asas_smpn32oku/
├── admin.html                    # PORTAL ADMIN TATA USAHA (Kelola Semua Mapel, Semua Kelas, Jadwal, Sinkron Cloud)
├── index.html                    # PORTAL SISWA & CBT RUNNER (Lobby Mapel, Jadwal Gambar, Ujian Murid)
├── guru.html                     # EDITOR SOAL (PG Biasa, PG Kompleks, Menjodohkan, Esai, Rumus/Gambar)
├── config.js                     # URL Web App Google Apps Script sekolah (agar semua HP murid otomatis terhubung)
├── manifest.json                 # PWA Manifest (Add to Home Screen di Android & iPhone)
├── sw.js                         # Service Worker PWA (cache-first untuk index.html, config.js, manifest, CDN)
├── logo.png                      # Logo sekolah (header portal & ikon PWA)
├── jadwal.png                    # Contoh gambar jadwal ujian (opsional; jadwal sebenarnya diunggah lewat admin.html)
├── sample-soal.json              # Bank Soal Contoh Siap Pakai (impor lewat guru.html)
└── google-apps-script/
    ├── Code.gs                   # Backend Google Apps Script (terima jawaban, database cloud, autentikasi admin)
    └── PANDUAN_SETUP.md          # Panduan pasang script di Google Spreadsheet
```

---

## ☁️ Panduan Deploy ke Cloud (Sekali Setup)

### Langkah 1 — Pasang backend Google Apps Script
1. Buat **Google Spreadsheet** baru (mis. `Rekap Nilai Ujian SMP 2026`).
2. Buka **Ekstensi → Apps Script**, hapus isi bawaan, lalu tempel seluruh isi [`google-apps-script/Code.gs`](google-apps-script/Code.gs). Script harus dibuat **dari dalam spreadsheet** tersebut (*container-bound*), karena `Code.gs` memakai `SpreadsheetApp.getActiveSpreadsheet()`.
3. Klik **Terapkan → Penerapan Baru → Aplikasi Web** dengan pengaturan:
   - **Jalankan sebagai:** *Saya*
   - **Yang memiliki akses:** **Siapa saja (Anyone)** — wajib, agar HP murid bisa mengakses tanpa login Google.
4. Salin **URL Web App** (`https://script.google.com/macros/s/.../exec`).

Detail langkah dan izin akses ada di [`google-apps-script/PANDUAN_SETUP.md`](google-apps-script/PANDUAN_SETUP.md).

> ⚠️ **Setiap kali `Code.gs` diubah**, buat versi baru lewat **Terapkan → Kelola penerapan → Edit → Versi baru → Terapkan**. Menyimpan kode saja **tidak** memperbarui Web App yang sedang berjalan. URL `/exec` tetap sama jika Anda mengedit penerapan yang ada (bukan membuat penerapan baru).

### Langkah 2 — Hubungkan frontend ke backend
Pilih salah satu (urutan prioritas pembacaan URL di aplikasi: `?gas=` / data tersimpan di browser → `config.js`):

- **Disarankan: isi [`config.js`](config.js)** lalu *commit* ke GitHub:
  ```js
  window.CBT_SCHOOL_CONFIG = {
    googleScriptUrl: "https://script.google.com/macros/s/XXXXXXXX/exec"
  };
  ```
  Semua HP murid yang membuka link GitHub Pages langsung terhubung tanpa setting manual.
- **Alternatif: link `?gas=`** — di `admin.html` (tab *Google Sheets & Backup Database*) tersedia kolom *link portal murid auto-sync* berbentuk `.../index.html?gas=<URL Apps Script>`. Saat dibuka pertama kali, URL disimpan di browser murid lalu parameter dihapus dari address bar. Link ini juga mendukung parameter `?server=`.

> 🔄 Jika URL Web App berubah (membuat penerapan baru), perbarui `config.js` dan tekan **Muat Ulang** di HP murid. HP yang pernah membuka link `?gas=` menyimpan URL lama di browsernya dan harus dibuka ulang dengan link baru.

### Langkah 3 — Publikasikan lewat GitHub Pages
1. *Push* seluruh berkas ke repositori GitHub.
2. Aktifkan **Settings → Pages** (branch `main`, folder root).
3. Bagikan ke murid alamat `https://<akun>.github.io/<repo>/index.html`.
4. Buka `admin.html` dari alamat GitHub Pages yang sama (atau hosting yang sama) di laptop TU. Disarankan mengganti nama `admin.html` menjadi nama rahasia (mis. `tu-panel-32oku.html`) agar murid tidak menebak alamatnya.

### Langkah 4 — Buat sandi admin & sinkron pertama
1. Buka `admin.html`. Saat pertama kali, sistem meminta **membuat sandi admin sendiri** (minimal 6 karakter). Tidak ada sandi bawaan.
2. Isi kolom **URL Google Apps Script** pada form pembuatan sandi (atau pada kolom **Webhook URL Google Apps Script (Induk)** di tab *Google Sheets & Backup Database*, atau lewat `config.js`). Jika URL terisi, sandi otomatis didaftarkan ke server. Bila URL server berubah pada perangkat yang sudah punya sandi, tempel URL baru pada bagian **"Masuk dari perangkat baru? Hubungkan URL Server Apps Script"** di layar login.
3. Isi data (soal, jadwal, daftar siswa), lalu tekan **Sinkron Cloud**.

### Memperbarui aplikasi setelah deploy
`sw.js` memakai strategi **cache-first** untuk `index.html`, `config.js`, dan `manifest.json`. Jika Anda mengubah `index.html` / `config.js` / `manifest.json`, **naikkan nomor `CACHE_NAME`** di `sw.js` (saat ini `cbt-smp-v20`; naikkan menjadi `v21`, dst.) agar HP murid mengambil versi terbaru. Halaman `admin.html` dan `guru.html` sengaja tidak di-cache oleh Service Worker.

---

## 🏫 Alur Kerja Sistem Sekolah

### 1. Bagi Staff Tata Usaha (Admin) — [admin.html](admin.html)
- **Keamanan Akses Admin (Zero-Hardcode Password):**
  - Tidak ada sandi bawaan di HTML. Saat pertama kali dibuka, Admin TU membuat sandi sendiri. Di browser, sandi diverifikasi memakai hash **PBKDF2-SHA256** (100.000 iterasi + *salt* acak). Jika terhubung ke cloud, sandi juga didaftarkan ke server Google Apps Script dan disimpan di `PropertiesService` sebagai hash **SHA-256 dengan salt** (bukan PBKDF2).
  - **Membuka admin dari perangkat/browser baru** (misalnya setelah data browser dibersihkan): data sandi lokal tersimpan per-browser, sehingga layar *"Buat Sandi"* akan muncul lagi. **Jangan membuat sandi yang berbeda.** Isi **sandi admin yang sama dengan yang sudah ada di server** dan pastikan URL Apps Script terisi (otomatis dari `config.js`). Sandi yang sama diterima server saat sinkron; sandi yang berbeda membuat sandi lokal tidak cocok dengan server, dan sinkron Cloud akan ditolak. Ingat bahwa login di perangkat baru menggantikan sesi di perangkat lama.
  - Login memprioritaskan verifikasi server; jika server tidak terjangkau (offline), aplikasi memakai verifikasi lokal PBKDF2.
  - **Anti-Brute-Force:** 5x salah → akses dikunci 5 menit (dihitung di server, serta di browser untuk verifikasi lokal).
  - **Sesi admin ke server** berupa token yang berlaku 6 jam; aksi sensitif (sinkron, tarik data, alihkan nilai, cek status pengerjaan) menolak permintaan tanpa sesi/sandi valid.
  - **Auto-Lock 30 menit** jika tidak aktif, tombol **Kunci** manual, `<meta name="robots" content="noindex, nofollow">`, dan Service Worker tidak menyimpan halaman admin/guru.
- **Sinkronisasi Cloud (GitHub Pages ↔ HP Murid via Google Apps Script):**
  - **Sinkron Cloud** menyimpan paket soal, jadwal, daftar siswa, dan status buka/tutup ujian ke cloud. Sinkron juga berjalan **otomatis (debounce)** setiap ada perubahan di admin, selama URL Apps Script sudah terpasang.
  - HP murid menarik pembaruan **otomatis setiap 15 detik** (saat murid belum/tidak sedang ujian) atau saat menekan **Muat Ulang**.
  - Saat HP murid menarik data publik, server juga **menggabungkan isi sheet nilai** ke status sesi, sehingga nomor yang sudah tercatat di Google Sheets otomatis dianggap selesai (diskualifikasi dikenali dari kolom Status Kecurangan).
  - Saat admin mendorong data, server **menggabungkan** status sesi (`submitted` & `disqualified`) agar murid yang baru selesai tidak tertimpa data lama dari admin. Aksi **Reset Seluruh Sesi Peserta** memakai mode *force replace* sehingga seluruh HP murid ikut ter-reset.
- **Kelola Seluruh Mata Pelajaran & Kelas:** Mengelola mapel Kelas VII, VIII, IX dalam satu dasbor terpusat.
- **Data Peserta Ujian & Whitelist Nomor Peserta:**
  - Kelola data siswa (Nomor Peserta, Nama, Kelas).
  - **Impor Salin-Tempel dari Excel/Google Sheets:** sistem mendeteksi kolom No Peserta, Nama, dan Kelas otomatis.
  - **Saklar Validasi Whitelist (Default: ON):** mode ketat (wajib terdaftar) atau mode simulasi bebas.
  - **Penyelamat Sesi & Salah Nomor:**
    - *Buka Kunci / Reset Murid Ini:* reset status pengerjaan atau diskualifikasi untuk 1 nomor peserta saja.
    - *Alihkan Nilai:* memindahkan nilai dan riwayat dari nomor yang keliru ke nomor peserta yang benar. Prosesnya berjalan di server dan **memperbarui baris di Google Sheets**.
- **Kontrol Akses Ujian (Buka / Tutup):** 1 klik untuk **DIBUKA** / **DITUTUP**. Selama ditutup, soal dan token tidak dikirim ke HP murid.
- **Pengaturan Tampilan Nilai & Bobot:** tampil/sembunyikan skor setelah ujian dan bobot poin per soal, baik global maupun per mata pelajaran. Skor yang disembunyikan tetap masuk ke Google Sheets.
- **Jadwal Ujian Resmi (Gambar Kepala Sekolah):** screenshot/foto jadwal bertanda tangan Kepala Sekolah, lalu `Ctrl + V` di tab jadwal. Setelah **Sinkron Cloud**, jadwal tampil di HP murid. *(Gambar disimpan sebagai data di database cloud; gunakan gambar yang tidak terlalu besar agar sinkron tetap cepat.)*
- **Pencadangan Database (.json):** unduh seluruh arsip ujian dalam 1 file JSON. Disarankan rutin mencadangkan sebelum hari ujian.
- **Status Pengerjaan Real-time:** admin dapat menarik status "sudah mengumpulkan / diskualifikasi" langsung dari Google Sheets sebagai sumber data paling andal.
- **Pemantauan Peserta Ujian:** kartu di tab *Data Peserta Ujian (Siswa)*. Pilih ujian dari daftar yang **hanya berisi ujian berstatus DIBUKA**, tekan **Muat Peserta**, lalu saring dengan filter **Kelas**, **Status**, dan kotak **cari nama/nomor** (filter berjalan di browser tanpa permintaan baru ke server). Status yang ditampilkan: *Belum mulai*, *Mengerjakan* (aktif), *Aktif, lewat waktu*, *Selesai*, dan *Diskualifikasi*. Baris bermasalah diurutkan ke atas, ada angka ringkasan yang bisa diklik untuk menyaring, dan tombol **Salin daftar yang tampil** (teks dipisah tab, siap ditempel ke Excel/WhatsApp).
  - Daftar peserta yang diharapkan diambil dari daftar siswa yang **jenjang kelasnya cocok** dengan ujian (aturan sama dengan `index.html`, mis. ujian "Kelas VII" mencakup VII A dan VII B). Nomor yang aktif atau tercatat di sheet tetapi tidak ada di daftar siswa tampil dengan tanda *tidak terdaftar*.
  - "Selesai" dan "Diskualifikasi" mengikuti sheet nilai (sumber paling andal) dan status sesi di server. "Aktif" berasal dari catatan saat peserta menekan Mulai.
  - **Batasan:** *Belum mulai* mencakup peserta yang tidak hadir, masih di layar nomor peserta, atau HP-nya bermasalah, karena server baru mencatat peserta saat menekan Mulai. Tidak ada pemantauan langsung: peserta yang HP-nya mati tetap berstatus aktif sampai selesai, ditandai *lewat waktu* setelah durasi ujian terlampaui (ini juga bisa berarti pengiriman jawaban gagal). Daftar **tidak diperbarui otomatis**; tekan Muat Peserta lagi untuk data terbaru. Untuk membebaskan nomor yang macet gunakan **Buka Kunci / Reset Murid Ini**.

### 2. Bagi Siswa (Android & iPhone) — [index.html](index.html)
- **Lobby Siswa:** murid memilih kelas (mis. *Kelas VII A*).
  - **Pemuatan data pertama (mode cloud):** pengambilan data ujian dimulai sejak awal halaman dibuka (paralel dengan pemuatan Tailwind/FontAwesome) dan hasilnya dipakai ulang oleh pemuat utama, sehingga tidak ada permintaan ganda ke server. Selama data belum tiba, layar menampilkan *"Memuat data ujian dari server..."*, bukan "Belum ada ujian". Data contoh bawaan **tidak lagi ditampilkan** pada mode cloud. Jika data tersimpan di HP sudah ada, tombol *Masuk Ujian* menampilkan *"Memeriksa status ujian..."* sampai status terbaru dari server diterima (agar murid tidak masuk ke ujian yang sebenarnya sudah ditutup). Bila server belum menjawab, aplikasi mencoba ulang dengan jeda 3, 6, 12, dan 20 detik (maks. 4 kali); jika tetap gagal, muncul tombol **Coba Lagi**, dan murid yang punya data tersimpan boleh melanjutkan dengan peringatan bahwa status terbaru belum bisa dipastikan. Polling 15 detik tetap berjalan di latar belakang. Kecepatan data tiba tetap bergantung pada Apps Script (permintaan pertama setelah lama tidak dipakai bisa beberapa detik).
- **Tab Jadwal Resmi:** foto jadwal ujian dengan fitur perbesar (zoom).
- **Verifikasi Nomor Peserta & Anti-Salah Orang:**
  - Murid mengetik Nomor Peserta → Nama Lengkap otomatis terdeteksi dan terkunci (*read-only*).
  - Muncul kartu konfirmasi identitas dengan kotak centang pernyataan mengerjakan atas nama sendiri.
  - Nomor tidak terdaftar atau kelas/jenjang tidak cocok → akses ditolak.
- **Daftar Ujian Mata Pelajaran:**
  - **DIBUKA:** murid memasukkan Token untuk mulai.
  - **DITUTUP:** kartu merah *Akses Terkunci*, tombol nonaktif.
- **Lembar Kerja Ujian (CBT):**
  - Banner identitas permanen (Nama + No. Peserta) di bar atas agar pengawas dapat mencocokkan identitas.
  - Mendukung PG Biasa, PG Kompleks (>1 jawaban), Menjodohkan (grid dinilai per baris), dan Esai.
  - **Anti-curang:** berpindah tab / aplikasi kehilangan fokus dihitung sebagai pelanggaran; **pelanggaran ke-3** → ujian terkunci permanen dan dikumpulkan otomatis (status diskualifikasi dikirim ke cloud, nilai dan catatan pelanggaran masuk ke Google Sheets). Peserta yang dimuat ulang tidak dapat masuk lagi. Layar "selesai" baru tampil setelah permintaan ke server selesai, sehingga bila server lambat, layar bisa tertahan beberapa saat sementara data tetap terkirim di latar belakang.
  - Timer mundur otomatis.
  - Progres dan jawaban tersimpan di `localStorage` HP sehingga tahan sinyal putus selama mengerjakan.
- **Pengiriman Jawaban:** jawaban dikirim ke Google Apps Script dan masuk ke **sheet per mata pelajaran** di spreadsheet (header dibuat otomatis, termasuk rincian jawaban per soal dan kolom esai). Server menolak pengiriman ganda untuk nomor peserta yang sama pada mapel yang sama. Kolom *Nilai Esai* diisi manual oleh guru dan *Total Nilai* dihitung otomatis lewat rumus.
  - **Antrean kirim ulang:** saat peserta menekan Kumpul, jawaban **disimpan dulu ke antrean di HP** (`localStorage`, kunci `cbt_antrean_kirim`), lalu dikirim dengan batas waktu 20 detik. Antrean dihapus hanya setelah server mengonfirmasi (`success`, atau "sudah pernah mengirimkan" yang berarti sudah tercatat; server menolak kiriman ganda sehingga aman diulang). Bila gagal (sinyal putus, server lambat, atau error), layar selesai menampilkan **"Jawaban belum terkirim"** (bukan lagi "berhasil") dengan tombol **Kirim Ulang Sekarang**, dan sistem mencoba ulang otomatis dengan jeda 5, 10, 20, 40, lalu 60 detik, serta langsung saat koneksi kembali. Bila halaman ditutup lalu dibuka lagi, sisa antrean dikirim otomatis dan banner kuning di lobby menunjukkan jumlahnya. Isi data yang dikirim tidak berubah dari sebelumnya.

### 3. Bagi Guru Pembuat Soal — [guru.html](guru.html)
- **Impor Banyak Soal (Bulk Import):** salin soal dari Word/Google Docs lalu tempel. *Smart parser* mengenali susunan opsi (vertikal, 2x2, atau 4 opsi sebaris), nomor soal, kunci jawaban (PG Biasa / PG Kompleks / Menjodohkan), skor per butir, dan menampilkan pratinjau sebelum dimasukkan. Mendukung juga impor kode/berkas JSON bank soal (contoh: `sample-soal.json`).
- **Editor Soal Lengkap:** PG Biasa, PG Kompleks, Menjodohkan, dan Esai.
- **Skor/Bobot per Soal & per Baris Kisi** (default 4 poin).
- **Dukungan Gambar:** `Ctrl + V` untuk rumus/gambar di soal atau opsi, posisi gambar atas/bawah teks soal.
- **Catatan alur cloud:** `guru.html` menyimpan hasil kerja ke `localStorage` browser yang sama dengan admin. `guru.html` **tidak mengirim langsung ke cloud**; setelah guru menyimpan/menerbitkan soal, Admin TU menekan **Sinkron Cloud** di `admin.html`. Bila guru bekerja di perangkat lain, ekspor soal sebagai JSON lalu impor di perangkat Admin.

---

## 🔒 Kunci Perangkat & Alihkan Nilai

### Cara kerja kunci perangkat (server + HP)
Ikatan peserta ↔ perangkat disimpan **di server** (database cloud: `activeSessions` dan `activeDevices`) **dan** di `localStorage` HP. Pengecekan dilakukan saat murid memasukkan nomor peserta (`cek_status_peserta`) dan saat menekan **Mulai** (`claim_session`). Urutan penolakan di server (`Code.gs`):

1. **Perangkat sudah terikat peserta lain** (`device_locked`): HP dikenali dari dua sinyal, yaitu **ID acak per-browser** (`device_id`, disimpan di `localStorage` + cookie) dan **sidik jari perangkat** (`hw_id`: layar, GPU/WebGL, kanvas, dll.). Ikatan disimpan per pasangan `(hw_id, device_id)` sehingga HP bermodel sama tidak saling menimpa:
   - **Browser yang sama persis** (device_id sama) mencoba nomor peserta lain → **ditolak keras**. Ini kasus pelaku yang mengganti nomor.
   - **HP sama (hw_id sama) tetapi browser berbeda** dan nomornya milik peserta lain → kasus **ambigu** (HP kembar bermodel sama, atau data browser dibersihkan/mode samaran). Penanganannya diatur saklar **Toleransi HP Bermodel Sama** di `admin.html` (tab Data Siswa):
     - **Nonaktif (default, lebih ketat):** muncul layar *"Perangkat perlu diverifikasi pengawas"*; pengawas memasukkan PIN sekali. Ikatan peserta lain tidak dihapus.
     - **Aktif:** HP kembar langsung diizinkan. Gunakan bila banyak murid memakai HP yang sama persis.
   - Peserta yang kembali ke HP-nya sendiri (termasuk setelah data browser dibersihkan) selalu diizinkan.
2. **Nomor didiskualifikasi** atau **sudah mengumpulkan** menurut status sesi di cloud (`blocked`).
3. **Nomor sudah ada di sheet nilai** mapel tersebut (`blocked`), sebagai sumber paling andal.
4. **Nomor sedang aktif di perangkat lain** (`session_in_use`): saat peserta menekan **Mulai Mengerjakan**, server mencatat nomor itu sebagai **sedang aktif** pada perangkat tersebut (per ujian). Setelah itu, perangkat lain yang mencoba memakai nomor yang sama ditolak, baik saat mengetik nomor maupun saat menekan Mulai. Pengecekan dan pencatatan berjalan di bawah kunci server sehingga dua HP yang menekan Mulai bersamaan tidak bisa sama-sama lolos.
   - **Browser yang sama:** diizinkan (peserta masuk kembali di HP-nya).
   - **HP bermodel sama atau data browser dibersihkan** (hw_id sama, browser berbeda): mengikuti saklar **Toleransi HP Bermodel Sama**. Nonaktif (default): ditolak dengan pesan agar meminta Pengawas/Admin membuka kunci peserta. Aktif: diizinkan, artinya perlindungan nomor aktif terhadap HP kembar ikut longgar.
   - **HP lain model:** ditolak.
   - **Batasan:** pencatatan berlaku **per ujian** (nomor yang aktif di Matematika tidak menghalangi nomor itu dipakai di perangkat lain untuk IPA), dan tidak ada pelepasan otomatis bila HP peserta rusak: gunakan **Buka Kunci / Reset Murid Ini** di admin atau buka kunci pengawas. Parameter `override` dikirim oleh HP dan PIN pengawas diverifikasi di HP, sehingga murid yang memanipulasi permintaan dapat melewati pemeriksaan ini (lihat Catatan Keamanan).

Bila server tidak terjangkau (offline), pengecekan dilewati dan HP memakai kunci lokal.

### Skenario Alihkan Nilai (telah diuji berhasil di GitHub Pages)
1. Pelaku mengerjakan ujian di HP-nya memakai nomor peserta **korban**. Nilai tercatat di Google Sheets atas nomor korban, dan HP pelaku terikat ke nomor korban.
2. Admin TU membuka **Data Peserta Ujian**, memilih nomor korban, lalu **Alihkan Nilai** ke nomor **pelaku** yang sebenarnya.
3. Server memindahkan baris nilai di sheet, membebaskan nomor korban, dan **mengalihkan ikatan sesi serta perangkat dari nomor korban ke nomor pelaku**. Server juga mencatat `lastTransfer` dan menaikkan `statusSesiRev`.
4. Hasilnya: korban dapat mengerjakan ulang dengan nomornya sendiri, sedangkan HP pelaku tetap terkunci ke nomor pelaku dan tidak dapat dipakai masuk dengan nomor peserta lain. HP lain menerima perubahan ini lewat penarikan data cloud (± 15 detik) atau saat dicek server.

### Buka kunci
- **Pengawas di HP:** tombol **Buka Kunci Pengawas** + PIN Pengawas. Setelah PIN benar, HP memanggil `proctor_unlock_device` untuk menghapus ikatan perangkat itu di server.
- **Admin TU:** **Reset Kunci Perangkat HP** (tab Data Siswa) atau **Reset Kunci Perangkat HP Saja** (tab *Google Sheets & Backup Database*), tanpa menghapus nilai, atau **Reset Seluruh Sesi Peserta** (menghapus seluruh `activeSessions`/`activeDevices` dan status sesi).

---

## 🔐 Catatan Keamanan & Operasional

- **PIN Pengawas** (default `32OKU`) sebaiknya **diganti** di `admin.html` sebelum ujian. Perlu diketahui:
  - Hanya PIN yang diatur sekolah yang diterima di HP (PIN cadangan `32OKU`/`ADMIN32` yang dulu tertanam di `index.html` sudah dihapus). Jika admin belum mengisi PIN, nilai bawaan `32OKU` yang berlaku.
  - PIN **ikut terkirim ke HP murid** dalam data publik (`get_public_db`) dan **diverifikasi di HP, bukan di server**. Endpoint `proctor_unlock_device` di `Code.gs` sendiri tidak meminta PIN/sandi, sehingga orang yang tahu URL Web App dan parameter-nya secara teknis dapat membuka ikatan perangkat. Jangan menyebarkan URL Web App di luar kebutuhan, dan tetap andalkan pengawasan langsung.
- **Sidik jari perangkat bukan ID unik mutlak.** Browser tidak dapat membaca IMEI/serial HP, jadi HP bermodel sama bisa memiliki `hw_id` yang sama. Itu sebabnya ikatan juga memakai ID acak per-browser, dan kasus ambigu ditangani lewat verifikasi pengawas atau toleransi (lihat "Kunci Perangkat & Alihkan Nilai"). Konsekuensi yang tidak bisa dihilangkan sepenuhnya: murid yang sengaja memakai **mode samaran atau menghapus seluruh data situs** pada HP yang sama akan dianggap kasus ambigu, sehingga bila toleransi diaktifkan ia bisa lolos. Pada mode default (verifikasi pengawas), pengawas dapat menolaknya setelah melihat nama peserta yang tercatat di layar.
- **Pengiriman jawaban saat offline.** Jawaban yang gagal terkirim disimpan di antrean pada HP peserta dan dikirim ulang otomatis **selama halaman portal terbuka** (atau saat dibuka lagi). Tidak ada pengiriman latar belakang: bila peserta menutup browser dan tidak membuka portal lagi, atau menghapus data browser/memakai mode samaran, jawaban di antrean tidak akan sampai. (Catatan untuk admin: teks yang tampil ke peserta sengaja tidak menyebut penghapusan data browser.) Minta peserta yang melihat peringatan *"Jawaban belum terkirim"* tetap di halaman sampai berubah hijau atau membuka portal lagi saat sinyal baik, dan tetap cocokkan daftar peserta di Google Sheets dengan daftar hadir setelah ujian. Perintah **Reset Seluruh Sesi Peserta** tidak menghapus antrean di HP.
- **Anti-curang** berbasis deteksi browser (pindah tab/hilang fokus) dan tidak bisa mencegah kecurangan di luar perangkat (mis. membuka buku atau memakai HP lain).
- **Sandi admin** dikirim ke Apps Script lewat HTTPS untuk diverifikasi di server. Gunakan sandi yang kuat dan unik, dan jangan membagikan URL admin kepada murid.
- URL Web App di `config.js` bersifat publik (tertanam di frontend). Perlindungan data bergantung pada pemeriksaan sesi admin di `Code.gs`, bukan kerahasiaan URL.
- **Kuota & batas Google:** Apps Script memiliki kuota harian dan batas eksekusi bersamaan. Skrip memakai `LockService` (maks. tunggu 30 detik) agar pengiriman serentak tidak bertabrakan. Untuk ujian dengan banyak murid mengumpulkan di waktu yang sama, lakukan **uji beban/gladi bersih** terlebih dahulu.

---

## 🚀 Cara Menjalankan Uji Coba

> Gunakan alamat GitHub Pages (atau hosting statis/`localhost`) untuk uji coba. Membuka berkas langsung lewat `file://` dapat membuat Service Worker dan sebagian fitur tidak berfungsi, dan `localStorage` tidak dibagi antar-alamat berbeda. Jika backend belum dipasang, aplikasi tetap bisa dicoba secara lokal (tanpa sinkron cloud & tanpa rekap ke Sheets).

> **Tentang tombol "Tambah Data Contoh":** tombol ini hanya **menambahkan** paket soal dan siswa contoh; data yang sudah ada **tidak dihapus atau diganti** (soal, siswa, jadwal, PIN, dan pengaturan tetap). Paket yang mata pelajaran + kelasnya sudah ada, atau nomor peserta yang sudah terdaftar, dilewati. Jika database sudah berisi data, paket contoh masuk berstatus **DITUTUP**, dan siswa contoh ditanyakan terpisah. Karena sinkron otomatis aktif, hasilnya ikut terkirim ke Cloud, jadi **jangan dipakai di database ujian sungguhan** kecuali memang perlu, dan hapus data contoh sebelum hari ujian. Pada browser yang masih kosong, admin kini mulai dari database kosong (tidak lagi memuat data contoh otomatis), dan sinkron otomatis tidak mengirim database yang benar-benar kosong ke Cloud.

1. Buka **admin.html**, buat sandi admin, lalu klik **"Tambah Data Contoh"** (pada database kosong, paket contoh langsung berstatus seperti di bawah; bila sudah ada data, buka paketnya dulu lewat tombol Buka/Tutup):
   - Paket soal contoh: **Matematika (Kelas VII)**, **IPA (Kelas VII)**, **B. Indonesia (Kelas VII)**, **Matematika (Kelas VIII)**.
   - Murid contoh: Kelas VII A (Ahmad Fauzi `01-001`, Aisyah Putri Rahma `01-002`, dst.), Kelas VII B (Fajar Hidayat `02-001`, Gita Permata `02-002`), Kelas VIII B (Hendra Wijaya `03-001`).
   - Tekan **Sinkron Cloud** agar data contoh tampil di HP/tab murid.
   - Buka tab **"Data Peserta Ujian (Siswa)"**: perhatikan saklar **Whitelist** (default aktif), aksi **Buka Kunci / Reset Murid Ini**, dan **Alihkan Nilai**.
2. Buka **index.html** di tab/HP lain (simulasi siswa):
   - **Kelas VII A:** pilih kelas VII A → paket **Matematika (Kelas VII)** tampil → **Masuk Ujian Sekarang** → nomor `01-001` → nama **Ahmad Fauzi** muncul → token `MTK-7` → centang pernyataan → mulai. Header ujian menampilkan **`Ahmad Fauzi • VII A (01-001)`**.
   - **Kelas VII B:** paket yang sama tetap muncul; nomor `02-001` → **Fajar Hidayat** (VII B). Di lembar ujian dan Google Sheets kelas tercatat **VII B**.
   - **Anti-Salah Jenjang:** nomor `03-001` (Hendra, VIII B) ditolak pada ujian Kelas VII.
   - **Penguncian Perangkat:** setelah `01-001` selesai di sebuah HP, memasukkan nomor lain (`01-002`) pada HP yang sama ditolak: *"PERANGKAT SUDAH TERIKAT PESERTA LAIN"*.
     - **Buka kunci oleh pengawas:** klik **"Buka Kunci Pengawas"** di HP lalu masukkan PIN Pengawas (default `32OKU`). Token ujian sengaja tidak bisa dipakai untuk membuka kunci.
     - **Buka kunci oleh Admin TU:** tombol **"Reset Kunci Perangkat HP"** (tab Data Siswa) atau **"Reset Kunci Perangkat HP Saja"** (tab *Google Sheets & Backup Database*) di `admin.html`.
3. Cek spreadsheet: sheet baru per mata pelajaran muncul otomatis berisi nilai murid yang sudah mengumpulkan.
4. Sebelum hari ujian sebenarnya, gunakan **Reset Seluruh Sesi Peserta** di `admin.html` untuk membersihkan status simulasi (sesi, pelanggaran, diskualifikasi, kunci perangkat). Hapus juga baris uji coba di sheet nilai agar tidak terbaca sebagai "sudah mengumpulkan".

---

## 🛠️ Pemecahan Masalah

| Gejala | Kemungkinan penyebab & solusi |
|---|---|
| HP murid tidak menerima soal / "Database Cloud belum diisi" | URL Apps Script belum terpasang (`config.js` / link `?gas=`), atau Admin belum menekan **Sinkron Cloud**. Cek juga akses Web App sudah **Anyone**. |
| Ujian muncul tetapi soal kosong / terkunci | Status ujian masih **DITUTUP**. Ubah ke **DIBUKA** lalu Sinkron Cloud. |
| Perubahan kode/`config.js` tidak muncul di HP murid | Cache Service Worker. Naikkan `CACHE_NAME` di `sw.js`, lalu muat ulang (atau hapus data situs di HP). |
| Perubahan `Code.gs` tidak berlaku | Buat **versi baru** pada penerapan Web App (Terapkan → Kelola penerapan → Edit → Versi baru). |
| Admin "sesi tidak valid / kedaluwarsa" | Sesi server berlaku 6 jam, sandi berubah, atau admin login dari perangkat lain (hanya satu sesi admin aktif; yang login terakhir yang berlaku). Kunci lalu login ulang di perangkat ini. |
| Admin terkunci 5 menit | 5x salah sandi. Tunggu hitung mundur selesai. |
| Soal yang diedit di guru tidak muncul di HP murid | Belum **Sinkron Cloud** di `admin.html`, atau guru memakai browser/alamat berbeda dari admin sehingga `localStorage` tidak sama. |
| Soal ujian yang DITUTUP tampil "0 Soal" di komputer admin | Penyebab lama: `index.html` menimpa `cbt_master_sekolah` dengan salinan murid yang sudah dipangkas. Sudah diperbaiki (kunci dipisah). Untuk memulihkan data yang terlanjur kosong: di `admin.html` tekan **Tarik Data dari Cloud** (soal di cloud tetap aman berkat anti-timpa), lalu muat ulang HP/tab murid. Di HP murid, ujian yang ditutup memang menampilkan "Soal disembunyikan". |
| Murid melihat "Perangkat perlu diverifikasi pengawas" | HP bermodel sama dengan HP peserta lain (atau data browser dibersihkan). Pengawas memverifikasi lewat PIN, atau Admin mengaktifkan **Toleransi HP Bermodel Sama** bila banyak HP kembar. |
| Murid ditolak: "perangkat sudah terikat dengan peserta lain" | Browser/HP yang sama persis sudah terikat nomor lain. Bila memang HP pinjaman/shift 2, buka kunci lewat PIN Pengawas atau **Reset Kunci Perangkat HP** di admin. |
| Murid ditolak: "nomor peserta sedang aktif di perangkat lain" | Nomor itu sudah diklaim di HP lain (HP rusak/ganti HP). Pengawas membuka kunci, atau Admin memakai **Buka Kunci / Reset Murid Ini**. |
| Layar selesai/banner menampilkan "Jawaban belum terkirim" | Server tidak terjangkau atau lambat. Peserta tetap di halaman dan tekan **Kirim Ulang Sekarang** saat sinyal baik. Jika status tetap kuning padahal barisnya sudah ada di Google Sheets, kemungkinan balasan server tidak terbaca browser; baris tersebut aman dan tidak akan terduplikasi. |
| Nilai murid ganda / ditolak "sudah pernah mengirimkan jawaban" | Nomor peserta tersebut sudah ada di sheet mapel itu. Hapus baris lama di sheet (dan Reset Murid Ini di admin) jika memang perlu mengulang. |
| Sinkron gagal pada data sangat besar | Gambar jadwal/soal terlalu besar. Kecilkan ukuran gambar. |

---
