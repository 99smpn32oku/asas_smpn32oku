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


// =========================================================================
// STATUS PENGERJAAN PESERTA (sheet tersembunyi __CBT_STATUS__)
// -------------------------------------------------------------------------
// Satu baris per (ujian, peserta). Status: mengerjakan | selesai |
// diskualifikasi | direset. Disimpan terpisah dari database soal agar:
//  - tidak ada tabrakan tulis dengan sinkronisasi Admin,
//  - cepat (tabel kecil, bukan menulis ulang seluruh database soal),
//  - bisa diubah per peserta (Buka Kunci / Alihkan).
// =========================================================================
var STATUS_SHEET_NAME_ = "__CBT_STATUS__";
var ARSIP_SHEET_NAME_ = "__CBT_ARSIP__";
var STATUS_HEADERS_ = ["Kunci", "ID Ujian", "No. Peserta", "Nama", "Kelas", "Mapel", "Status", "Pelanggaran", "Diperbarui (ms)", "Diperbarui"];
var STATUS_RANK_ = { direset: 0, mengerjakan: 1, selesai: 2, diskualifikasi: 3 };

function normNo_(v) {
  return String(v === null || v === undefined ? "" : v).replace(/^'/, "").trim().toUpperCase();
}

function ambilSheetTersembunyi_(nama, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(nama);
  if (!sh) {
    sh = ss.insertSheet(nama);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight("bold");
    sh.setFrozenRows(1);
  }
  if (!sh.isSheetHidden()) sh.hideSheet();
  return sh;
}

function bacaStatusRows_() {
  var sh = ambilSheetTersembunyi_(STATUS_SHEET_NAME_, STATUS_HEADERS_);
  var last = sh.getLastRow();
  var rows = [];
  if (last >= 2) {
    var vals = sh.getRange(2, 1, last - 1, STATUS_HEADERS_.length).getValues();
    for (var i = 0; i < vals.length; i++) {
      var v = vals[i];
      if (!v[1] && !v[2]) continue;
      rows.push({
        row: i + 2,
        ujianId: String(v[1]),
        no: normNo_(v[2]),
        nama: String(v[3] || ""),
        kelas: String(v[4] || ""),
        mapel: String(v[5] || ""),
        status: String(v[6] || ""),
        pelanggaran: Number(v[7]) || 0,
        ts: Number(v[8]) || 0
      });
    }
  }
  return { sheet: sh, rows: rows };
}

function cariStatusRow_(rows, ujianId, no) {
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].ujianId === String(ujianId) && rows[i].no === no) return rows[i];
  }
  return null;
}

// Tulis / perbarui satu baris status. opts.noDowngrade = jangan menurunkan
// status yang lebih "final" (mis. laporan 'mengerjakan' tidak boleh menimpa 'selesai').
function upsertStatus_(ujianId, noRaw, f, opts) {
  var no = normNo_(noRaw);
  if (!ujianId || !no) return null;
  var ctx = bacaStatusRows_();
  var ada = cariStatusRow_(ctx.rows, ujianId, no);

  if (ada && opts && opts.noDowngrade) {
    var rn = STATUS_RANK_[f.status], re = STATUS_RANK_[ada.status];
    if (re !== undefined && rn !== undefined && ada.status !== "direset" && rn < re) return ada;
  }

  var now = Date.now();
  var rowVals = [
    ujianId + "|" + no,
    String(ujianId),
    no,
    f.nama !== undefined ? f.nama : (ada ? ada.nama : ""),
    f.kelas !== undefined ? f.kelas : (ada ? ada.kelas : ""),
    f.mapel !== undefined ? f.mapel : (ada ? ada.mapel : ""),
    f.status,
    f.pelanggaran !== undefined ? Number(f.pelanggaran) || 0 : (ada ? ada.pelanggaran : 0),
    now,
    new Date(now).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })
  ];
  var targetRow = ada ? ada.row : (ctx.sheet.getLastRow() + 1);
  var rng = ctx.sheet.getRange(targetRow, 1, 1, rowVals.length);
  rng.setNumberFormat("@");      // paksa teks agar nomor peserta tidak berubah jadi angka
  rng.setValues([rowVals.map(function(x) { return String(x); })]);
  return { row: targetRow, status: f.status, ts: now };
}

