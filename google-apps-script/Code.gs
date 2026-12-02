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

function buatSessionTokenAdmin_(props) {
  var token = Utilities.getUuid();
  var expiresAt = Date.now() + 6 * 60 * 60 * 1000; // Berlaku 6 jam
  props.setProperty("CBT_ADMIN_SESSION_JSON", JSON.stringify({ token: token, expiresAt: expiresAt }));
  return token;
}

function validasiAdminAkses_(props, data) {
  var sessRaw = props.getProperty("CBT_ADMIN_SESSION_JSON");
  if (sessRaw && data.sessionToken) {
    var sess = JSON.parse(sessRaw);
    if (sess && sess.token && sess.token === String(data.sessionToken) && Date.now() < sess.expiresAt) {
      return true;
    }
  }
  var authRaw = props.getProperty("CBT_ADMIN_AUTH_JSON");
  if (authRaw && data.password) {
    var auth = JSON.parse(authRaw);
    var attemptHash = hashSha256Hex_(auth.salt + ":" + String(data.password));
    if (attemptHash === auth.hash) return true;
  }
  return false;
}

var CLOUD_DB_SHEET_NAME_ = "__CBT_CLOUD_DB__";
var CLOUD_CHUNK_SIZE_ = 45000;

function bacaCloudDatabase_(props) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(CLOUD_DB_SHEET_NAME_);
    if (!sheet || sheet.getLastRow() === 0) return null;
    var values = sheet.getRange(1, 1, sheet.getLastRow(), 1).getValues();
    var joined = "";
    for (var i = 0; i < values.length; i++) {
      joined += String(values[i][0] || "");
    }
    if (!joined) return null;
    return JSON.parse(joined);
  } catch (e) {
    return null;
  }
}

