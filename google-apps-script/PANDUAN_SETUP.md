# Panduan Pengaturan Backend Google Apps Script (± 5 Menit)

Backend ini menerima jawaban murid ke Google Sheets, menyimpan database ujian untuk sinkron ke HP murid, dan memverifikasi sandi Admin TU.

---

### Langkah 1: Buat Google Spreadsheet Baru
1. Buka [Google Drive](https://drive.google.com) → **+ Baru** → **Google Spreadsheet**.
2. Beri nama, misalnya `Rekap Nilai Ujian SMP 2026`.
*(Judul kolom dan sheet per mata pelajaran dibuat otomatis oleh script.)*

---

### Langkah 2: Pasang Kode Script
1. Di spreadsheet tersebut, klik **Ekstensi** → **Apps Script**. *(Script harus dibuat dari dalam spreadsheet agar `getActiveSpreadsheet()` bekerja.)*
2. Hapus semua kode bawaan.
3. Salin seluruh isi `Code.gs` dari folder ini, tempel ke editor, lalu **Simpan** (`Ctrl + S`).

---

### Langkah 3: Publikasikan sebagai Web App
1. Klik **Terapkan (Deploy)** → **Penerapan Baru (New deployment)**.
2. Klik ikon roda gigi → pilih **Aplikasi Web (Web app)**.
3. Atur:
   - **Jalankan sebagai (Execute as):** `Saya (email Anda)`
   - **Yang memiliki akses (Who has access):** **`Siapa saja (Anyone)`** — wajib, agar HP murid bisa mengakses tanpa login Google.
4. Klik **Terapkan**, lalu setujui izin: **Tinjau Izin** → pilih akun → **Lanjutan** → **Buka ... (tidak aman)** → **Izinkan**.
5. Salin **URL Aplikasi Web** (`https://script.google.com/macros/s/.../exec`).

---

### Langkah 4: Hubungkan ke Aplikasi
Pilih salah satu:

- **Disarankan:** tempel URL ke berkas `config.js` di repositori, lalu *commit* dan *push* ke GitHub Pages:
  ```js
  window.CBT_SCHOOL_CONFIG = {
    googleScriptUrl: "https://script.google.com/macros/s/XXXX/exec"
  };
  ```
- Atau isi kolom **Webhook URL Google Apps Script (Induk)** di tab **Google Sheets & Backup Database** pada `admin.html`, lalu bagikan **link portal murid auto-sync** (`index.html?gas=...`) yang tersedia di sana.

> Aplikasi **tidak lagi** meminta URL di Portal Guru. Pengaturan URL dilakukan sekali oleh Admin TU.

---

### Langkah 5: Buat Sandi Admin & Sinkron Pertama
> Gunakan **satu perangkat** untuk admin. Server hanya menyimpan satu sesi admin aktif; login di perangkat lain menggantikan sesi di perangkat sebelumnya.

1. Buka `admin.html`, buat sandi admin (minimal 6 karakter). Isi URL Apps Script agar sandi tersimpan juga di server.
2. Isi data soal/siswa/jadwal, lalu tekan **Sinkron Cloud**.
3. Soal yang statusnya **DIBUKA** akan tampil di HP murid dalam ± 15 detik.

---

### Saat `Code.gs` Diubah di Kemudian Hari
Menyimpan kode **tidak** memperbarui Web App yang sedang berjalan. Lakukan:
**Terapkan → Kelola penerapan → ikon pensil → Versi: Versi baru → Terapkan.**
URL `/exec` tetap sama bila mengedit penerapan yang ada. Jika membuat *penerapan baru*, URL berubah dan `config.js` harus diperbarui.

### Catatan
- Sheet tersembunyi `__CBT_CLOUD_DB__` berisi database ujian. **Jangan dihapus atau diedit manual.**
- Sheet rekap per mata pelajaran dibuat otomatis saat murid pertama mengumpulkan jawaban.
- Hapus baris uji coba di sheet rekap sebelum ujian sungguhan.

### Admin di Perangkat Baru atau Data Browser Terhapus
Data sandi lokal tersimpan per-browser, jadi layar **Buat Sandi** akan muncul lagi. **Jangan membuat sandi baru yang berbeda.** Isi **sandi admin yang sama** dengan yang sudah terdaftar di server, dan pastikan URL Apps Script terisi (otomatis dari `config.js`). Jika lupa sandi, hapus properti `CBT_ADMIN_AUTH_JSON` di Apps Script (**Project Settings → Script Properties**), lalu buat sandi baru.

### Catatan Operasional
- Data kerja guru/admin disimpan di `localStorage` browser, jadi `guru.html` dan `admin.html` harus dibuka di browser dan alamat yang sama. Setelah guru mengubah soal, Admin menekan **Sinkron Cloud**.
- Bila perlu memulihkan data yang kosong di komputer admin, tekan **Tarik Data dari Cloud** di `admin.html`.
- Jawaban yang gagal terkirim disimpan di HP peserta dan dikirim ulang otomatis selama halaman portal terbuka (layar selesai menampilkan status pengiriman). Bila peserta menutup browser sebelum terkirim, mintalah peserta membuka portal lagi dengan sinyal baik. Setelah ujian, cocokkan daftar peserta di Google Sheets dengan daftar hadir.

