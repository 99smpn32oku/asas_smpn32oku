# Panduan Pengaturan Google Sheets & Google Apps Script (3 Menit)

Ikuti langkah mudah berikut untuk menghubungkan aplikasi ujian ke Google Spreadsheet Anda:

---

### Langkah 1: Buat Google Spreadsheet Baru
1. Buka [Google Drive](https://drive.google.com) Anda.
2. Klik tombol **+ Baru (+ New)** di kiri atas $\rightarrow$ pilih **Google Spreadsheet**.
3. Beri nama file spreadsheet Anda, misalnya: `Rekap Nilai Ujian SMP 2026`.
*(Catatan: Anda tidak perlu membuat judul kolom manual, script akan otomatis membuatnya sendiri)*.

---

### Langkah 2: Pasang Kode Script
1. Di menu atas Google Spreadsheet, klik **Ekstensi (Extensions)** $\rightarrow$ pilih **Apps Script**.
2. Jendela editor script akan terbuka.
3. Hapus semua tulisan bawaan yang ada di editor tersebut.
4. Buka file `Code.gs` yang ada di folder ini, salin (**Copy**) semua kodenya, lalu tempelkan (**Paste**) ke editor Apps Script.
5. Klik ikon **Simpan** (ikon disket) atau tekan `Ctrl + S`.

---

### Langkah 3: Publikasikan Script sebagai Web App (URL Endpoint)
1. Di pojok kanan atas Apps Script, klik tombol biru **Terapkan (Deploy)** $\rightarrow$ pilih **Penerapan Baru (New deployment)**.
2. Klik ikon gerigi (roda gigi) di samping *Pilih jenis* $\rightarrow$ pilih **Aplikasi Web (Web app)**.
3. Atur pengaturannya sebagai berikut:
   - **Keterangan (Description):** `CBT Web App v1`
   - **Jalankan sebagai (Execute as):** `Saya (email Anda)`
   - **Yang memiliki akses (Who has access):** **`Siapa saja (Anyone)`** *(PENTING: Jangan pilih 'Hanya saya' agar HP murid bisa mengirim jawaban tanpa harus login email)*.
4. Klik tombol **Terapkan (Deploy)**.
5. Jika muncul jendela izin:
   - Klik **Tinjau Izin (Review Permissions)**.
   - Pilih akun Google Anda.
   - Klik **Lanjutan (Advanced)** di bawah.
   - Klik **Buka... (tidak aman) / Go to ... (unsafe)**.
   - Klik **Izinkan (Allow)**.
6. Salin **URL Aplikasi Web (Web App URL)** yang berawalan `https://script.google.com/macros/s/.../exec`.

---

### Selesai!
URL yang Anda salin tersebut adalah **Webhook URL**. 
Tinggal masukkan URL tersebut ke **Portal Guru** saat membuat ujian, dan semua jawaban murid akan otomatis masuk ke spreadsheet ini secara teratur per mata pelajaran!

---

### Memperbarui Code.gs (setelah ada versi baru)
1. Buka Apps Script, hapus isi lama, tempel `Code.gs` terbaru, simpan.
2. Klik **Terapkan (Deploy) → Kelola penerapan (Manage deployments)**.
3. Klik ikon pensil pada penerapan yang ada → **Versi: Versi baru (New version)** → **Terapkan**.
4. URL `/exec` **tidak berubah**, jadi tidak perlu mengubah `config.js`.

Sheet tersembunyi yang dibuat otomatis oleh script (jangan dihapus saat ujian berlangsung):
`__CBT_CLOUD_DB__` (soal & jadwal), `__CBT_STATUS__` (status pengerjaan), `__CBT_ARSIP__` (arsip nilai yang di-reset/dihapus).