function simpanCloudDatabase_(props, dbObj) {
  var jsonStr = JSON.stringify(dbObj);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(CLOUD_DB_SHEET_NAME_);
  if (!sheet) {
    sheet = ss.insertSheet(CLOUD_DB_SHEET_NAME_);
  }
  if (!sheet.isSheetHidden()) {
    sheet.hideSheet();
  }
  sheet.clearContents();

  var rows = [];
  for (var i = 0; i < jsonStr.length; i += CLOUD_CHUNK_SIZE_) {
    rows.push([jsonStr.substring(i, i + CLOUD_CHUNK_SIZE_)]);
  }
  if (rows.length > 0) {
    sheet.getRange(1, 1, rows.length, 1).setValues(rows);
  }
  return CLOUD_DB_SHEET_NAME_;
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
    var sessTokenSetup = buatSessionTokenAdmin_(props);
    return ContentService.createTextOutput(JSON.stringify({
      status: "success",
      sessionToken: sessTokenSetup,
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
      var sessToken = buatSessionTokenAdmin_(props);
      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        sessionToken: sessToken,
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
    var sessTokenChange = buatSessionTokenAdmin_(props);
    return ContentService.createTextOutput(JSON.stringify({
      status: "success",
      sessionToken: sessTokenChange,
      message: "Sandi Admin di server berhasil diperbarui!"
    })).setMimeType(ContentService.MimeType.JSON);
  }

  if (data.action === "admin_push_db") {
    if (!validasiAdminAkses_(props, data)) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "unauthorized",
        message: "Sesi admin tidak valid atau kedaluwarsa. Silakan kunci & login ulang."
      })).setMimeType(ContentService.MimeType.JSON);
    }
    if (!data.db || typeof data.db !== "object") {
      return ContentService.createTextOutput(JSON.stringify({
        status: "error",
        message: "Data database tidak valid."
      })).setMimeType(ContentService.MimeType.JSON);
    }
    var dbToSave = data.db;

    // Merge statusSesi agar submit murid yang baru masuk tidak tertimpa
    // oleh push Admin yang masih membawa statusSesi lama/kosong.
    // Jika Admin mengirim forceStatusSesi=true (saat Reset), maka ganti total.
    try {
      var forceReplaceStatus = (data.forceStatusSesi === true);
      var existingDb = bacaCloudDatabase_(props);

      if (!forceReplaceStatus && existingDb && existingDb.statusSesi && typeof existingDb.statusSesi === "object") {
        if (!dbToSave.statusSesi) dbToSave.statusSesi = {};
        var existingSesi = existingDb.statusSesi;
        var incomingSesi = dbToSave.statusSesi;
        Object.keys(existingSesi).forEach(function(ujianId) {
          if (!incomingSesi[ujianId]) {
            incomingSesi[ujianId] = existingSesi[ujianId];
          } else {
            // Gabungkan submitted & disqualified (union)
            var exSub = Array.isArray(existingSesi[ujianId].submitted) ? existingSesi[ujianId].submitted : [];
            var inSub = Array.isArray(incomingSesi[ujianId].submitted) ? incomingSesi[ujianId].submitted : [];
            var mergedSub = inSub.slice();
            exSub.forEach(function(n) {
              if (mergedSub.indexOf(n) === -1) mergedSub.push(n);
            });
            var exDisq = Array.isArray(existingSesi[ujianId].disqualified) ? existingSesi[ujianId].disqualified : [];
            var inDisq = Array.isArray(incomingSesi[ujianId].disqualified) ? incomingSesi[ujianId].disqualified : [];
            var mergedDisq = inDisq.slice();
            exDisq.forEach(function(n) {
              if (mergedDisq.indexOf(n) === -1) mergedDisq.push(n);
            });
            incomingSesi[ujianId].submitted = mergedSub;
            incomingSesi[ujianId].disqualified = mergedDisq;
          }
        });
      }
      // Jika forceReplaceStatus = true, biarkan statusSesi dari Admin apa adanya (bisa kosong setelah reset)
    } catch (mergeErr) {
      // Lanjutkan tanpa merge jika gagal
    }

    dbToSave.cloudUpdatedAt = new Date().toISOString();
    // Saat Reset / force status, naikkan revisi agar HP murid menimpa lokal
    if (forceReplaceStatus) {
      dbToSave.statusSesiRev = Date.now();
    }
    simpanCloudDatabase_(props, dbToSave);
    return ContentService.createTextOutput(JSON.stringify({
      status: "success",
      cloudUpdatedAt: dbToSave.cloudUpdatedAt,
      statusSesiRev: dbToSave.statusSesiRev || 0,
      message: "Database sekolah berhasil disinkronkan ke Cloud!"
    })).setMimeType(ContentService.MimeType.JSON);
  }

  if (data.action === "admin_pull_db") {
    if (!validasiAdminAkses_(props, data)) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "unauthorized",
        message: "Sesi admin tidak valid atau kedaluwarsa. Silakan login ulang."
      })).setMimeType(ContentService.MimeType.JSON);
    }
    var cloudDb = bacaCloudDatabase_(props);
    if (!cloudDb) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "empty",
        message: "Belum ada database tersimpan di Cloud."
      })).setMimeType(ContentService.MimeType.JSON);
    }
    return ContentService.createTextOutput(JSON.stringify({
      status: "success",
      db: cloudDb
    })).setMimeType(ContentService.MimeType.JSON);
  }

  // ============================================================
  // Ambil status pengerjaan langsung dari Google Sheets (sumber paling andal)
  // ============================================================
  if (data.action === "admin_get_submission_status") {
    if (!validasiAdminAkses_(props, data)) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "unauthorized",
        message: "Sesi admin tidak valid atau kedaluwarsa. Silakan login ulang."
      })).setMimeType(ContentService.MimeType.JSON);
    }

    try {
      var ss = SpreadsheetApp.getActiveSpreadsheet();
      var allSheets = ss.getSheets();
      var statusFromSheets = {}; // key = sheetName (mapel), value = { submitted: [] }

      for (var s = 0; s < allSheets.length; s++) {
        var sh = allSheets[s];
        var shName = sh.getName();
        // Lewati sheet sistem
        if (shName === "__CBT_CLOUD_DB__" || shName.indexOf("_") === 0) continue;

        var lastRow = sh.getLastRow();
        if (lastRow < 2) continue; // hanya header atau kosong

        // Kolom B = No. Peserta (index 2)
        var pesertaValues = sh.getRange(2, 2, lastRow - 1, 1).getValues();
        var submittedList = [];
        for (var r = 0; r < pesertaValues.length; r++) {
          var no = String(pesertaValues[r][0] || "").replace(/^'/, "").trim();
          if (no && submittedList.indexOf(no) === -1) {
            submittedList.push(no);
          }
        }
        if (submittedList.length > 0) {
          statusFromSheets[shName] = { submitted: submittedList };
        }
      }

      // Juga ambil statusSesi dari cloud (untuk diskualifikasi dll)
      var cloudDb2 = bacaCloudDatabase_(props);
      var statusSesiCloud = (cloudDb2 && cloudDb2.statusSesi) ? cloudDb2.statusSesi : {};

      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        statusFromSheets: statusFromSheets,
        statusSesi: statusSesiCloud,
        message: "Status pengerjaan berhasil diambil dari Google Sheets."
      })).setMimeType(ContentService.MimeType.JSON);
    } catch (errStatus) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "error",
        message: "Gagal membaca status dari Sheets: " + errStatus.toString()
      })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  // ============================================================
  // Alihkan nilai: pindahkan baris di Spreadsheet + update statusSesi
  // ============================================================
  if (data.action === "admin_alihkan_nilai") {
    if (!validasiAdminAkses_(props, data)) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "unauthorized",
        message: "Sesi admin tidak valid atau kedaluwarsa. Silakan login ulang."
      })).setMimeType(ContentService.MimeType.JSON);
    }

    var noSumber = String(data.no_sumber || "").trim().toUpperCase();
    var noTarget = String(data.no_target || "").trim().toUpperCase();
    var namaTarget = String(data.nama_target || "").trim();
    var kelasTarget = String(data.kelas_target || "").trim();
    var namaSheet = String(data.nama_sheet || data.mapel || "").trim();
    var ujianId = String(data.ujian_id || "").trim();

    if (!noSumber || !noTarget || !namaSheet) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "error",
        message: "Data tidak lengkap (no_sumber, no_target, nama_sheet wajib)."
      })).setMimeType(ContentService.MimeType.JSON);
    }
    if (noSumber === noTarget) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "error",
        message: "Nomor sumber dan target tidak boleh sama."
      })).setMimeType(ContentService.MimeType.JSON);
    }

    try {
      var ssAlih = SpreadsheetApp.getActiveSpreadsheet();
      var sheetAlih = ssAlih.getSheetByName(namaSheet);
      var foundRow = -1;
      var rangePeserta = null;
      var lastRowAlih = 0;

      // Fungsi bantu: cari nomor di satu sheet
      function cariBarisDiSheet_(sh, noCari) {
        var lr = sh.getLastRow();
        if (lr < 2) return -1;
        var vals = sh.getRange(2, 2, lr - 1, 1).getValues();
        for (var i = 0; i < vals.length; i++) {
          var cellNo = String(vals[i][0] || "").replace(/^'/, "").trim().toUpperCase();
          if (cellNo === noCari) return i + 2;
        }
        return -1;
      }

      // 1. Coba sheet dengan nama eksak
      if (sheetAlih) {
        foundRow = cariBarisDiSheet_(sheetAlih, noSumber);
        if (foundRow !== -1) {
          lastRowAlih = sheetAlih.getLastRow();
          rangePeserta = sheetAlih.getRange(2, 2, lastRowAlih - 1, 1).getValues();
        }
      }

      // 2. Jika tidak ketemu, cari di SEMUA sheet (kecuali sistem)
      if (foundRow === -1) {
        var allSh = ssAlih.getSheets();
        for (var si = 0; si < allSh.length; si++) {
          var shTry = allSh[si];
          var nm = shTry.getName();
          if (nm === "__CBT_CLOUD_DB__" || nm.indexOf("_") === 0) continue;
          var rowTry = cariBarisDiSheet_(shTry, noSumber);
          if (rowTry !== -1) {
            sheetAlih = shTry;
            foundRow = rowTry;
            lastRowAlih = sheetAlih.getLastRow();
            rangePeserta = sheetAlih.getRange(2, 2, lastRowAlih - 1, 1).getValues();
            namaSheet = nm; // update nama sheet yang benar
            break;
          }
        }
      }

      if (!sheetAlih || foundRow === -1) {
        return ContentService.createTextOutput(JSON.stringify({
          status: "error",
          message: "Nomor peserta sumber (" + noSumber + ") tidak ditemukan di sheet mana pun. Pastikan murid sudah mengumpulkan dan nilai sudah masuk Spreadsheet."
        })).setMimeType(ContentService.MimeType.JSON);
      }

      // Cek apakah target sudah punya baris (hindari dobel)
      for (var j = 0; j < rangePeserta.length; j++) {
        var cellNoT = String(rangePeserta[j][0] || "").replace(/^'/, "").trim().toUpperCase();
        if (cellNoT === noTarget) {
          return ContentService.createTextOutput(JSON.stringify({
            status: "error",
            message: "Nomor target (" + noTarget + ") sudah memiliki baris nilai di sheet '" + namaSheet + "'. Batalkan atau hapus dulu baris tersebut."
          })).setMimeType(ContentService.MimeType.JSON);
        }
      }

      // Update No. Peserta (kolom B), Nama (kolom C), Kelas (kolom D jika diisi)
      sheetAlih.getRange(foundRow, 2).setValue("'" + noTarget);
      if (namaTarget) {
        sheetAlih.getRange(foundRow, 3).setValue(namaTarget);
      }
      if (kelasTarget) {
        sheetAlih.getRange(foundRow, 4).setValue(kelasTarget);
      }

      // Update statusSesi di Cloud DB
      var cloudDbAlih = bacaCloudDatabase_(props);
      if (!cloudDbAlih) cloudDbAlih = {};
      if (!cloudDbAlih.statusSesi) cloudDbAlih.statusSesi = {};
      if (ujianId) {
        if (!cloudDbAlih.statusSesi[ujianId]) {
          cloudDbAlih.statusSesi[ujianId] = { submitted: [], disqualified: [] };
        }
        var sesiAlih = cloudDbAlih.statusSesi[ujianId];
        if (!Array.isArray(sesiAlih.submitted)) sesiAlih.submitted = [];
        if (!Array.isArray(sesiAlih.disqualified)) sesiAlih.disqualified = [];

        // Hapus sumber dari submitted & disqualified
        sesiAlih.submitted = sesiAlih.submitted.filter(function(n) {
          return String(n).toUpperCase() !== noSumber;
        });
        var sumberPernahDisq = sesiAlih.disqualified.some(function(n) {
          return String(n).toUpperCase() === noSumber;
        });
        sesiAlih.disqualified = sesiAlih.disqualified.filter(function(n) {
          return String(n).toUpperCase() !== noSumber;
        });

        // Masukkan target sebagai submitted (dan disqualified jika sumber sempat disq)
        if (sesiAlih.submitted.map(function(n) { return String(n).toUpperCase(); }).indexOf(noTarget) === -1) {
          sesiAlih.submitted.push(noTarget);
        }
        if (sumberPernahDisq && sesiAlih.disqualified.map(function(n) { return String(n).toUpperCase(); }).indexOf(noTarget) === -1) {
          sesiAlih.disqualified.push(noTarget);
        }
      }
      cloudDbAlih.cloudUpdatedAt = new Date().toISOString();
      // Naikkan revisi agar HP murid TIMPA lokal (Alihkan harus membebaskan korban)
      cloudDbAlih.statusSesiRev = Date.now();
      simpanCloudDatabase_(props, cloudDbAlih);

      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        message: "Nilai berhasil dialihkan dari " + noSumber + " ke " + noTarget + " di sheet '" + namaSheet + "'.",
        row: foundRow,
        statusSesi: cloudDbAlih.statusSesi || {},
        statusSesiRev: cloudDbAlih.statusSesiRev
      })).setMimeType(ContentService.MimeType.JSON);

    } catch (errAlih) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "error",
        message: "Gagal mengalihkan nilai: " + errAlih.toString()
      })).setMimeType(ContentService.MimeType.JSON);
    }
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

      // Tambahkan kolom untuk masing-masing rincian jawaban soal objektif
      if (data.rincian_jawaban && data.rincian_jawaban.length > 0) {
        for (var i = 0; i < data.rincian_jawaban.length; i++) {
          var itemRincian = data.rincian_jawaban[i];
          var labelHeader = itemRincian.label || ("No." + (i + 1));
          headers.push(labelHeader + " (Kunci: " + (itemRincian.kunci || "-") + ")");
        }
      }

      // Tambahkan kolom terpisah per soal esai jika ada lebih dari 1 soal esai
      if (data.daftar_jawaban_esai && data.daftar_jawaban_esai.length > 1) {
        for (var eIdx = 0; eIdx < data.daftar_jawaban_esai.length; eIdx++) {
          headers.push("Jawaban " + (data.daftar_jawaban_esai[eIdx].label || ("Esai " + (eIdx + 1))));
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

    // Tambahkan rincian jawaban per soal esai jika ada lebih dari 1 esai
    if (data.daftar_jawaban_esai && data.daftar_jawaban_esai.length > 1) {
      for (var ej = 0; ej < data.daftar_jawaban_esai.length; ej++) {
        rowData.push(data.daftar_jawaban_esai[ej].jawaban || "(Tidak dijawab)");
      }
    }

    // Tulis baris baru ke spreadsheet
    sheet.appendRow(rowData);

    // Auto-fit kolom agar pas dibaca
    sheet.autoResizeColumns(1, 11);

    // ============================================================
    // Update status sesi di Cloud DB agar Admin melihat real-time
    // ============================================================
    try {
      var ujianId = String(data.ujian_id || "").trim();
      var noPesertaSubmit = String(data.no_peserta || data.nisn || "").trim().toUpperCase();
      if (ujianId && noPesertaSubmit) {
        var props = PropertiesService.getScriptProperties();
        var cloudDb = bacaCloudDatabase_(props);
        if (!cloudDb) cloudDb = {};
        if (!cloudDb.statusSesi) cloudDb.statusSesi = {};
        if (!cloudDb.statusSesi[ujianId]) {
          cloudDb.statusSesi[ujianId] = { submitted: [], disqualified: [] };
        }
        var sesi = cloudDb.statusSesi[ujianId];
        if (!Array.isArray(sesi.submitted)) sesi.submitted = [];
        if (!Array.isArray(sesi.disqualified)) sesi.disqualified = [];

        // Tandai sebagai submitted (UPPERCASE agar konsisten)
        var sudahAda = sesi.submitted.some(function(n) { return String(n).toUpperCase() === noPesertaSubmit; });
        if (!sudahAda) {
          sesi.submitted.push(noPesertaSubmit);
        }

        // Jika diskualifikasi / auto-submit karena curang, catat juga
        var statusKecurangan = String(data.status_kecurangan || "");
        if (statusKecurangan.indexOf("DISKUALIFIKASI") !== -1 || statusKecurangan.indexOf("AUTO-SUBMIT") !== -1) {
          var sudahDisq = sesi.disqualified.some(function(n) { return String(n).toUpperCase() === noPesertaSubmit; });
          if (!sudahDisq) {
            sesi.disqualified.push(noPesertaSubmit);
          }
        }

        cloudDb.cloudUpdatedAt = new Date().toISOString();
        simpanCloudDatabase_(props, cloudDb);
      }
    } catch (statusErr) {
      // Jangan gagalkan penyimpanan nilai hanya karena update status gagal
      console.error("Gagal update statusSesi: " + statusErr.toString());
    }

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

// Endpoint GET untuk mengecek apakah Webhook aktif & mengambil database publik murid
function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action) : "";


  // Tandai submitted/disqualified dari HP murid (GET, andal lintas perangkat)
  if (action === "mark_status") {
    var propsM = PropertiesService.getScriptProperties();
    var ujianIdM = String((e.parameter.ujian_id || "")).trim();
    var noM = String((e.parameter.no || "")).trim().toUpperCase();
    var disqM = String((e.parameter.disq || "0")) === "1";
    if (!ujianIdM || !noM) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "error",
        message: "ujian_id dan no wajib"
      })).setMimeType(ContentService.MimeType.JSON);
    }
    try {
      var lockM = LockService.getScriptLock();
      lockM.tryLock(15000);
      try {
        var dbM = bacaCloudDatabase_(propsM);
        if (!dbM) dbM = {};
        if (!dbM.statusSesi) dbM.statusSesi = {};
        if (!dbM.statusSesi[ujianIdM]) {
          dbM.statusSesi[ujianIdM] = { submitted: [], disqualified: [] };
        }
        var sesiM = dbM.statusSesi[ujianIdM];
        if (!Array.isArray(sesiM.submitted)) sesiM.submitted = [];
        if (!Array.isArray(sesiM.disqualified)) sesiM.disqualified = [];
        var adaSub = sesiM.submitted.some(function(n) { return String(n).toUpperCase() === noM; });
        if (!adaSub) sesiM.submitted.push(noM);
        if (disqM) {
          var adaDisq = sesiM.disqualified.some(function(n) { return String(n).toUpperCase() === noM; });
          if (!adaDisq) sesiM.disqualified.push(noM);
        }
        dbM.cloudUpdatedAt = new Date().toISOString();
        simpanCloudDatabase_(propsM, dbM);
      } finally {
        lockM.releaseLock();
      }
      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        message: "Status dicatat"
      })).setMimeType(ContentService.MimeType.JSON);
    } catch (errM) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "error",
        message: String(errM)
      })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  if (action === "get_public_db") {
    var props = PropertiesService.getScriptProperties();
    var db = bacaCloudDatabase_(props);
    if (!db) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "empty",
        message: "Database Cloud belum diisi oleh Admin TU."
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // Filter keamanan: Sembunyikan soal, esai, dan token untuk ujian yang masih DITUTUP
    var safeDaftarUjian = (db.daftarUjian || []).map(function(u) {
      if (u.statusBuka === true) {
        return u;
      }
      return {
        id: u.id,
        mapel: u.mapel,
        kelas: u.kelas,
        durasi: u.durasi,
        token: "",
        statusBuka: false,
        acakSoal: u.acakSoal,
        aktifkanAntiCurang: u.aktifkanAntiCurang,
        tampilkanNilai: u.tampilkanNilai,
        tampilkanBobot: u.tampilkanBobot,
        daftarSoal: [],
        daftarEsai: [],
        soalEsai: null
      };
    });

    var publicDb = {
      jadwalGambar: db.jadwalGambar || "",
      tampilkanNilaiSiswa: db.tampilkanNilaiSiswa !== false,
      tampilkanBobotSoal: db.tampilkanBobotSoal !== false,
      wajibNomorTerdaftar: db.wajibNomorTerdaftar !== false,
      pinPengawas: db.pinPengawas || "32OKU",
      resetSessionTimestamp: db.resetSessionTimestamp || 0,
      cloudUpdatedAt: db.cloudUpdatedAt || "",
      daftarSiswa: db.daftarSiswa || [],
      daftarUjian: safeDaftarUjian,
      statusSesi: db.statusSesi || {},
      statusSesiRev: db.statusSesiRev || 0
    };

    return ContentService.createTextOutput(JSON.stringify({
      status: "success",
      db: publicDb
    })).setMimeType(ContentService.MimeType.JSON);
  }

  return ContentService.createTextOutput(JSON.stringify({
    status: "active",
    cloudSyncReady: true,
    message: "Google Apps Script CBT SMP siap digunakan!",
    timestamp: new Date().toISOString()
  })).setMimeType(ContentService.MimeType.JSON);
}