// Sheet hasil ujian = sheet yang header-nya dibuat oleh script ini.
// Sheet lain milik sekolah di spreadsheet yang sama TIDAK disentuh.
function apakahSheetHasil_(sh) {
  var n = sh.getName();
  if (n.indexOf("__") === 0) return false;
  if (sh.getLastColumn() < 2) return false;
  var h = sh.getRange(1, 1, 1, 2).getValues()[0];
  return String(h[0]).trim() === "Waktu Kumpul" && String(h[1]).trim() === "No. Peserta";
}

function cariBarisPeserta_(sh, noRaw) {
  var no = normNo_(noRaw);
  var last = sh.getLastRow();
  if (last < 2 || !no) return 0;
  var vals = sh.getRange(2, 2, last - 1, 1).getValues();
  for (var i = 0; i < vals.length; i++) {
    if (normNo_(vals[i][0]) === no) return i + 2;
  }
  return 0;
}

// Pindahkan baris ke sheet arsip (tidak menghapus permanen data nilai).
function arsipkanBaris_(sh, rowIdx, alasan) {
  var arsip = ambilSheetTersembunyi_(ARSIP_SHEET_NAME_, ["Waktu Arsip", "Sheet Asal", "Alasan", "Data Baris →"]);
  var vals = sh.getRange(rowIdx, 1, 1, sh.getLastColumn()).getValues()[0];
  var out = [new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }), sh.getName(), alasan].concat(vals.map(function(x) { return String(x); }));
  arsip.appendRow(out);
}

