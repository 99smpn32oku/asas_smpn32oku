/**
 * =========================================================================
 * GOOGLE APPS SCRIPT: BACKEND CBT SMP ONLINE
 * Menerima jawaban ujian dari aplikasi murid dan menyimpannya ke Spreadsheet
 * =========================================================================
 */

function hashSha256Hex_(text) {
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  return digest.map(function(b) {
    var v = (b < 0) ? b + 256 : b;
    return ("0" + v.toString(16)).slice(-2);
  }).join("");
}

function handleAdminAuthAction_(data) {
  var props = PropertiesService.getScriptProperties();
  var authRaw = props.getProperty("CBT_ADMIN_AUTH_JSON");
  var auth = authRaw ? JSON.parse(authRaw) : null;
  var lockRaw = props.getProperty("CBT_ADMIN_LOCKOUT");
  var lockState = lockRaw ? JSON.parse(lockRaw) : { count: 0, lockedUntil: 0 };
  var now = Date.now();

  if (data.action === "admin_auth_status") {
    return ContentService.createTextOutput(JSON.stringify({
      status: "success",
      configured: Boolean(auth && auth.hash && auth.salt)
    })).setMimeType(ContentService.MimeType.JSON);
  }

  if (data.action === "admin_setup_password") {
    if (auth && auth.hash) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "error",
        message: "Sandi Admin sudah pernah diatur di server. Gunakan menu Ubah Sandi."
      })).setMimeType(ContentService.MimeType.JSON);
    }
    var newPass = String(data.password || "");
    if (newPass.length < 6) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "error",
        message: "Sandi minimal 6 karakter."
      })).setMimeType(ContentService.MimeType.JSON);
    }
    var salt = Utilities.getUuid();
    var hash = hashSha256Hex_(salt + ":" + newPass);
    props.setProperty("CBT_ADMIN_AUTH_JSON", JSON.stringify({ salt: salt, hash: hash }));
    props.deleteProperty("CBT_ADMIN_LOCKOUT");
    return ContentService.createTextOutput(JSON.stringify({
      status: "success",
      message: "Sandi Admin berhasil disimpan aman di server Google Apps Script."
    })).setMimeType(ContentService.MimeType.JSON);
  }

  if (data.action === "admin_verify_password") {
    if (!auth || !auth.hash) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "not_configured",
        message: "Sandi server belum diatur."
      })).setMimeType(ContentService.MimeType.JSON);
    }
    if (lockState.lockedUntil && now < lockState.lockedUntil) {
      var sisaDetik = Math.ceil((lockState.lockedUntil - now) / 1000);
      return ContentService.createTextOutput(JSON.stringify({
        status: "locked",
        remainingSeconds: sisaDetik,
        message: "Terlalu banyak percobaan salah. Coba lagi dalam " + sisaDetik + " detik."
      })).setMimeType(ContentService.MimeType.JSON);
    }

    var attemptHash = hashSha256Hex_(auth.salt + ":" + String(data.password || ""));
    if (attemptHash === auth.hash) {
      props.deleteProperty("CBT_ADMIN_LOCKOUT");
      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        message: "Verifikasi server berhasil."
      })).setMimeType(ContentService.MimeType.JSON);
    } else {
      var nextCount = (lockState.lockedUntil && now >= lockState.lockedUntil) ? 1 : (lockState.count || 0) + 1;
      var lockedUntil = (nextCount >= 5) ? (now + 5 * 60 * 1000) : 0;
      props.setProperty("CBT_ADMIN_LOCKOUT", JSON.stringify({ count: nextCount, lockedUntil: lockedUntil }));
      return ContentService.createTextOutput(JSON.stringify({
        status: lockedUntil ? "locked" : "error",
        remainingSeconds: lockedUntil ? 300 : 0,
        attemptsLeft: Math.max(0, 5 - nextCount),
        message: lockedUntil ? "5x salah! Akses server dikunci 5 menit." : "Sandi Admin salah! Sisa percobaan: " + Math.max(0, 5 - nextCount)
      })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  if (data.action === "admin_change_password") {
    if (auth && auth.hash) {
      var oldHash = hashSha256Hex_(auth.salt + ":" + String(data.oldPassword || ""));
      if (oldHash !== auth.hash) {
        return ContentService.createTextOutput(JSON.stringify({
          status: "error",
          message: "Sandi lama tidak cocok di server!"
        })).setMimeType(ContentService.MimeType.JSON);
      }
    }
    var updatedPass = String(data.newPassword || "");
    if (updatedPass.length < 6) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "error",
        message: "Sandi baru minimal 6 karakter."
      })).setMimeType(ContentService.MimeType.JSON);
    }
    var newSalt = Utilities.getUuid();
    var newHash = hashSha256Hex_(newSalt + ":" + updatedPass);
    props.setProperty("CBT_ADMIN_AUTH_JSON", JSON.stringify({ salt: newSalt, hash: newHash }));
    props.deleteProperty("CBT_ADMIN_LOCKOUT");
    return ContentService.createTextOutput(JSON.stringify({
      status: "success",
      message: "Sandi Admin di server berhasil diperbarui!"
    })).setMimeType(ContentService.MimeType.JSON);
  }

  return null;
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  // Kunci eksekusi selama maksimal 30 detik untuk mencegah tabrakan data jika murid submit bersamaan
  lock.tryLock(30000);

  try {
    var rawData = e.postData.contents;
    var data = JSON.parse(rawData);

    // Tangani aksi autentikasi Admin TU terlebih dahulu (disimpan di ScriptProperties, tidak terlihat di HTML)
    if (data && data.action && String(data.action).indexOf("admin_") === 0) {
      var authResponse = handleAdminAuthAction_(data);
      if (authResponse) return authResponse;
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheetName = (data.mapel || "Ujian_Umum").trim();
    var sheet = ss.getSheetByName(sheetName);

    // Jika sheet untuk mata pelajaran ini belum ada, buat sheet baru dan isi header
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
      
      // Susun Judul Kolom (Headers)
      var headers = [
        "Waktu Kumpul",
        "No. Peserta",
        "Nama Murid",
        "Kelas",
        "Nilai Objektif (Skala 100)",
        "Nilai Esai (Diisi Guru)",
        "Total Nilai",
        "Poin Objektif Benar",
        "Total Soal Objektif",
        "Status Kecurangan",
        "Jawaban Soal Esai"
      ];

      // Tambahkan kolom untuk masing-masing rincian jawaban soal
      if (data.rincian_jawaban && data.rincian_jawaban.length > 0) {
        for (var i = 0; i < data.rincian_jawaban.length; i++) {
          var itemRincian = data.rincian_jawaban[i];
          var labelHeader = itemRincian.label || ("No." + (i + 1));
          headers.push(labelHeader + " (Kunci: " + (itemRincian.kunci || "-") + ")");
        }
      }

      sheet.appendRow(headers);

      // Format header agar rapi (Warna biru, teks tebal, freeze baris 1)
      var headerRange = sheet.getRange(1, 1, 1, headers.length);
      headerRange.setBackground("#1e40af");
      headerRange.setFontColor("#ffffff");
      headerRange.setFontWeight("bold");
      headerRange.setHorizontalAlignment("center");
      sheet.setFrozenRows(1);
    }

    // Cek apakah No. Peserta ini sudah pernah submit sebelumnya (Pencegahan submit ganda)
    var lastRow = sheet.getLastRow();
    var nomorId = String(data.no_peserta || data.nisn || "").trim();
    if (lastRow > 1 && nomorId) {
      var pesertaColumnValues = sheet.getRange(2, 2, lastRow - 1, 1).getValues();
      for (var r = 0; r < pesertaColumnValues.length; r++) {
        if (String(pesertaColumnValues[r][0]).trim() === nomorId) {
          return ContentService.createTextOutput(JSON.stringify({
            status: "error",
            message: "No. Peserta (" + nomorId + ") sudah pernah mengirimkan jawaban untuk ujian ini!"
          })).setMimeType(ContentService.MimeType.JSON);
        }
      }
    }

    // Siapkan baris data baru
    var targetRow = sheet.getLastRow() + 1;
    var formulaTotalNilai = "=E" + targetRow + "+F" + targetRow; // Rumus: Nilai PG + Nilai Esai

    var rowData = [
      new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }),
      "'" + String(data.no_peserta || data.nisn || ""), // Tambah petik agar format angka No. Peserta tidak berubah
      data.nama || "",
      data.kelas || "",
      Number(data.nilai_pg || 0),
      "", // Kolom Nilai Esai sengaja dikosongkan untuk diisi guru nanti
      formulaTotalNilai,
      Number(data.benar_pg || 0),
      Number(data.total_soal_pg || 0),
      data.status_kecurangan || "Aman (0 Pelanggaran)",
      data.jawaban_esai || "(Tidak dijawab)"
    ];

    // Tambahkan jawaban murid untuk tiap nomor
    if (data.rincian_jawaban && data.rincian_jawaban.length > 0) {
      for (var j = 0; j < data.rincian_jawaban.length; j++) {
        var jwb = data.rincian_jawaban[j];
        var simbolBenar = jwb.is_benar ? " [✓]" : " [✗]";
        rowData.push((jwb.jawaban_murid || "-") + simbolBenar);
      }
    }

    // Tulis baris baru ke spreadsheet
    sheet.appendRow(rowData);

    // Auto-fit kolom agar pas dibaca
    sheet.autoResizeColumns(1, 11);

    return ContentService.createTextOutput(JSON.stringify({
      status: "success",
      message: "Jawaban berhasil disimpan ke Google Sheets!",
      data: {
        nama: data.nama,
        nilai_pg: data.nilai_pg,
        benar: data.benar_pg,
        total_soal: data.total_soal_pg
      }
    })).setMimeType(ContentService.MimeType.JSON);

  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify({
      status: "error",
      message: "Terjadi kesalahan di server: " + error.toString()
    })).setMimeType(ContentService.MimeType.JSON);

  } finally {
    lock.releaseLock();
  }
}

// Endpoint GET untuk mengecek apakah Webhook aktif
function doGet(e) {
  return ContentService.createTextOutput(JSON.stringify({
    status: "active",
    message: "Google Apps Script CBT SMP siap digunakan!",
    timestamp: new Date().toISOString()
  })).setMimeType(ContentService.MimeType.JSON);
}
