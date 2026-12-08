/**
 * =========================================================================
 * GOOGLE APPS SCRIPT: BACKEND CBT SMP ONLINE
 * Mendukung Kunci Perangkat Fisik (Lintas Browser), Pemindahan Kunci
 * Perangkat Pelaku pada Fitur Alihkan, & Validasi Login Server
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
  var expiresAt = Date.now() + 6 * 60 * 60 * 1000;
  // Multi-admin: simpan daftar sesi aktif (maks 10) agar beberapa perangkat bisa login bersamaan
  var list = [];
  try {
    var listRaw = props.getProperty("CBT_ADMIN_SESSIONS_JSON");
    list = listRaw ? JSON.parse(listRaw) : [];
    if (!Array.isArray(list)) list = [];
  } catch (e) {
    list = [];
  }
  list = list.filter(function(s) {
    return s && s.token && s.expiresAt && Date.now() < s.expiresAt;
  });
  list.push({ token: token, expiresAt: expiresAt });
  if (list.length > 10) list = list.slice(list.length - 10);
  props.setProperty("CBT_ADMIN_SESSIONS_JSON", JSON.stringify(list));
  // Kompatibilitas ke belakang: tetap tulis token tunggal (sesi terbaru)
  props.setProperty("CBT_ADMIN_SESSION_JSON", JSON.stringify({ token: token, expiresAt: expiresAt }));
  return token;
}

function validasiAdminAkses_(props, data) {
  if (data.sessionToken) {
    // Multi-admin: cek daftar sesi
    try {
      var listRaw = props.getProperty("CBT_ADMIN_SESSIONS_JSON");
      if (listRaw) {
        var list = JSON.parse(listRaw);
        if (Array.isArray(list)) {
          for (var i = 0; i < list.length; i++) {
            var s = list[i];
            if (s && s.token && s.token === String(data.sessionToken) && Date.now() < s.expiresAt) {
              return true;
            }
          }
        }
      }
    } catch (e) {}
    // Fallback: sesi tunggal lama
    var sessRaw = props.getProperty("CBT_ADMIN_SESSION_JSON");
    if (sessRaw) {
      try {
        var sess = JSON.parse(sessRaw);
        if (sess && sess.token && sess.token === String(data.sessionToken) && Date.now() < sess.expiresAt) {
          return true;
        }
      } catch (e2) {}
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

function normalisasiNoPeserta_(val) {
  return String(val || "").replace(/^'/, "").trim().toUpperCase();
}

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

function cariSemuaUjianIdDariMapel_(db, mapelName) {
  var hasil = [];
  if (!db || !Array.isArray(db.daftarUjian) || !mapelName) return hasil;
  var target = String(mapelName).trim().toUpperCase();
  for (var i = 0; i < db.daftarUjian.length; i++) {
    var u = db.daftarUjian[i];
    if (!u || !u.id) continue;
    var mOnly = String(u.mapel || "").trim().toUpperCase();
    var mFull = (String(u.mapel || "").trim() + " (" + String(u.kelas || "").trim() + ")").toUpperCase();
    if (mOnly === target || mFull === target) {
      hasil.push(String(u.id).trim());
    }
  }
  return hasil;
}

function cariUjianIdDariMapel_(db, mapelName) {
  var list = cariSemuaUjianIdDariMapel_(db, mapelName);
  return list.length > 0 ? list[0] : "";
}

function catatStatusSesiCloud_(props, ujianId, mapelName, noPeserta, isDisqualified, deviceInfo) {
  var noNorm = normalisasiNoPeserta_(noPeserta);
  if (!noNorm) return false;

  var cloudDb = bacaCloudDatabase_(props);
  if (!cloudDb) cloudDb = {};
  if (!cloudDb.statusSesi) cloudDb.statusSesi = {};

  var resolvedId = String(ujianId || "").trim();
  if (!resolvedId && mapelName) {
    resolvedId = cariUjianIdDariMapel_(cloudDb, mapelName);
  }
  if (!resolvedId) return false;

  if (!cloudDb.statusSesi[resolvedId]) {
    cloudDb.statusSesi[resolvedId] = { submitted: [], disqualified: [] };
  }
  var sesi = cloudDb.statusSesi[resolvedId];
  if (!Array.isArray(sesi.submitted)) sesi.submitted = [];
  if (!Array.isArray(sesi.disqualified)) sesi.disqualified = [];

  var sudahSub = sesi.submitted.some(function(n) {
    return normalisasiNoPeserta_(n) === noNorm;
  });
  if (!sudahSub) {
    sesi.submitted.push(noNorm);
  }

  if (isDisqualified) {
    var sudahDisq = sesi.disqualified.some(function(n) {
      return normalisasiNoPeserta_(n) === noNorm;
    });
    if (!sudahDisq) {
      sesi.disqualified.push(noNorm);
    }
  }

  // Pastikan ikatan perangkat & sesi tersimpan di server saat submit
  if (deviceInfo) {
    if (!cloudDb.activeSessions) cloudDb.activeSessions = {};
    if (!cloudDb.activeDevices) cloudDb.activeDevices = {};
    if (!cloudDb.activeSessions[resolvedId]) cloudDb.activeSessions[resolvedId] = {};
    if (!cloudDb.activeDevices[resolvedId]) cloudDb.activeDevices[resolvedId] = {};

    var devId = String(deviceInfo.deviceId || "").trim();
    var hwId = String(deviceInfo.hwId || "").trim();
    var namaP = String(deviceInfo.nama || "").trim();

    if (devId || (hwId && hwId !== "fp_unknown")) {
      cloudDb.activeSessions[resolvedId][noNorm] = {
        deviceId: devId,
        hwId: hwId,
        nama: namaP,
        updatedAt: Date.now()
      };
    }
    var kIkatSubmit = kunciIkatanPerangkat_(hwId, devId);
    if (hwId && hwId !== "fp_unknown" && !cloudDb.activeDevices[resolvedId][kIkatSubmit]) {
      cloudDb.activeDevices[resolvedId][kIkatSubmit] = {
        noPeserta: noNorm,
        nama: namaP,
        deviceId: devId,
        updatedAt: Date.now()
      };
    }
  }

  cloudDb.cloudUpdatedAt = new Date().toISOString();
  simpanCloudDatabase_(props, cloudDb);
  return true;
}

// ===== IKATAN PERANGKAT (hwId = sidik jari perangkat, deviceId = ID acak per-browser) =====
// hwId dapat SAMA pada HP bermodel sama, jadi ikatan disimpan per pasangan (hwId, deviceId):
//   kunci = hwId + "~" + deviceId. Entri lama (kunci = hwId saja) tetap dibaca.
function kunciIkatanPerangkat_(hwId, deviceId) {
  var d = String(deviceId || "").replace(/[^A-Za-z0-9_\-]/g, "");
  return d ? (hwId + "~" + d) : hwId;
}

function bagianHwDariKunci_(kunci) {
  return String(kunci).split("~")[0];
}

function hapusIkatanPerangkat_(devMap, hwId, deviceId) {
  if (!devMap || !hwId) return;
  Object.keys(devMap).forEach(function(k) {
    if (bagianHwDariKunci_(k) !== hwId) return;
    var ent = devMap[k] || {};
    // Jangan hapus ikatan HP lain yang kebetulan punya hwId sama (model sama)
    if (deviceId && ent.deviceId && ent.deviceId !== deviceId) return;
    delete devMap[k];
  });
}

// Hasil: { status: "ok" | "locked" | "ambiguous", ent: entri yang bertabrakan }
//  locked    : browser/HP yang SAMA PERSIS (deviceId sama) sudah terikat ke peserta lain.
//  ambiguous : hwId sama dengan HP yang terikat peserta lain, tetapi browser berbeda
//              (HP kembar bermodel sama ATAU data browser dibersihkan / mode samaran).
function nilaiIkatanPerangkat_(devMap, hwId, deviceId, noNorm) {
  var hasil = { status: "ok", ent: null };
  if (!devMap || !hwId || hwId === "fp_unknown") return hasil;

  var sameHw = [];
  Object.keys(devMap).forEach(function(k) {
    if (bagianHwDariKunci_(k) === hwId && devMap[k]) sameHw.push(devMap[k]);
  });
  if (!sameHw.length) return hasil;

  // 1. Browser yang sama persis
  for (var i = 0; i < sameHw.length; i++) {
    var e1 = sameHw[i];
    if (deviceId && e1.deviceId && e1.deviceId === deviceId) {
      if (normalisasiNoPeserta_(e1.noPeserta) === noNorm) return { status: "ok", ent: e1 };
      return { status: "locked", ent: e1 };
    }
  }
  // 2. Nomor ini sendiri sudah terikat pada hardware yang sama (mis. data browser dibersihkan) -> izinkan
  for (var j = 0; j < sameHw.length; j++) {
    if (normalisasiNoPeserta_(sameHw[j].noPeserta) === noNorm) return { status: "ok", ent: sameHw[j] };
  }
  // 3. Hardware sama, peserta lain, browser berbeda
  return { status: "ambiguous", ent: sameHw[0] };
}

function cekDanKlaimSesiServer_(params, klaimSekarang) {
  var noNorm = normalisasiNoPeserta_(params.no_peserta || params.no);
  if (!noNorm) {
    return { status: "allowed", message: "Nomor peserta kosong." };
  }

  var props = PropertiesService.getScriptProperties();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var cloudDb = bacaCloudDatabase_(props);
  if (!cloudDb) cloudDb = {};

  var resolvedId = String(params.ujian_id || "").trim();
  var resolvedMapel = String(params.mapel || "").trim();
  var deviceId = String(params.device_id || "").trim();
  var hwId = String(params.hw_id || "").trim();
  var namaPeserta = String(params.nama || "").trim();
  var isOverride = String(params.override || "0") === "1";

  if (Array.isArray(cloudDb.daftarUjian)) {
    if (!resolvedId && resolvedMapel) {
      resolvedId = cariUjianIdDariMapel_(cloudDb, resolvedMapel);
    } else if (resolvedId && !resolvedMapel) {
      for (var i = 0; i < cloudDb.daftarUjian.length; i++) {
        if (String(cloudDb.daftarUjian[i].id || "").trim() === resolvedId) {
          resolvedMapel = String(cloudDb.daftarUjian[i].mapel || "").trim() + " (" + String(cloudDb.daftarUjian[i].kelas || "").trim() + ")";
          break;
        }
      }
    }
  }

  // 1. Cek apakah Perangkat Fisik ini sudah terikat dengan peserta lain (anti-ganti browser / Incognito / pasca-Alihkan)
  //    Kebijakan HP kembar (diatur admin): "pengawas" (default, minta verifikasi pengawas) atau "izinkan".
  if (!isOverride && resolvedId && hwId && hwId !== "fp_unknown" && cloudDb.activeDevices && cloudDb.activeDevices[resolvedId]) {
    var nilaiDev = nilaiIkatanPerangkat_(cloudDb.activeDevices[resolvedId], hwId, deviceId, noNorm);
    var kebijakanKembar = String(cloudDb.kebijakanPerangkatKembar || "pengawas");
    if (nilaiDev.status === "locked" || (nilaiDev.status === "ambiguous" && kebijakanKembar !== "izinkan")) {
      var entLock = nilaiDev.ent || {};
      var ambigu = (nilaiDev.status === "ambiguous");
      return {
        status: "device_locked",
        ambiguous: ambigu,
        lockedNo: entLock.noPeserta,
        lockedNama: entLock.nama || "Peserta Lain",
        message: ambigu
          ? "Perangkat ini mirip dengan perangkat milik " + (entLock.nama || "") + " (" + entLock.noPeserta + "). Jika ini HP yang berbeda, minta Pengawas memverifikasi."
          : "Perangkat ini sudah terikat dengan peserta lain: " + (entLock.nama || "") + " (" + entLock.noPeserta + ")."
      };
    }
  }

  // 2. Cek statusSesi di Cloud DB (submitted & disqualified)
  if (cloudDb.statusSesi && resolvedId && cloudDb.statusSesi[resolvedId]) {
    var sesi = cloudDb.statusSesi[resolvedId];
    var isDisq = Array.isArray(sesi.disqualified) && sesi.disqualified.some(function(n) {
      return normalisasiNoPeserta_(n) === noNorm;
    });
    if (isDisq) {
      return {
        status: "blocked",
        reason: "disqualified",
        message: "Akses ditolak: Akun Anda (" + noNorm + ") telah didiskualifikasi karena pelanggaran!"
      };
    }

    var isSub = Array.isArray(sesi.submitted) && sesi.submitted.some(function(n) {
      return normalisasiNoPeserta_(n) === noNorm;
    });
    if (isSub) {
      return {
        status: "blocked",
        reason: "submitted",
        message: "Akses ditolak: Anda (" + noNorm + ") sudah mengumpulkan ujian ini!"
      };
    }
  }

  // 3. Cek langsung ke tab Google Sheets mata pelajaran
  if (resolvedMapel) {
    var sheet = ss.getSheetByName(resolvedMapel);
    if (sheet && sheet.getLastRow() > 1) {
      var lastRow = sheet.getLastRow();
      var numCols = Math.min(sheet.getLastColumn(), 10);
      var rows = sheet.getRange(2, 1, lastRow - 1, numCols).getValues();
      for (var r = 0; r < rows.length; r++) {
        var rowNo = normalisasiNoPeserta_(rows[r][1]);
        if (rowNo === noNorm) {
          var statusCurang = String(rows[r][9] || "").toUpperCase();
          if (statusCurang.indexOf("DISKUALIFIKASI") !== -1) {
            return {
              status: "blocked",
              reason: "disqualified",
              message: "Akses ditolak: Akun Anda (" + noNorm + ") berstatus DISKUALIFIKASI di server!"
            };
          }
          return {
            status: "blocked",
            reason: "submitted",
            message: "Akses ditolak: Jawaban Anda (" + noNorm + ") sudah tercatat di server!"
          };
        }
      }
    }
  }

  if (!cloudDb.activeSessions) cloudDb.activeSessions = {};
  if (!cloudDb.activeDevices) cloudDb.activeDevices = {};
  if (resolvedId) {
    if (!cloudDb.activeSessions[resolvedId]) cloudDb.activeSessions[resolvedId] = {};
    if (!cloudDb.activeDevices[resolvedId]) cloudDb.activeDevices[resolvedId] = {};

    // 4. Cek apakah Nomor Peserta ini sedang terkunci pada perangkat lain (anti-sabotase nomor teman)
    var existingSession = cloudDb.activeSessions[resolvedId][noNorm];
    if (existingSession && !isOverride) {
      var sameBrowser = (deviceId && existingSession.deviceId === deviceId);
      var sameHardware = (hwId && hwId !== "fp_unknown" && existingSession.hwId === hwId);
      // HP bermodel sama (hwId sama, browser berbeda) tidak otomatis dianggap perangkat yang sama:
      // tanpa pengecekan ini, murid dengan HP kembar dapat memakai nomor teman yang sedang aktif.
      // Mengikuti saklar "Toleransi HP Bermodel Sama" di admin: "izinkan" = lolos, selain itu = ditolak.
      var toleransiKembarSesi = (String(cloudDb.kebijakanPerangkatKembar || "pengawas") === "izinkan");
      var boleh = sameBrowser || (sameHardware && toleransiKembarSesi);
      if (!boleh) {
        var mirip = (sameHardware && !sameBrowser);
        return {
          status: "blocked",
          reason: "session_in_use",
          ambiguous: mirip,
          message: mirip
            ? "Nomor Peserta " + noNorm + " sedang aktif di perangkat yang bermodel sama dengan HP ini (atau data browser dibersihkan). Jika ini HP Anda sendiri, minta Pengawas/Admin membuka kunci peserta."
            : "Nomor Peserta " + noNorm + " sudah terikat dan sedang aktif digunakan di perangkat lain! Jika ganti HP karena rusak, minta Pengawas membuka kunci."
        };
      }
    }

    // 5. Jika mode klaim aktif (saat siswa klik Mulai Mengerjakan Ujian), simpan kunci sesi & perangkat ke server
    if (klaimSekarang) {
      cloudDb.activeSessions[resolvedId][noNorm] = {
        deviceId: deviceId,
        hwId: hwId,
        nama: namaPeserta,
        updatedAt: Date.now()
      };
      if (!isOverride && hwId && hwId !== "fp_unknown") {
        cloudDb.activeDevices[resolvedId][kunciIkatanPerangkat_(hwId, deviceId)] = {
          noPeserta: noNorm,
          nama: namaPeserta,
          deviceId: deviceId,
          updatedAt: Date.now()
        };
      }
      cloudDb.cloudUpdatedAt = new Date().toISOString();
      simpanCloudDatabase_(props, cloudDb);
    }
  }

  return {
    status: "allowed",
    message: "Peserta diizinkan masuk."
  };
}

// Disalin dari index.html (ekstrakTingkatKelas / apakahKelasCocok) agar pencocokan peserta-ujian sama di server.
function ekstrakTingkatKelas_(strKelas) {
  if (!strKelas) return "";
  var s = String(strKelas).toUpperCase();
  if (s.indexOf("VIII") !== -1 || /\b8\b/.test(s) || s.indexOf("KELAS 8") !== -1 || s.indexOf("TINGKAT 8") !== -1 || s.indexOf("8") === 0) return "VIII";
  if (s.indexOf("VII") !== -1 || /\b7\b/.test(s) || s.indexOf("KELAS 7") !== -1 || s.indexOf("TINGKAT 7") !== -1 || s.indexOf("7") === 0) return "VII";
  if (s.indexOf("IX") !== -1 || /\b9\b/.test(s) || s.indexOf("KELAS 9") !== -1 || s.indexOf("TINGKAT 9") !== -1 || s.indexOf("9") === 0) return "IX";
  if (s.indexOf("XII") !== -1 || s.indexOf("12") === 0) return "XII";
  if (s.indexOf("XI") !== -1 || s.indexOf("11") === 0) return "XI";
  if (s.indexOf("X") !== -1 || s.indexOf("10") === 0) return "X";
  return s.trim();
}

function apakahKelasCocok_(kelasSiswa, kelasUjian) {
  if (!kelasSiswa || !kelasUjian) return true;
  var sis = String(kelasSiswa).trim().toUpperCase();
  var uj = String(kelasUjian).trim().toUpperCase();
  if (sis === uj) return true;
  var tSis = ekstrakTingkatKelas_(sis);
  var tUj = ekstrakTingkatKelas_(uj);
  return Boolean(tSis && tUj && tSis === tUj);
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

    try {
      var forceReplaceStatus = (data.forceStatusSesi === true);
      var existingDb = bacaCloudDatabase_(props);

      // Pengaman Anti-Timpa: Pertahankan daftarSoal & daftarEsai di Cloud jika browser
      // mengirim array kosong [] akibat cache localStorage lama atau kuota browser penuh
      if (existingDb && Array.isArray(existingDb.daftarUjian) && Array.isArray(dbToSave.daftarUjian)) {
        var existingUjianMap = {};
        existingDb.daftarUjian.forEach(function(uOld) {
          if (uOld && uOld.id) {
            existingUjianMap[String(uOld.id).trim()] = uOld;
          }
        });

        dbToSave.daftarUjian = dbToSave.daftarUjian.map(function(uNew) {
          if (!uNew || !uNew.id) return uNew;
          var oldU = existingUjianMap[String(uNew.id).trim()];
          if (!oldU) return uNew;

          var newSoalLen = Array.isArray(uNew.daftarSoal) ? uNew.daftarSoal.length : 0;
          var oldSoalLen = Array.isArray(oldU.daftarSoal) ? oldU.daftarSoal.length : 0;
          if (newSoalLen === 0 && oldSoalLen > 0 && uNew.izinkanKosongkanSoal !== true) {
            uNew.daftarSoal = oldU.daftarSoal;
          }

          var newEsaiLen = Array.isArray(uNew.daftarEsai) ? uNew.daftarEsai.length : 0;
          var oldEsaiLen = Array.isArray(oldU.daftarEsai) ? oldU.daftarEsai.length : 0;
          if (newEsaiLen === 0 && oldEsaiLen > 0 && uNew.izinkanKosongkanSoal !== true) {
            uNew.daftarEsai = oldU.daftarEsai;
          }

          return uNew;
        });
      }

      if (!forceReplaceStatus && existingDb) {
        if (existingDb.activeSessions) dbToSave.activeSessions = existingDb.activeSessions;
        if (existingDb.activeDevices) dbToSave.activeDevices = existingDb.activeDevices;
        if (existingDb.statusSesiRev) dbToSave.statusSesiRev = existingDb.statusSesiRev;
        if (existingDb.lastFreedPeserta) dbToSave.lastFreedPeserta = existingDb.lastFreedPeserta;
        if (existingDb.lastTransfer) dbToSave.lastTransfer = existingDb.lastTransfer;
      } else if (forceReplaceStatus) {
        dbToSave.activeSessions = {};
        dbToSave.activeDevices = {};
        dbToSave.lastFreedPeserta = "*";
        dbToSave.lastTransfer = null;
      }

      if (!forceReplaceStatus && existingDb && existingDb.statusSesi && typeof existingDb.statusSesi === "object") {
        if (!dbToSave.statusSesi) dbToSave.statusSesi = {};
        var existingSesi = existingDb.statusSesi;
        var incomingSesi = dbToSave.statusSesi;
        Object.keys(existingSesi).forEach(function(ujianId) {
          if (!incomingSesi[ujianId]) {
            incomingSesi[ujianId] = existingSesi[ujianId];
          } else {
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
    } catch (mergeErr) {}

    dbToSave.cloudUpdatedAt = new Date().toISOString();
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
      var statusFromSheets = {};

      for (var s = 0; s < allSheets.length; s++) {
        var sh = allSheets[s];
        var shName = sh.getName();
        if (shName === "__CBT_CLOUD_DB__" || shName.indexOf("_") === 0) continue;

        var lastRow = sh.getLastRow();
        if (lastRow < 2) continue;

        var pesertaValues = sh.getRange(2, 2, lastRow - 1, 1).getValues();
        var submittedList = [];
        for (var r = 0; r < pesertaValues.length; r++) {
          var no = normalisasiNoPeserta_(pesertaValues[r][0]);
          if (no && submittedList.indexOf(no) === -1) {
            submittedList.push(no);
          }
        }
        if (submittedList.length > 0) {
          statusFromSheets[shName] = { submitted: submittedList };
        }
      }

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

  if (data.action === "admin_get_peserta_ujian") {
    if (!validasiAdminAkses_(props, data)) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "unauthorized",
        message: "Sesi admin tidak valid atau kedaluwarsa. Silakan login ulang."
      })).setMimeType(ContentService.MimeType.JSON);
    }

    try {
      var uidP = String(data.ujianId || "").trim();
      var dbP = bacaCloudDatabase_(props) || {};
      var ujianP = null;
      (dbP.daftarUjian || []).forEach(function(u) {
        if (String(u.id || "").trim() === uidP) ujianP = u;
      });
      if (!ujianP) {
        return ContentService.createTextOutput(JSON.stringify({
          status: "error",
          message: "Ujian tidak ditemukan di database Cloud. Lakukan Sinkron Cloud terlebih dahulu."
        })).setMimeType(ContentService.MimeType.JSON);
      }

      var sekarangP = Date.now();
      var durasiMsP = (Number(ujianP.durasi) || 0) * 60000;
      var RANK = { belum: 0, aktif: 1, selesai: 2, diskualifikasi: 3 };
      var petaP = {};

      // Daftar peserta yang seharusnya mengikuti ujian ini (jenjang kelas cocok)
      (dbP.daftarSiswa || []).forEach(function(sw) {
        var noSw = normalisasiNoPeserta_(sw.noPeserta);
        if (!noSw || !apakahKelasCocok_(sw.kelas, ujianP.kelas)) return;
        petaP[noSw] = { noPeserta: noSw, nama: sw.nama || "", kelas: sw.kelas || "", status: "belum", terdaftar: true, masuk: 0, lewatWaktu: false, perangkat: "" };
      });

      var ambilBaris = function(no, nama, kelas) {
        if (!petaP[no]) {
          petaP[no] = { noPeserta: no, nama: nama || "", kelas: kelas || "", status: "belum", terdaftar: false, masuk: 0, lewatWaktu: false, perangkat: "" };
        } else {
          if (!petaP[no].nama && nama) petaP[no].nama = nama;
          if (!petaP[no].kelas && kelas) petaP[no].kelas = kelas;
        }
        return petaP[no];
      };
      var naikStatus = function(baris, st) {
        if (RANK[st] > RANK[baris.status]) baris.status = st;
      };

      // Sedang aktif (sudah menekan Mulai)
      var sesiAktifP = (dbP.activeSessions || {})[uidP] || {};
      Object.keys(sesiAktifP).forEach(function(no) {
        var nrm = normalisasiNoPeserta_(no);
        if (!nrm) return;
        var ent = sesiAktifP[no] || {};
        var br = ambilBaris(nrm, ent.nama, "");
        naikStatus(br, "aktif");
        br.masuk = Number(ent.updatedAt) || 0;
        br.perangkat = String(ent.deviceId || "").slice(-4);
        br.lewatWaktu = (durasiMsP > 0 && br.masuk > 0 && sekarangP > br.masuk + durasiMsP);
      });

      // Status sesi di server (mengumpulkan / diskualifikasi)
      var statP = (dbP.statusSesi && dbP.statusSesi[uidP]) || {};
      (statP.submitted || []).forEach(function(n) {
        var nrm = normalisasiNoPeserta_(n);
        if (nrm) naikStatus(ambilBaris(nrm, "", ""), "selesai");
      });
      (statP.disqualified || []).forEach(function(n) {
        var nrm = normalisasiNoPeserta_(n);
        if (nrm) naikStatus(ambilBaris(nrm, "", ""), "diskualifikasi");
      });

      // Sheet nilai = sumber paling andal untuk "selesai" dan "diskualifikasi"
      var ssP = SpreadsheetApp.getActiveSpreadsheet();
      var shP = ssP.getSheetByName(String(ujianP.mapel || "").trim() + " (" + String(ujianP.kelas || "").trim() + ")") || ssP.getSheetByName(String(ujianP.mapel || "").trim());
      if (shP && shP.getLastRow() > 1) {
        var kolomP = Math.min(shP.getLastColumn(), 10);
        var barisSheet = shP.getRange(2, 1, shP.getLastRow() - 1, kolomP).getValues();
        for (var ir = 0; ir < barisSheet.length; ir++) {
          var nrmS = normalisasiNoPeserta_(barisSheet[ir][1]);
          if (!nrmS) continue;
          var brS = ambilBaris(nrmS, String(barisSheet[ir][2] || ""), String(barisSheet[ir][3] || ""));
          var ketS = String(barisSheet[ir][9] || "").toUpperCase();
          naikStatus(brS, ketS.indexOf("DISKUALIFIKASI") !== -1 ? "diskualifikasi" : "selesai");
        }
      }

      var daftarP = Object.keys(petaP).map(function(k) {
        var br = petaP[k];
        if (br.status !== "aktif") br.lewatWaktu = false;
        return br;
      });
      daftarP.sort(function(x, y) { return x.noPeserta < y.noPeserta ? -1 : (x.noPeserta > y.noPeserta ? 1 : 0); });

      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        sekarang: sekarangP,
        ujian: {
          id: uidP,
          mapel: ujianP.mapel || "",
          kelas: ujianP.kelas || "",
          durasi: Number(ujianP.durasi) || 0,
          statusBuka: ujianP.statusBuka === true
        },
        peserta: daftarP
      })).setMimeType(ContentService.MimeType.JSON);
    } catch (errP) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "error",
        message: "Gagal membaca daftar peserta ujian: " + errP.toString()
      })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  if (data.action === "admin_alihkan_nilai") {
    if (!validasiAdminAkses_(props, data)) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "unauthorized",
        message: "Sesi admin tidak valid atau kedaluwarsa. Silakan login ulang."
      })).setMimeType(ContentService.MimeType.JSON);
    }

    var noSumber = normalisasiNoPeserta_(data.no_sumber);
    var noTarget = normalisasiNoPeserta_(data.no_target);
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

      function cariBarisDiSheet_(sh, noCari) {
        var lr = sh.getLastRow();
        if (lr < 2) return -1;
        var vals = sh.getRange(2, 2, lr - 1, 1).getValues();
        for (var i = 0; i < vals.length; i++) {
          var cellNo = normalisasiNoPeserta_(vals[i][0]);
          if (cellNo === noCari) return i + 2;
        }
        return -1;
      }

      if (sheetAlih) {
        foundRow = cariBarisDiSheet_(sheetAlih, noSumber);
        if (foundRow !== -1) {
          lastRowAlih = sheetAlih.getLastRow();
          rangePeserta = sheetAlih.getRange(2, 2, lastRowAlih - 1, 1).getValues();
        }
      }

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
            namaSheet = nm;
            break;
          }
        }
      }

      if (!sheetAlih || foundRow === -1) {
        return ContentService.createTextOutput(JSON.stringify({
          status: "error",
          message: "Nomor peserta sumber (" + noSumber + ") tidak ditemukan di sheet mana pun."
        })).setMimeType(ContentService.MimeType.JSON);
      }

      for (var j = 0; j < rangePeserta.length; j++) {
        var cellNoT = normalisasiNoPeserta_(rangePeserta[j][0]);
        if (cellNoT === noTarget) {
          return ContentService.createTextOutput(JSON.stringify({
            status: "error",
            message: "Nomor target (" + noTarget + ") sudah memiliki baris nilai di sheet '" + namaSheet + "'."
          })).setMimeType(ContentService.MimeType.JSON);
        }
      }

      sheetAlih.getRange(foundRow, 2).setValue("'" + noTarget);
      if (namaTarget) sheetAlih.getRange(foundRow, 3).setValue(namaTarget);
      if (kelasTarget) sheetAlih.getRange(foundRow, 4).setValue(kelasTarget);

      var cloudDbAlih = bacaCloudDatabase_(props);
      if (!cloudDbAlih) cloudDbAlih = {};
      if (!cloudDbAlih.statusSesi) cloudDbAlih.statusSesi = {};

      var targetUjianIds = ujianId ? [ujianId] : cariSemuaUjianIdDariMapel_(cloudDbAlih, namaSheet);
      targetUjianIds.forEach(function(uidItem) {
        if (!cloudDbAlih.statusSesi[uidItem]) {
          cloudDbAlih.statusSesi[uidItem] = { submitted: [], disqualified: [] };
        }
        var sesiAlih = cloudDbAlih.statusSesi[uidItem];
        if (!Array.isArray(sesiAlih.submitted)) sesiAlih.submitted = [];
        if (!Array.isArray(sesiAlih.disqualified)) sesiAlih.disqualified = [];

        sesiAlih.submitted = sesiAlih.submitted.filter(function(n) {
          return normalisasiNoPeserta_(n) !== noSumber;
        });
        var sumberPernahDisq = sesiAlih.disqualified.some(function(n) {
          return normalisasiNoPeserta_(n) === noSumber;
        });
        sesiAlih.disqualified = sesiAlih.disqualified.filter(function(n) {
          return normalisasiNoPeserta_(n) !== noSumber;
        });

        if (sesiAlih.submitted.map(normalisasiNoPeserta_).indexOf(noTarget) === -1) {
          sesiAlih.submitted.push(noTarget);
        }
        if (sumberPernahDisq && sesiAlih.disqualified.map(normalisasiNoPeserta_).indexOf(noTarget) === -1) {
          sesiAlih.disqualified.push(noTarget);
        }

        // 1. Bebaskan nomor peserta korban & pindahkan sesi perangkat ke pelaku
        if (cloudDbAlih.activeSessions && cloudDbAlih.activeSessions[uidItem]) {
          var prevSess = cloudDbAlih.activeSessions[uidItem][noSumber];
          delete cloudDbAlih.activeSessions[uidItem][noSumber];
          if (prevSess) {
            cloudDbAlih.activeSessions[uidItem][noTarget] = {
              deviceId: prevSess.deviceId || "",
              hwId: prevSess.hwId || "",
              nama: namaTarget || noTarget,
              updatedAt: Date.now()
            };
          }
        }

        // 2. PENTING: JANGAN hapus kunci perangkat HP Pelaku — alihkan ikatannya ke nomor peserta pelaku (noTarget)!
        if (cloudDbAlih.activeDevices && cloudDbAlih.activeDevices[uidItem]) {
          var devMap = cloudDbAlih.activeDevices[uidItem];
          Object.keys(devMap).forEach(function(kHw) {
            if (devMap[kHw] && normalisasiNoPeserta_(devMap[kHw].noPeserta) === noSumber) {
              devMap[kHw] = {
                noPeserta: noTarget,
                nama: namaTarget || noTarget,
                deviceId: devMap[kHw].deviceId || "",
                transferredFrom: noSumber,
                updatedAt: Date.now()
              };
            }
          });
        }
      });

      cloudDbAlih.lastTransfer = {
        ujianId: targetUjianIds[0] || "",
        from: noSumber,
        to: noTarget,
        namaTo: namaTarget || noTarget,
        ts: Date.now()
      };
      cloudDbAlih.lastFreedPeserta = noSumber;
      cloudDbAlih.cloudUpdatedAt = new Date().toISOString();
      cloudDbAlih.statusSesiRev = Date.now();
      simpanCloudDatabase_(props, cloudDbAlih);

      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        message: "Nilai dialihkan dari " + noSumber + " ke " + noTarget + ". HP pelaku tetap terkunci ke " + noTarget + ".",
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
  lock.tryLock(30000);

  try {
    var rawData = e.postData.contents;
    var data = JSON.parse(rawData);

    // 1. Cek atau Klaim Sesi Peserta (POST)
    if (data && (data.action === "cek_status_peserta" || data.action === "claim_session")) {
      var resCek = cekDanKlaimSesiServer_(data, data.action === "claim_session");
      return ContentService.createTextOutput(JSON.stringify(resCek))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // 2. Pengawas membuka kunci perangkat/sesi via PIN (POST)
    if (data && data.action === "proctor_unlock_device") {
      var propsUnlock = PropertiesService.getScriptProperties();
      var dbUnlock = bacaCloudDatabase_(propsUnlock);
      var uidU = String(data.ujian_id || "").trim();
      var hwU = String(data.hw_id || "").trim();
      var noU = normalisasiNoPeserta_(data.no_peserta);
      if (dbUnlock && uidU) {
        if (hwU && dbUnlock.activeDevices && dbUnlock.activeDevices[uidU]) {
          hapusIkatanPerangkat_(dbUnlock.activeDevices[uidU], hwU, String(data.device_id || "").trim());
        }
        if (noU && dbUnlock.activeSessions && dbUnlock.activeSessions[uidU]) {
          delete dbUnlock.activeSessions[uidU][noU];
        }
        simpanCloudDatabase_(propsUnlock, dbUnlock);
      }
      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        message: "Ikatan perangkat di server dibuka oleh pengawas."
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 3. Tandai status submitted / disqualified (POST)
    if (data && data.action === "mark_status") {
      var propsPostM = PropertiesService.getScriptProperties();
      var okMark = catatStatusSesiCloud_(
        propsPostM,
        data.ujian_id,
        data.mapel,
        data.no_peserta || data.no,
        String(data.disq || "0") === "1" || data.disqualified === true,
        { deviceId: data.device_id, hwId: data.hw_id, nama: data.nama }
      );
      return ContentService.createTextOutput(JSON.stringify({
        status: okMark ? "success" : "error",
        message: okMark ? "Status sesi tercatat di server." : "Data peserta/ujian tidak lengkap."
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 4. Aksi Admin TU
    if (data && data.action && String(data.action).indexOf("admin_") === 0) {
      var authResponse = handleAdminAuthAction_(data);
      if (authResponse) return authResponse;
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheetName = (data.mapel || "Ujian_Umum").trim();
    var sheet = ss.getSheetByName(sheetName);

    if (!sheet) {
      sheet = ss.insertSheet(sheetName);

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

      if (data.rincian_jawaban && data.rincian_jawaban.length > 0) {
        for (var i = 0; i < data.rincian_jawaban.length; i++) {
          var itemRincian = data.rincian_jawaban[i];
          var labelHeader = itemRincian.label || ("No." + (i + 1));
          headers.push(labelHeader + " (Kunci: " + (itemRincian.kunci || "-") + ")");
        }
      }

      if (data.daftar_jawaban_esai && data.daftar_jawaban_esai.length > 1) {
        for (var eIdx = 0; eIdx < data.daftar_jawaban_esai.length; eIdx++) {
          headers.push("Jawaban " + (data.daftar_jawaban_esai[eIdx].label || ("Esai " + (eIdx + 1))));
        }
      }

      sheet.appendRow(headers);

      var headerRange = sheet.getRange(1, 1, 1, headers.length);
      headerRange.setBackground("#1e40af");
      headerRange.setFontColor("#ffffff");
      headerRange.setFontWeight("bold");
      headerRange.setHorizontalAlignment("center");
      sheet.setFrozenRows(1);
    }

    var lastRow = sheet.getLastRow();
    var nomorId = normalisasiNoPeserta_(data.no_peserta || data.nisn);
    if (lastRow > 1 && nomorId) {
      var pesertaColumnValues = sheet.getRange(2, 2, lastRow - 1, 1).getValues();
      for (var r = 0; r < pesertaColumnValues.length; r++) {
        if (normalisasiNoPeserta_(pesertaColumnValues[r][0]) === nomorId) {
          var statusKec = String(data.status_kecurangan || "").toUpperCase();
          var isDisqDup = (statusKec.indexOf("DISKUALIFIKASI") !== -1 || statusKec.indexOf("AUTO-SUBMIT") !== -1);
          catatStatusSesiCloud_(
            PropertiesService.getScriptProperties(),
            data.ujian_id,
            sheetName,
            nomorId,
            isDisqDup,
            { deviceId: data.device_id, hwId: data.hw_id, nama: data.nama }
          );

          return ContentService.createTextOutput(JSON.stringify({
            status: "error",
            message: "No. Peserta (" + nomorId + ") sudah pernah mengirimkan jawaban untuk ujian ini!"
          })).setMimeType(ContentService.MimeType.JSON);
        }
      }
    }

    var targetRow = sheet.getLastRow() + 1;
    var formulaTotalNilai = "=E" + targetRow + "+F" + targetRow;

    var rowData = [
      new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }),
      "'" + nomorId,
      data.nama || "",
      data.kelas || "",
      Number(data.nilai_pg || 0),
      "",
      formulaTotalNilai,
      Number(data.benar_pg || 0),
      Number(data.total_soal_pg || 0),
      data.status_kecurangan || "Aman (0 Pelanggaran)",
      data.jawaban_esai || "(Tidak dijawab)"
    ];

    if (data.rincian_jawaban && data.rincian_jawaban.length > 0) {
      for (var j = 0; j < data.rincian_jawaban.length; j++) {
        var jwb = data.rincian_jawaban[j];
        var simbolBenar = jwb.is_benar ? " [✓]" : " [✗]";
        rowData.push((jwb.jawaban_murid || "-") + simbolBenar);
      }
    }

    if (data.daftar_jawaban_esai && data.daftar_jawaban_esai.length > 1) {
      for (var ej = 0; ej < data.daftar_jawaban_esai.length; ej++) {
        rowData.push(data.daftar_jawaban_esai[ej].jawaban || "(Tidak dijawab)");
      }
    }

    sheet.appendRow(rowData);
    sheet.autoResizeColumns(1, 11);

    try {
      var statusKecurangan = String(data.status_kecurangan || "").toUpperCase();
      var isDisqSubmit = (statusKecurangan.indexOf("DISKUALIFIKASI") !== -1 || statusKecurangan.indexOf("AUTO-SUBMIT") !== -1);
      catatStatusSesiCloud_(
        PropertiesService.getScriptProperties(),
        data.ujian_id,
        sheetName,
        nomorId,
        isDisqSubmit,
        { deviceId: data.device_id, hwId: data.hw_id, nama: data.nama }
      );
    } catch (statusErr) {}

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

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action) : "";

  if (action === "cek_status_peserta" || action === "claim_session") {
    var lockGet = LockService.getScriptLock();
    lockGet.tryLock(15000);
    try {
      var hasilCekGet = cekDanKlaimSesiServer_(e.parameter, action === "claim_session");
      return ContentService.createTextOutput(JSON.stringify(hasilCekGet))
        .setMimeType(ContentService.MimeType.JSON);
    } finally {
      lockGet.releaseLock();
    }
  }

  if (action === "proctor_unlock_device") {
    var propsU = PropertiesService.getScriptProperties();
    var lockU = LockService.getScriptLock();
    lockU.tryLock(15000);
    try {
      var dbU = bacaCloudDatabase_(propsU);
      var uidU = String(e.parameter.ujian_id || "").trim();
      var hwU = String(e.parameter.hw_id || "").trim();
      var noU = normalisasiNoPeserta_(e.parameter.no_peserta);
      if (dbU && uidU) {
        if (hwU && dbU.activeDevices && dbU.activeDevices[uidU]) {
          hapusIkatanPerangkat_(dbU.activeDevices[uidU], hwU, String(e.parameter.device_id || "").trim());
        }
        if (noU && dbU.activeSessions && dbU.activeSessions[uidU]) {
          delete dbU.activeSessions[uidU][noU];
        }
        simpanCloudDatabase_(propsU, dbU);
      }
      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        message: "Kunci perangkat dibuka."
      })).setMimeType(ContentService.MimeType.JSON);
    } finally {
      lockU.releaseLock();
    }
  }

  if (action === "mark_status") {
    var propsM = PropertiesService.getScriptProperties();
    var ujianIdM = String(e.parameter.ujian_id || "").trim();
    var mapelM = String(e.parameter.mapel || "").trim();
    var noM = normalisasiNoPeserta_(e.parameter.no || e.parameter.no_peserta);
    var disqM = String(e.parameter.disq || "0") === "1";

    if ((!ujianIdM && !mapelM) || !noM) {
      return ContentService.createTextOutput(JSON.stringify({
        status: "error",
        message: "ujian_id/mapel dan no wajib diisi"
      })).setMimeType(ContentService.MimeType.JSON);
    }
    try {
      var lockM = LockService.getScriptLock();
      lockM.tryLock(15000);
      try {
        catatStatusSesiCloud_(propsM, ujianIdM, mapelM, noM, disqM, {
          deviceId: e.parameter.device_id,
          hwId: e.parameter.hw_id,
          nama: e.parameter.nama
        });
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

    var mergedStatusSesi = JSON.parse(JSON.stringify(db.statusSesi || {}));
    try {
      var ssPub = SpreadsheetApp.getActiveSpreadsheet();
      var daftarUjianArr = db.daftarUjian || [];
      for (var uIdx = 0; uIdx < daftarUjianArr.length; uIdx++) {
        var uItem = daftarUjianArr[uIdx];
        if (!uItem || !uItem.id || !uItem.mapel) continue;
        var shMapel = ssPub.getSheetByName(String(uItem.mapel).trim() + " (" + String(uItem.kelas || "").trim() + ")") || ssPub.getSheetByName(String(uItem.mapel).trim());
        if (!shMapel || shMapel.getLastRow() < 2) continue;

        if (!mergedStatusSesi[uItem.id]) {
          mergedStatusSesi[uItem.id] = { submitted: [], disqualified: [] };
        }
        if (!Array.isArray(mergedStatusSesi[uItem.id].submitted)) {
          mergedStatusSesi[uItem.id].submitted = [];
        }
        if (!Array.isArray(mergedStatusSesi[uItem.id].disqualified)) {
          mergedStatusSesi[uItem.id].disqualified = [];
        }

        var lrMapel = shMapel.getLastRow();
        var colCount = Math.min(shMapel.getLastColumn(), 10);
        var valsMapel = shMapel.getRange(2, 1, lrMapel - 1, colCount).getValues();
        for (var rm = 0; rm < valsMapel.length; rm++) {
          var noRow = normalisasiNoPeserta_(valsMapel[rm][1]);
          if (!noRow) continue;
          if (mergedStatusSesi[uItem.id].submitted.map(normalisasiNoPeserta_).indexOf(noRow) === -1) {
            mergedStatusSesi[uItem.id].submitted.push(noRow);
          }
          var ketCurang = String(valsMapel[rm][9] || "").toUpperCase();
          if (ketCurang.indexOf("DISKUALIFIKASI") !== -1) {
            if (mergedStatusSesi[uItem.id].disqualified.map(normalisasiNoPeserta_).indexOf(noRow) === -1) {
              mergedStatusSesi[uItem.id].disqualified.push(noRow);
            }
          }
        }
      }
    } catch (syncSheetErr) {}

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
      statusSesi: mergedStatusSesi,
      statusSesiRev: db.statusSesiRev || 0,
      lastFreedPeserta: db.lastFreedPeserta || "",
      lastTransfer: db.lastTransfer || null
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