function bangunStatusPublik_() {
  var rows = bacaStatusRows_().rows;
  var statusSesi = {};
  var resetPeserta = {};
  var working = {};
  rows.forEach(function(r) {
    if (r.status === "direset") {
      resetPeserta[r.ujianId + "|" + r.no] = r.ts;
      return;
    }
    if (!statusSesi[r.ujianId]) statusSesi[r.ujianId] = { submitted: [], disqualified: [] };
    var s = statusSesi[r.ujianId];
    if (r.status === "selesai" || r.status === "diskualifikasi") {
      if (s.submitted.indexOf(r.no) === -1) s.submitted.push(r.no);
    }
    if (r.status === "diskualifikasi" && s.disqualified.indexOf(r.no) === -1) s.disqualified.push(r.no);
    if (r.status === "mengerjakan") {
      if (!working[r.ujianId]) working[r.ujianId] = {};
      working[r.ujianId][r.no] = { pelanggaran: r.pelanggaran, ts: r.ts, nama: r.nama };
    }
  });
  return { statusSesi: statusSesi, resetPeserta: resetPeserta, working: working };
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Laporan status dari HP murid (tanpa login): hanya boleh 'mengerjakan'.
function handleReportStatus_(data) {
  var ujianId = String(data.ujian_id || "").trim();
  var no = normNo_(data.no_peserta);
  if (!ujianId || !no) return jsonOut_({ status: "error", message: "ujian_id / no_peserta kosong" });
  var pel = Math.max(0, Math.min(99, parseInt(data.pelanggaran, 10) || 0));
  upsertStatus_(ujianId, no, {
    status: "mengerjakan",
    nama: String(data.nama || "").substring(0, 120),
    kelas: String(data.kelas || "").substring(0, 40),
    mapel: String(data.mapel || "").substring(0, 120),
    pelanggaran: pel
  }, { noDowngrade: true });
  return jsonOut_({ status: "success" });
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

    // Status pengerjaan kini disimpan di sheet __CBT_STATUS__ (bukan di database ini),
    // jadi sinkronisasi Admin tidak pernah menimpa status murid.
    delete dbToSave.statusSesi;

    dbToSave.cloudUpdatedAt = new Date().toISOString();
    simpanCloudDatabase_(props, dbToSave);
    return ContentService.createTextOutput(JSON.stringify({
      status: "success",
      cloudUpdatedAt: dbToSave.cloudUpdatedAt,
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
  // Ambil status pengerjaan (status sheet + rekap baris nilai di Sheets)
  // ============================================================
  if (data.action === "admin_get_submission_status") {
    if (!validasiAdminAkses_(props, data)) {
      return jsonOut_({ status: "unauthorized", message: "Sesi admin tidak valid atau kedaluwarsa. Silakan login ulang." });
    }
    try {
      var ss = SpreadsheetApp.getActiveSpreadsheet();
      var allSheets = ss.getSheets();
      var statusFromSheets = {}; // key = nama sheet (mapel), value = { submitted: [] }
      for (var s = 0; s < allSheets.length; s++) {
        var sh = allSheets[s];
        if (!apakahSheetHasil_(sh)) continue;
        var lastRow = sh.getLastRow();
        if (lastRow < 2) continue;
        var pesertaValues = sh.getRange(2, 2, lastRow - 1, 1).getValues();
        var submittedList = [];
        for (var r = 0; r < pesertaValues.length; r++) {
          var no = normNo_(pesertaValues[r][0]);
          if (no && submittedList.indexOf(no) === -1) submittedList.push(no);
        }
        if (submittedList.length > 0) statusFromSheets[sh.getName()] = { submitted: submittedList };
      }
      var pub = bangunStatusPublik_();
      return jsonOut_({
        status: "success",
        statusFromSheets: statusFromSheets,
        statusSesi: pub.statusSesi,
        working: pub.working,
        serverTime: Date.now(),
        message: "Status pengerjaan berhasil diambil."
      });
    } catch (errStatus) {
      return jsonOut_({ status: "error", message: "Gagal membaca status: " + errStatus.toString() });
    }
  }

  // ============================================================
  // BUKA KUNCI / RESET 1 PESERTA
  // data: { noPeserta, targets: [{ujianId, sheetName}] }
  // Baris nilai dipindah ke __CBT_ARSIP__ (tidak hilang), status ditandai
  // 'direset' agar HP murid ikut membersihkan data lokalnya.
  // ============================================================
  if (data.action === "admin_reset_peserta") {
    if (!validasiAdminAkses_(props, data)) {
      return jsonOut_({ status: "unauthorized", message: "Sesi admin tidak valid atau kedaluwarsa. Silakan login ulang." });
    }
    var noRst = normNo_(data.noPeserta);
    var tgtRst = Array.isArray(data.targets) ? data.targets : [];
    if (!noRst) return jsonOut_({ status: "error", message: "Nomor peserta kosong." });
    var ssR = SpreadsheetApp.getActiveSpreadsheet();
    var barisDiarsip = 0;
    for (var t = 0; t < tgtRst.length; t++) {
      var tg = tgtRst[t] || {};
      if (!tg.ujianId) continue;
      if (tg.sheetName) {
        var shR = ssR.getSheetByName(String(tg.sheetName));
        if (shR && apakahSheetHasil_(shR)) {
          var rowR = cariBarisPeserta_(shR, noRst);
          while (rowR) {
            arsipkanBaris_(shR, rowR, "Reset peserta " + noRst);
            shR.deleteRow(rowR);
            barisDiarsip++;
            rowR = cariBarisPeserta_(shR, noRst);
          }
        }
      }
      upsertStatus_(tg.ujianId, noRst, { status: "direset", pelanggaran: 0 });
    }
    return jsonOut_({ status: "success", barisDiarsip: barisDiarsip, message: "Peserta " + noRst + " berhasil direset." });
  }

  // ============================================================
  // ALIHKAN NILAI: pindahkan hasil dari nomor keliru -> nomor sebenarnya
  // data: { ujianId, sheetName, noSumber, noTarget, namaTarget, kelasTarget, mapel }
  // ============================================================
  if (data.action === "admin_alihkan_peserta") {
    if (!validasiAdminAkses_(props, data)) {
      return jsonOut_({ status: "unauthorized", message: "Sesi admin tidak valid atau kedaluwarsa. Silakan login ulang." });
    }
    var uid = String(data.ujianId || "").trim();
    var src = normNo_(data.noSumber);
    var dst = normNo_(data.noTarget);
    if (!uid || !src || !dst) return jsonOut_({ status: "error", message: "Data pengalihan tidak lengkap." });
    if (src === dst) return jsonOut_({ status: "error", message: "Nomor sumber dan target sama." });

    var ctxA = bacaStatusRows_();
    var stSrc = cariStatusRow_(ctxA.rows, uid, src);
    var stDst = cariStatusRow_(ctxA.rows, uid, dst);
    if (stDst && (stDst.status === "selesai" || stDst.status === "diskualifikasi")) {
      return jsonOut_({ status: "error", message: "Nomor target (" + dst + ") sudah tercatat selesai/diskualifikasi pada ujian ini. Reset nomor target dulu bila perlu." });
    }

    var shA = data.sheetName ? SpreadsheetApp.getActiveSpreadsheet().getSheetByName(String(data.sheetName)) : null;
    var rowSrc = 0, sheetDipindah = false, curang = false;
    if (shA && apakahSheetHasil_(shA)) {
      if (cariBarisPeserta_(shA, dst)) {
        return jsonOut_({ status: "error", message: "Nomor target (" + dst + ") sudah punya baris nilai di sheet '" + shA.getName() + "'. Reset nomor target dulu bila perlu." });
      }
      rowSrc = cariBarisPeserta_(shA, src);
    }

    var statusAsal = stSrc && (stSrc.status === "selesai" || stSrc.status === "diskualifikasi") ? stSrc.status : "";
    if (!rowSrc && !statusAsal) {
      return jsonOut_({ status: "error", message: "Tidak ditemukan hasil pengerjaan nomor " + src + " pada ujian ini (baik di Sheets maupun status server)." });
    }

    if (rowSrc) {
      var lastColA = shA.getLastColumn();
      var rowValsA = shA.getRange(rowSrc, 1, 1, lastColA).getValues()[0];
      var infoCurang = String(rowValsA[9] || "");
      curang = infoCurang.indexOf("DISKUALIFIKASI") !== -1 || infoCurang.indexOf("AUTO-SUBMIT") !== -1;
      var cellNo = shA.getRange(rowSrc, 2);
      cellNo.setNumberFormat("@");
      cellNo.setValue(dst);
      if (data.namaTarget) shA.getRange(rowSrc, 3).setValue(String(data.namaTarget));
      if (data.kelasTarget) shA.getRange(rowSrc, 4).setValue(String(data.kelasTarget));
      shA.getRange(rowSrc, 10).setValue((infoCurang ? infoCurang + " " : "") + "[Dialihkan dari " + src + " oleh Admin]");
      sheetDipindah = true;
    }

    var statusBaru = statusAsal || (curang ? "diskualifikasi" : "selesai");
    upsertStatus_(uid, dst, {
      status: statusBaru,
      nama: data.namaTarget ? String(data.namaTarget) : (stSrc ? stSrc.nama : ""),
      kelas: data.kelasTarget ? String(data.kelasTarget) : (stSrc ? stSrc.kelas : ""),
      mapel: data.mapel ? String(data.mapel) : (stSrc ? stSrc.mapel : ""),
      pelanggaran: stSrc ? stSrc.pelanggaran : 0
    });
    upsertStatus_(uid, src, { status: "direset", pelanggaran: 0 });

    return jsonOut_({ status: "success", sheetDipindah: sheetDipindah, statusBaru: statusBaru, message: "Hasil dialihkan dari " + src + " ke " + dst + "." });
  }

  // ============================================================
  // RESET SELURUH SESI: arsipkan semua baris nilai + kosongkan status
  // ============================================================
  if (data.action === "admin_reset_semua_status") {
    if (!validasiAdminAkses_(props, data)) {
      return jsonOut_({ status: "unauthorized", message: "Sesi admin tidak valid atau kedaluwarsa. Silakan login ulang." });
    }
    var ssAll = SpreadsheetApp.getActiveSpreadsheet();
    var sheetsAll = ssAll.getSheets();
    var totalArsip = 0;
    for (var q = 0; q < sheetsAll.length; q++) {
      var shq = sheetsAll[q];
      if (!apakahSheetHasil_(shq)) continue;
      var lastq = shq.getLastRow();
      if (lastq < 2) continue;
      var arsipq = ambilSheetTersembunyi_(ARSIP_SHEET_NAME_, ["Waktu Arsip", "Sheet Asal", "Alasan", "Data Baris →"]);
      var waktuq = new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" });
      var dataq = shq.getRange(2, 1, lastq - 1, shq.getLastColumn()).getValues();
      var arsipRows = dataq.map(function(rw) {
        return [waktuq, shq.getName(), "Reset seluruh sesi"].concat(rw.map(function(x) { return String(x); }));
      });
      var lebar = 3 + shq.getLastColumn();
      arsipRows = arsipRows.map(function(rw) { while (rw.length < lebar) rw.push(""); return rw; });
      arsipq.getRange(arsipq.getLastRow() + 1, 1, arsipRows.length, lebar).setValues(arsipRows);
      shq.deleteRows(2, lastq - 1);
      totalArsip += dataq.length;
    }
    var stCtx = bacaStatusRows_();
    if (stCtx.sheet.getLastRow() >= 2) stCtx.sheet.deleteRows(2, stCtx.sheet.getLastRow() - 1);
    return jsonOut_({ status: "success", barisDiarsip: totalArsip, message: "Seluruh status direset; " + totalArsip + " baris nilai dipindah ke arsip." });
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

    // Laporan status 'sedang mengerjakan' + jumlah pelanggaran dari HP murid
    if (data && data.action === "report_status") {
      return handleReportStatus_(data);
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
        if (normNo_(pesertaColumnValues[r][0]) === normNo_(nomorId)) {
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
    // Catat status di sheet __CBT_STATUS__ (kecil & cepat) agar Admin
    // dan HP murid lain melihat status terbaru.
    // ============================================================
    try {
      var ujianId = String(data.ujian_id || "").trim();
      var noPesertaSubmit = String(data.no_peserta || data.nisn || "").trim();
      if (ujianId && noPesertaSubmit) {
        var statusKecurangan = String(data.status_kecurangan || "");
        var diskualifikasi = statusKecurangan.indexOf("DISKUALIFIKASI") !== -1 || statusKecurangan.indexOf("AUTO-SUBMIT") !== -1;
        upsertStatus_(ujianId, noPesertaSubmit, {
          status: diskualifikasi ? "diskualifikasi" : "selesai",
          nama: String(data.nama || ""),
          kelas: String(data.kelas || ""),
          mapel: String(data.mapel || ""),
          pelanggaran: diskualifikasi ? 3 : undefined
        });
      }
    } catch (statusErr) {
      // Jangan gagalkan penyimpanan nilai hanya karena update status gagal
      console.error("Gagal update status: " + statusErr.toString());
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
      resetKunciPerangkatTimestamp: db.resetKunciPerangkatTimestamp || 0,
      cloudUpdatedAt: db.cloudUpdatedAt || "",
      daftarSiswa: db.daftarSiswa || [],
      daftarUjian: safeDaftarUjian
    };

    // Status pengerjaan terkini (siapa sudah selesai/diskualifikasi + daftar reset per peserta)
    try {
      var pubStatus = bangunStatusPublik_();
      publicDb.statusSesi = pubStatus.statusSesi;
      publicDb.resetPeserta = pubStatus.resetPeserta;
    } catch (errPub) {
      publicDb.statusSesi = {};
      publicDb.resetPeserta = {};
    }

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
