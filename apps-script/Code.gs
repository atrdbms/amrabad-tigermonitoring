/**
 * Amrabad Tiger Reserve – Tiger Monitoring Management System
 * Data + sign-in service. The website gets ALL its data from here, and only after a
 * staff member signs in with a username and password. The Google Sheet itself stays
 * private (it must NOT be "Published to the web").
 *
 * Staff accounts live in a tab named "Users" in the same spreadsheet:
 *     Username | Password | Role | Active
 *     admin    | ********  | edit | Yes
 *     dfo      | ********  | view | Yes
 *   Role "edit" can view, edit records and upload photos; role "view" can only view.
 *   The "Tiger photo upload" page needs no account: it can only add photos and never receives any tiger record.
 *   Set Active to "No" (or delete the row) to remove someone's access immediately.
 *
 * ONE-TIME SETUP (sheet owner) – see README → "Sign-in and data protection".
 *   1. Open the existing "ATR Tiger Data and Sign-in Service" project on https://script.google.com
 *      and replace all of its code with this file. Save.
 *   2. Choose the function "setupUsersTab" in the toolbar and press Run once. It creates the
 *      Users tab with an "admin" account; the admin password is shown in the execution log.
 *   3. Deploy → Manage deployments → ✏ → Version: New version → Deploy
 *      (Execute as: Me · Who has access: Anyone). The web-app URL stays the same.
 *   4. In the Google Sheet: File → Share → Publish to web → Stop publishing (every tab).
 *
 * TIGER IDENTIFICATION LINK (optional) – see README → "Automatic tiger identification".
 *   Photos uploaded on the "Tiger photo upload" page are saved in the Drive folder PHOTO_FOLDER_ID
 *   and listed in the "ID_Queue" tab. The Tiger Stripes ID server fetches them from here with
 *   the sync key (run setupIdentification once to create the tab and the key), and writes
 *   each result back: Waiting for biologist / Auto-identified / Confirmed by biologist.
 *
 * Passwords are never stored in this file or on GitHub. Keep the spreadsheet itself
 * shared only with people who may manage accounts.
 */

const SPREADSHEET_ID = '1zp2XweoeTHOcu0cUMAeN7ATfSpjXEQizUDLulQOtdIA'; // Tiger monitoring database
const SHEET_NAME = 'Sheet1';                     // tab that holds the records
const PROFILES_SHEET = 'Tiger_Profiles';         // optional tab: Tiger_ID | Profile_Photo_URL | Name | Remarks
const USERS_SHEET = 'Users';                     // staff accounts (see above)
const KEY_COLUMN = 'Sl_No';                      // unique number of each record
const PHOTO_URL_COLUMN = 'photo_URL';            // link written here after upload
const PHOTO_NAME_COLUMN = 'Photo';               // file name written here
const PHOTO_FOLDER = 'Tiger monitoring database_Images'; // used only if PHOTO_FOLDER_ID cannot be opened
const PHOTO_FOLDER_ID = '1pRDHI4WRgSfNqvJQh67wD7v1te63U5qt'; // Drive folder "Tiger_photos" for uploaded photos
const ID_QUEUE_SHEET = 'ID_Queue';               // photos sent to the Tiger Stripes ID server, with results
const ID_COLS = ['Queue_No', 'Sl_No', 'Drive_File_ID', 'File_Name', 'Side', 'Added_At', 'Added_By', 'Status',
  'Tiger_ID', 'Tiger_Code', 'Match_Points', 'Detail', 'ID_Image_No', 'Sheet_Tiger_Set', 'Updated_At'];
const PHOTO_INDEX_SHEET = 'Photo_Index';         // fingerprint of every saved photo, so the same photo is not saved twice
const INDEX_COLS = ['File_ID', 'Sl_No', 'Original_Hash', 'Saved_Hash', 'Added_At'];
const TIGER_ID_COLUMN = 'Tiger_ID';              // filled from a final identification if it is empty
const REVIEW_COLUMN = 'Review_Status';           // review of uploaded photos; the column is added by itself if it is missing
const REVIEW_BIOLOGIST = 'Pending with biologist'; // every photo from the Tiger photo upload page starts here
const REVIEW_ADMIN = 'Pending with admin';         // same words as reviewStates in config.js
const REVIEW_DONE = 'Reviewed';
const SESSION_HOURS = 12;                        // a sign-in lasts this long
const UPLOAD_MAX_PER_DAY = 2000;                 // photos accepted per day from the Tiger photo upload page (all staff together)
const UPLOAD_MAX_MB = 6;                         // largest photo accepted there (the page shrinks photos to about 1 MB)
const MAX_FAILED_LOGINS = 5;                     // after this many wrong passwords…
const LOCKOUT_MINUTES = 15;                      // …the username is blocked this long

function doGet() {
  return json_({ ok: true, message: 'ATR Tiger Monitoring service is running. Sign in on the website to see data.' });
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Bad request.' }); }
  try {
    if (req.action === 'login') return json_(login_(req));
    if (req.syncKey !== undefined) return json_(idServer_(req)); // the Tiger Stripes ID server

    if (req.scope === 'upload') return json_(uploadOnly_(req)); // Tiger photo upload page: no sign-in, can only add photos

    const user = checkToken_(req.token);
    if (!user) return json_({ ok: false, auth: true, error: 'Please sign in again.' });

    if (req.action === 'data') return json_(readData_(user));
    if (req.action === 'idStatus') return json_(idStatus_());
    if (req.action === 'add' || req.action === 'update') {
      if (user.role !== 'edit') return json_({ ok: false, error: 'Your account can view only, not edit.' });
      return json_(writeRecord_(req, user));
    }
    return json_({ ok: false, error: 'Unknown action.' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

// ---------- sign-in ----------
function login_(req) {
  const name = String(req.username || '').trim().toLowerCase();
  const pass = String(req.password || '');
  if (!name || !pass) return { ok: false, error: 'Enter your username and password.' };

  const cache = CacheService.getScriptCache();
  const failKey = 'fail_' + name;
  const fails = Number(cache.get(failKey) || 0);
  if (fails >= MAX_FAILED_LOGINS) return { ok: false, error: 'Too many wrong attempts. Try again after ' + LOCKOUT_MINUTES + ' minutes.' };

  const u = findUser_(name);
  if (!u || !u.active || !safeEqual_(u.password, pass)) {
    cache.put(failKey, String(fails + 1), LOCKOUT_MINUTES * 60);
    Utilities.sleep(800); // slow down guessing
    return { ok: false, error: 'Wrong username or password.' };
  }
  cache.remove(failKey);
  if (u.role === 'upload') return { ok: false, error: 'This account cannot open the database. Tiger photo upload needs no password.' };
  const exp = Date.now() + SESSION_HOURS * 3600 * 1000;
  return { ok: true, token: makeToken_(u, exp), user: u.username, role: u.role, exp: exp };
}

function findUser_(name) {
  const sh = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(USERS_SHEET);
  if (!sh) throw new Error('The "' + USERS_SHEET + '" tab is missing. Run setupUsersTab once in Apps Script.');
  const v = sh.getDataRange().getDisplayValues();
  const H = v[0].map(function (h) { return String(h).trim().toLowerCase(); });
  const ci = { u: H.indexOf('username'), p: H.indexOf('password'), r: H.indexOf('role'), a: H.indexOf('active') };
  if (ci.u < 0 || ci.p < 0) throw new Error('The Users tab needs columns Username and Password.');
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][ci.u]).trim().toLowerCase() !== name) continue;
    const active = ci.a < 0 ? true : !/^(no|n|false|0|inactive|disabled)$/i.test(String(v[i][ci.a]).trim());
    const r = ci.r >= 0 ? String(v[i][ci.r]) : '';
    // role "upload" was used for a short time; it must never open the database
    const role = /upload/i.test(r) ? 'upload' : /edit|admin/i.test(r) ? 'edit' : 'view';
    return { username: String(v[i][ci.u]).trim(), password: String(v[i][ci.p]), role: role, active: active && String(v[i][ci.p]) !== '' };
  }
  return null;
}

// token = base64(username|expiry|full) . HMAC-SHA256 signature with a secret kept in Script Properties.
// The account's password is part of what is signed, so changing it ends all its sign-ins at once.
function secret_() {
  const p = PropertiesService.getScriptProperties();
  let s = p.getProperty('TOKEN_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid(); p.setProperty('TOKEN_SECRET', s); }
  return s;
}
function sign_(payload, password) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payload + '\n' + password, secret_(), Utilities.Charset.UTF_8));
}
function makeToken_(u, exp) {
  const payload = Utilities.base64EncodeWebSafe(u.username + '|' + exp + '|full', Utilities.Charset.UTF_8);
  return payload + '.' + sign_(payload, u.password);
}
function checkToken_(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  let body;
  try { body = Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString(); } catch (err) { return null; }
  const m = body.match(/^(.*)\|(\d+)\|full$/);
  if (!m || Date.now() > Number(m[2])) return null;
  const u = findUser_(m[1].toLowerCase()); // re-checked every time, so removing a user works at once
  if (!u || !u.active || !safeEqual_(sign_(parts[0], u.password), parts[1])) return null;
  return u.role === 'upload' ? null : u;
}
function safeEqual_(a, b) {
  a = String(a); b = String(b);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

// ---------- read ----------
function readData_(user) {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) return { ok: false, error: 'Sheet "' + SHEET_NAME + '" not found.' };
  if (sheetHeaders_(sh).indexOf(REVIEW_COLUMN) < 0) {
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try { addReviewColumn_(sh); } finally { lock.releaseLock(); }
  }
  const out = { ok: true, user: user.username, role: user.role, rows: sh.getDataRange().getDisplayValues() };
  const ps = ss.getSheetByName(PROFILES_SHEET);
  if (ps) out.profiles = ps.getDataRange().getDisplayValues();
  return out;
}

// ---------- review of uploaded photos ----------
function sheetHeaders_(sh) {
  return sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(function (h) { return String(h).trim(); });
}
/** Adds the Review_Status column after the last one if it is not there yet. Call it with the script lock held. */
function addReviewColumn_(sh) {
  if (sheetHeaders_(sh).indexOf(REVIEW_COLUMN) >= 0) return;
  const last = sh.getLastColumn();
  if (last >= sh.getMaxColumns()) sh.insertColumnAfter(last);
  sh.getRange(1, last + 1).setValue(REVIEW_COLUMN).setFontWeight('bold');
}
/** Review status for a result of the Tiger Stripes system; '' = leave as it is. Same rule as stripesReview in app.js. */
function reviewFor_(status, detail) {
  const s = String(status || '').trim();
  if (/^waiting for admin$/i.test(s) || /administrator will decide/i.test(detail || '')) return REVIEW_ADMIN;
  if (/^(waiting to send|received|waiting for biologist|uncertain|auto-identified)$/i.test(s)) return REVIEW_BIOLOGIST;
  return /^(confirmed by biologist|new tiger|rejected|removed)$/i.test(s) ? REVIEW_DONE : '';
}
function setReview_(slNo, want) {
  if (!want) return;
  const sh = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME);
  const H = sheetHeaders_(sh), k = H.indexOf(KEY_COLUMN), rc = H.indexOf(REVIEW_COLUMN);
  if (k < 0 || rc < 0 || sh.getLastRow() < 2) return;
  const keys = sh.getRange(2, k + 1, sh.getLastRow() - 1, 1).getDisplayValues();
  for (let i = 0; i < keys.length; i++) {
    if (String(keys[i][0]).trim() !== String(slNo).trim()) continue;
    sh.getRange(i + 2, rc + 1).setValue(want);
    return;
  }
}

// ---------- "Tiger photo upload" page ----------
// Open to anyone who has the page, so it only takes in photos: nothing from the sheet is ever sent back.
const UPLOAD_FIELDS = ['date', 'monthCode', 'month', 'year', 'tiger', 'evid', 'division', 'range', 'section', 'beat', 'block',
  'compt', 'location', 'lat', 'lon', 'remarks'];  // columns this page may fill (see COL_ALIASES)
function uploadOnly_(req) {
  const sh = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME);
  if (!sh) return { ok: false, error: 'Sheet "' + SHEET_NAME + '" not found.' };
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(function (h) { return String(h).trim(); });
  const C = colNames_(headers);

  if (req.action === 'photoInfo') return { ok: true, headers: headers.filter(String) };
  if (req.action === 'photoKnown') {              // which of these photos are already saved? yes / no only
    const known = knownPhotos_(sh, headers);
    return { ok: true, known: (req.hashes || []).slice(0, 500).map(function (h) { return known[cleanHash_(h)] === true; }) };
  }
  if (req.action === 'add') {
    const data = req.photo && String(req.photo.data || '');
    if (!data) return { ok: false, error: 'No photo was received.' };
    if (data.length > UPLOAD_MAX_MB * 1024 * 1024 * 4 / 3) return { ok: false, error: 'The photo is too large.' };
    if (data.slice(0, 4) !== '/9j/') return { ok: false, error: 'Only JPG photos can be uploaded.' }; // how every JPEG starts in base64
    const hashes = [cleanHash_(req.hash), photoHash_(Utilities.base64Decode(data))];
    // "ok", so a photo waiting on a phone whose first try did get through is not reported as failed
    if (isKnown_(hashes, sh, headers)) return { ok: true, duplicate: true };
    if (!countUpload_()) return { ok: false, error: 'The daily limit of ' + UPLOAD_MAX_PER_DAY + ' photos has been reached. Please try again tomorrow.' };
    const values = {};
    UPLOAD_FIELDS.forEach(function (f) {
      if (!C[f] || !req.values || req.values[C[f]] == null) return;
      const v = String(req.values[C[f]]).slice(0, 300);
      values[C[f]] = /^\s*[=+@]/.test(v) ? "'" + v : v; // never let typed text become a sheet formula
    });
    values[REVIEW_COLUMN] = REVIEW_BIOLOGIST;
    const out = writeRecord_({ action: 'add', values: values, photo: { data: data, mime: 'image/jpeg' },
      identify: !!req.identify, side: req.side, hashes: hashes, refuseRepeat: true }, { username: 'Tiger photo upload' });
    return out.ok ? { ok: true, duplicate: !!out.duplicate } : out;
  }
  return { ok: false, error: 'This page can only upload photos.' };
}
// Counts today's photos; false when the daily limit is reached.
function countUpload_() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const p = PropertiesService.getScriptProperties();
    const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd');
    const was = String(p.getProperty('UPLOAD_COUNT') || '').split('|');
    const n = was[0] === today ? Number(was[1]) || 0 : 0;
    if (n >= UPLOAD_MAX_PER_DAY) return false;
    p.setProperty('UPLOAD_COUNT', today + '|' + (n + 1));
    return true;
  } finally {
    lock.releaseLock();
  }
}

// ---------- the same photo is not saved twice ----------
// A photo is recognised by its picture data only (SHA-256 without the EXIF and other information blocks), so a
// renamed copy, or one whose GPS was removed by the phone, is the same photo; two shots taken in the same second
// are not. upload/upload.js works out the same value (photoHash) from the original file. Because the website
// shrinks photos before sending them, the original's and the saved file's values are both kept.
function photoHash_(bytes) {
  const at = function (i) { return bytes[i] & 255; };
  let kept = [], p = 2, ok = at(0) === 0xFF && at(1) === 0xD8;
  while (ok && p + 4 <= bytes.length) {
    if (at(p) !== 0xFF) { ok = false; break; }
    const m = at(p + 1);
    if (m === 0xFF) { p++; continue; }
    if (m === 0xDA) { kept = kept.concat(bytes.slice(p)); break; }   // the picture itself, up to the end
    const next = p + 2 + at(p + 2) * 256 + at(p + 3);
    if (!(m >= 0xE0 && m <= 0xEF) && m !== 0xFE) kept = kept.concat(bytes.slice(p, next));
    p = next;
  }
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, ok && kept.length ? kept : bytes)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
function cleanHash_(h) { return /^[0-9a-f]{64}$/.test(String(h || '')) ? String(h) : ''; }
function photoIndex_(create) {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sh = ss.getSheetByName(PHOTO_INDEX_SHEET);
  if (!sh && create) {
    sh = ss.insertSheet(PHOTO_INDEX_SHEET);
    sh.getRange(1, 1, 1, INDEX_COLS.length).setValues([INDEX_COLS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}
function indexRows_() {
  const ix = photoIndex_(false);
  return ix && ix.getLastRow() > 1 ? ix.getRange(2, 1, ix.getLastRow() - 1, INDEX_COLS.length).getValues() : [];
}
function addToIndex_(rows) {
  if (!rows.length) return;
  const ix = photoIndex_(true);
  ix.getRange(ix.getLastRow() + 1, 1, rows.length, INDEX_COLS.length).setValues(rows);
}
/** Drive file id -> Sl_No, for every photo linked in the records. */
function linkedPhotos_(sh, headers) {
  const last = sh.getLastRow(), k = headers.indexOf(KEY_COLUMN), u = headers.indexOf(PHOTO_URL_COLUMN), out = {};
  if (last < 2 || k < 0 || u < 0) return out;
  const keys = sh.getRange(2, k + 1, last - 1, 1).getDisplayValues(), urls = sh.getRange(2, u + 1, last - 1, 1).getDisplayValues();
  urls.forEach(function (r, i) {
    (String(r[0]).match(/(?:\/d\/|[?&]id=)[\w-]{20,}/g) || []).forEach(function (m) { out[m.replace(/^(\/d\/|[?&]id=)/, '')] = keys[i][0]; });
  });
  return out;
}
/** Fingerprints of photos that are still linked in a record (a photo whose record was deleted may be uploaded again). */
function knownPhotos_(sh, headers) {
  const linked = linkedPhotos_(sh, headers), known = {};
  indexRows_().forEach(function (r) {
    if (!Object.prototype.hasOwnProperty.call(linked, r[0])) return;
    [r[2], r[3]].forEach(function (h) { if (h) known[h] = true; });
  });
  return known;
}
function isKnown_(hashes, sh, headers) {
  const known = knownPhotos_(sh, headers);
  return hashes.some(function (h) { return h && known[h] === true; });
}
/**
 * RUN BY HAND ONCE: reads the photos saved before this check existed, so they are recognised too, and lists photos
 * that are already in the sheet more than once. Nothing is deleted. Stops after about 5 minutes; if the log says some
 * are left, press Run again (it carries on from there).
 */
function indexOldPhotos() {
  const started = Date.now();
  const sh = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME);
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(function (h) { return String(h).trim(); });
  const linked = linkedPhotos_(sh, headers), done = {};
  indexRows_().forEach(function (r) { done[r[0]] = true; });
  const todo = Object.keys(linked).filter(function (id) { return !done[id]; });
  let rows = [], n = 0, bad = 0;
  const save = function () {
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try { addToIndex_(rows); rows = []; } finally { lock.releaseLock(); }
  };
  for (; n < todo.length && Date.now() - started < 280000; n++) {
    let h = '';
    try { h = photoHash_(DriveApp.getFileById(todo[n]).getBlob().getBytes()); } catch (err) { bad++; }
    rows.push([todo[n], linked[todo[n]], '', h, new Date()]);
    if (rows.length >= 20) save();
  }
  save();
  console.log(n + ' photos checked now' + (bad ? ' (' + bad + ' could not be opened)' : '') + '. ' +
    (todo.length - n ? (todo.length - n) + ' are left: press Run again.' : 'Finished: all photos are checked.'));
  const by = {};
  indexRows_().forEach(function (r) { if (r[3] && linked[r[0]] !== undefined) (by[r[3]] = by[r[3]] || []).push(linked[r[0]]); });
  const twice = Object.keys(by).filter(function (h) { return by[h].length > 1; });
  console.log(twice.length ? 'Same photo saved more than once, Sl_No:  ' + twice.map(function (h) { return by[h].join(' = '); }).join('  |  ') : 'No repeated photos found so far.');
}

// ---------- write ----------
function writeRecord_(req, user) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME);
    if (!sh) return { ok: false, error: 'Sheet "' + SHEET_NAME + '" not found.' };
    addReviewColumn_(sh);
    const lastCol = sh.getLastColumn();
    const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
    const keyIdx = headers.indexOf(KEY_COLUMN);
    if (keyIdx < 0) return { ok: false, error: 'Column "' + KEY_COLUMN + '" not found.' };

    const lastRow = sh.getLastRow();
    const keys = lastRow > 1 ? sh.getRange(2, keyIdx + 1, lastRow - 1, 1).getDisplayValues().map(function (r) { return String(r[0]).trim(); }) : [];
    const values = Object.assign({}, req.values || {});
    let rowNum, key, queued = null;

    if (req.action === 'add') {
      const max = keys.reduce(function (m, k) { return Math.max(m, Number(k) || 0); }, 0);
      key = String(max + 1);
      values[KEY_COLUMN] = key;
      rowNum = lastRow + 1;
    } else {
      key = String(req.key).trim();
      const i = keys.indexOf(key);
      if (i < 0) return { ok: false, error: 'Record ' + key + ' not found in the sheet.' };
      rowNum = i + 2;
      delete values[KEY_COLUMN];
    }

    let indexed = null;
    if (req.photo && req.photo.data) {
      // checked again while the lock is held, in case two people send the same photo at the same time
      if (req.refuseRepeat && isKnown_(req.hashes, sh, headers)) return { ok: true, duplicate: true };
      const bytes = Utilities.base64Decode(req.photo.data);
      const folder = photoFolder_();
      const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss');
      const name = key + '.Photo.' + stamp + '.jpg';
      const blob = Utilities.newBlob(bytes, req.photo.mime || 'image/jpeg', name);
      const file = folder.createFile(blob);
      try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (err) { /* domain policy may block */ }
      const link = 'https://drive.google.com/open?id=' + file.getId();
      const old = req.keepOldPhotos && rowNum <= lastRow && headers.indexOf(PHOTO_URL_COLUMN) >= 0
        ? String(sh.getRange(rowNum, headers.indexOf(PHOTO_URL_COLUMN) + 1).getDisplayValue()).trim() : '';
      values[PHOTO_URL_COLUMN] = old ? old + ' ' + link : link;
      values[PHOTO_NAME_COLUMN] = folder.getName() + '/' + name;
      const h = req.hashes || ['', photoHash_(bytes)];
      indexed = [file.getId(), key, h[0], h[1], new Date()];
      if (req.identify) queued = enqueueForId_(key, file, req.side, user);
    }

    // write only the cells that were sent (other columns and formulas are left untouched)
    headers.forEach(function (h, c) {
      if (!Object.prototype.hasOwnProperty.call(values, h)) return;
      const v = values[h] == null ? '' : String(values[h]);
      const cell = sh.getRange(rowNum, c + 1);
      if (/^-?\d+(\.\d+)?$/.test(v)) cell.setValue(Number(v)); else cell.setValue(v);
    });
    if (req.action === 'add') sh.getRange(rowNum, keyIdx + 1).setValue(Number(key));
    if (indexed) addToIndex_([indexed]);

    console.log(user.username + ' ' + req.action + ' record ' + key);
    return { ok: true, key: key, row: rowNum, values: values, queued: queued };
  } finally {
    lock.releaseLock();
  }
}

function photoFolder_() {
  try {
    return DriveApp.getFolderById(PHOTO_FOLDER_ID);
  } catch (err) {
    // This Google account cannot open the Tiger_photos folder (not shared with it as Editor):
    // keep saving photos in the old folder so uploads do not stop.
    console.warn('Cannot open folder ' + PHOTO_FOLDER_ID + ': ' + err);
    const it = DriveApp.getFoldersByName(PHOTO_FOLDER);
    return it.hasNext() ? it.next() : DriveApp.createFolder(PHOTO_FOLDER);
  }
}

// ---------- tiger identification queue ----------
function idSheet_(create) {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sh = ss.getSheetByName(ID_QUEUE_SHEET);
  if (!sh && create) {
    sh = ss.insertSheet(ID_QUEUE_SHEET);
    sh.getRange(1, 1, 1, ID_COLS.length).setValues([ID_COLS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}
function idRows_(sh) {
  const v = sh.getDataRange().getDisplayValues();
  const H = v[0].map(function (h) { return String(h).trim(); });
  const c = {}; ID_COLS.forEach(function (k) { c[k] = H.indexOf(k); });
  return { v: v, c: c };
}
function enqueueForId_(key, file, side, user) {
  const sh = idSheet_(true);
  const last = sh.getLastRow();
  const nums = last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(function (r) { return Number(r[0]) || 0; }) : [];
  const q = nums.reduce(function (m, n) { return Math.max(m, n); }, 0) + 1;
  const s = /^l/i.test(side || '') ? 'Left' : /^r/i.test(side || '') ? 'Right' : '';
  const row = {};
  row.Queue_No = q; row.Sl_No = key; row.Drive_File_ID = file.getId(); row.File_Name = file.getName(); row.Side = s;
  row.Added_At = new Date(); row.Added_By = user.username; row.Status = 'Waiting to send'; row.Updated_At = new Date();
  const H = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
  sh.getRange(last + 1, 1, 1, H.length).setValues([H.map(function (h) { return row[h] === undefined ? '' : row[h]; })]);
  return q;
}
/** Last 300 entries, newest first, for the "Identification results" table on the website. */
function idStatus_() {
  const sh = idSheet_(false);
  if (!sh || sh.getLastRow() < 2) return { ok: true, rows: [] };
  const t = idRows_(sh), out = [];
  for (let i = t.v.length - 1; i >= 1 && out.length < 300; i--) {
    const o = {};
    ID_COLS.forEach(function (k) { if (t.c[k] >= 0 && k !== 'Drive_File_ID') o[k] = t.v[i][t.c[k]]; });
    out.push(o);
  }
  return { ok: true, rows: out };
}

// Requests from the Tiger Stripes ID server (no staff sign-in; checked with the sync key).
function idServer_(req) {
  const key = PropertiesService.getScriptProperties().getProperty('ID_SYNC_KEY');
  if (!key || !safeEqual_(key, req.syncKey)) { Utilities.sleep(800); return { ok: false, error: 'Wrong sync key.' }; }
  const sh = idSheet_(false);
  if (!sh) return { ok: false, error: 'The ' + ID_QUEUE_SHEET + ' tab is missing. Run setupIdentification once.' };
  const t = idRows_(sh), c = t.c;
  const find = function (q) { for (let i = 1; i < t.v.length; i++) if (Number(t.v[i][c.Queue_No]) === Number(q)) return i; return -1; };

  if (req.action === 'idPending') {
    const limit = Math.min(Number(req.limit) || 20, 50), items = [];
    let recs = null, RC = {};
    for (let i = 1; i < t.v.length && items.length < limit; i++) {
      if (String(t.v[i][c.Status]).trim() !== 'Waiting to send') continue;
      if (!recs) { recs = recordsByKey_(); RC = colNames_(Object.keys(recs[Object.keys(recs)[0]] || {})); }
      const r = recs[String(t.v[i][c.Sl_No]).trim()] || {};
      const g = function (k) { return RC[k] ? r[RC[k]] || '' : ''; };
      items.push({ queueNo: Number(t.v[i][c.Queue_No]), slNo: t.v[i][c.Sl_No], fileId: t.v[i][c.Drive_File_ID],
        side: t.v[i][c.Side], addedBy: t.v[i][c.Added_By], date: g('date'), lat: g('lat'), lon: g('lon'),
        range: g('range'), beat: g('beat'), compt: g('compt'), location: g('location') });
    }
    return { ok: true, items: items };
  }
  if (req.action === 'idPhoto') {
    const i = find(req.queueNo);
    if (i < 0) return { ok: false, gone: true, error: 'No such queue entry.' };
    let blob;
    try { blob = DriveApp.getFileById(t.v[i][c.Drive_File_ID]).getBlob(); }
    catch (err) { return { ok: false, gone: true, error: 'The photo is missing from Google Drive.' }; }
    return { ok: true, name: t.v[i][c.File_Name], mime: blob.getContentType(), data: Utilities.base64Encode(blob.getBytes()) };
  }
  if (req.action === 'idExport') return idExport_(req, sh);
  if (req.action === 'idUpdate') {
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      const i = find(req.queueNo);
      if (i < 0) return { ok: false, error: 'No such queue entry.' };
      const row = i + 1;
      const set = function (k, v) { if (c[k] >= 0) sh.getRange(row, c[k] + 1).setValue(v == null ? '' : v); };
      set('Status', req.status); set('Tiger_ID', req.tigerId); set('Tiger_Code', req.tigerCode);
      set('Match_Points', req.points); set('Detail', req.detail); set('ID_Image_No', req.imageNo); set('Updated_At', new Date());
      const was = String(t.v[i][c.Sheet_Tiger_Set] || '').trim();
      const now = setRecordTiger_(t.v[i][c.Sl_No], was, req.final && req.tigerId ? String(req.tigerId) : '');
      if (now !== null) set('Sheet_Tiger_Set', now);
      setReview_(t.v[i][c.Sl_No], reviewFor_(req.status, req.detail));
      return { ok: true };
    } finally {
      lock.releaseLock();
    }
  }
  return { ok: false, error: 'Unknown action.' };
}
// Sheet columns by meaning (same names the website understands; case, spaces and _ ignored).
const COL_ALIASES = {
  date: ['Date', 'Date of Capture', 'Capture Date'], monthCode: ['Month_Code', 'Month Code'], month: ['Month'], year: ['Year'],
  tiger: ['Tiger_ID', 'Tiger ID', 'TigerID'], evid: ['Tiger_evid', 'Tiger Evidence', 'Evidence'], division: ['Division'],
  range: ['Range', 'Range Name'], section: ['Section'], beat: ['Beat', 'Beat Name'], block: ['Block'],
  compt: ['Compt_No', 'Compt No', 'Compartment', 'Compt'], location: ['Location'], lat: ['Latitude', 'Lat'],
  lon: ['Longitude', 'Long', 'Lon'], remarks: ['Remarks', 'Remark']
};
function colNames_(headers) {
  const norm = function (x) { return String(x).toLowerCase().replace(/[\s_.]/g, ''); };
  const out = {};
  Object.keys(COL_ALIASES).forEach(function (k) {
    const al = COL_ALIASES[k].map(norm);
    const h = headers.find(function (x) { return al.indexOf(norm(x)) >= 0; });
    if (h) out[k] = h;
  });
  return out;
}
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// A photo identified by biologists in the Tiger Stripes system that did not come from this
// website: add it as a new record (with the photo saved in Drive) and list it in ID_Queue.
function idExport_(req, qsh) {
  const sh = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME);
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
  const C = colNames_(headers);
  const v = {};
  const put = function (k, val) { if (C[k] && val !== undefined && val !== null && String(val) !== '') v[C[k]] = String(val); };
  const m = String(req.date || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  put('date', req.date);
  if (m) { put('monthCode', Number(m[2])); put('month', MONTH_NAMES[Number(m[2]) - 1]); put('year', m[3]); }
  put('tiger', req.tigerId); put('evid', 'CT_image'); put('range', req.range); put('beat', req.beat); put('compt', req.compt);
  put('location', req.location); put('lat', req.lat); put('lon', req.lon);
  put('remarks', 'Identified in Tiger Stripes ID system (photo #' + req.imageNo + (req.tigerCode ? ', ' + req.tigerCode : '') +
    (req.camera ? ', camera ' + req.camera : '') + ')');
  // Division / Section / Block: copy from an existing record in the same compartment (or beat)
  const recs = recordsByKey_();
  const same = function (r, k, val) { return C[k] && val && String(r[C[k]]).trim().toLowerCase() === String(val).trim().toLowerCase(); };
  const keys = Object.keys(recs);
  let like = null;
  for (let i = keys.length - 1; i >= 0 && !like; i--) { const r = recs[keys[i]]; if (same(r, 'compt', req.compt) && same(r, 'range', req.range)) like = r; }
  for (let i = keys.length - 1; i >= 0 && !like; i--) { const r = recs[keys[i]]; if (same(r, 'beat', req.beat) && same(r, 'range', req.range)) like = r; }
  if (like) ['division', 'section', 'block'].forEach(function (k) { if (C[k] && like[C[k]]) v[C[k]] = like[C[k]]; });

  v[REVIEW_COLUMN] = reviewFor_(req.status, req.detail);
  const add = { action: 'add', values: v };
  if (req.photo) add.photo = { data: req.photo, mime: 'image/jpeg' };
  const out = writeRecord_(add, { username: 'tiger-stripes' });
  if (!out.ok) return out;
  const link = String(out.values[PHOTO_URL_COLUMN] || '');
  const fid = (link.match(/id=([\w-]+)/) || [])[1] || '';

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const last = qsh.getLastRow();
    const nums = last > 1 ? qsh.getRange(2, 1, last - 1, 1).getValues().map(function (r) { return Number(r[0]) || 0; }) : [];
    const q = nums.reduce(function (a, n) { return Math.max(a, n); }, 0) + 1;
    const row = { Queue_No: q, Sl_No: out.key, Drive_File_ID: fid, File_Name: out.values[PHOTO_NAME_COLUMN] || '', Side: '',
      Added_At: new Date(), Added_By: 'Tiger Stripes system', Status: req.status || '', Tiger_ID: req.tigerId || '',
      Tiger_Code: req.tigerCode || '', Match_Points: req.points == null ? '' : req.points, Detail: req.detail || '',
      ID_Image_No: req.imageNo, Sheet_Tiger_Set: req.tigerId || '', Updated_At: new Date() };
    const H = qsh.getRange(1, 1, 1, qsh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
    qsh.getRange(last + 1, 1, 1, H.length).setValues([H.map(function (h) { return row[h] === undefined ? '' : row[h]; })]);
    return { ok: true, queueNo: q, slNo: out.key };
  } finally {
    lock.releaseLock();
  }
}

function recordsByKey_() {
  const v = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME).getDataRange().getDisplayValues();
  const H = v[0].map(function (h) { return String(h).trim(); });
  const k = H.indexOf(KEY_COLUMN), out = {};
  for (let i = 1; i < v.length; i++) {
    const o = {}; H.forEach(function (h, j) { o[h] = v[i][j]; });
    out[String(v[i][k]).trim()] = o;
  }
  return out;
}
// Put the identified tiger into the record's Tiger_ID cell, but only if staff left it empty
// (or "Unknown"), or if it still holds what this link wrote before. Returns what the cell now
// holds from this link ('' = nothing), or null if nothing changed.
function setRecordTiger_(slNo, was, want) {
  if (want === was) return null;
  const sh = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME);
  const H = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
  const k = H.indexOf(KEY_COLUMN), tc = H.indexOf(colNames_(H).tiger || TIGER_ID_COLUMN);
  if (k < 0 || tc < 0) return null;
  const keys = sh.getRange(2, k + 1, Math.max(sh.getLastRow() - 1, 1), 1).getDisplayValues();
  let row = -1;
  for (let i = 0; i < keys.length; i++) if (String(keys[i][0]).trim() === String(slNo).trim()) { row = i + 2; break; }
  if (row < 0) return null;
  const cell = sh.getRange(row, tc + 1);
  const cur = String(cell.getDisplayValue()).trim();
  const free = cur === '' || /^(unknown|not identified|pending|na|n\/a|-+|\?)$/i.test(cur) || (was && cur === was);
  if (!free) return was ? '' : null; // staff typed their own Tiger_ID: never overwrite it
  cell.setValue(want);
  return want;
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// ---------- run once by hand ----------
/** Creates the Users tab with an "admin" account. The password appears in the execution log. */
function setupUsersTab() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  if (ss.getSheetByName(USERS_SHEET)) { console.log('The Users tab already exists – add or change accounts there.'); return; }
  const sh = ss.insertSheet(USERS_SHEET);
  const pw = Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  sh.getRange(1, 1, 2, 4).setValues([['Username', 'Password', 'Role', 'Active'], ['admin', pw, 'edit', 'Yes']]);
  sh.getRange(1, 1, 1, 4).setFontWeight('bold');
  sh.setFrozenRows(1);
  console.log('Users tab created. Sign in on the website as  admin  with password  ' + pw);
}

/**
 * Run once to switch on the tiger identification link: creates the ID_Queue tab and a sync
 * key, and checks that this Google account can save into the Tiger_photos folder.
 * Copy the sync key from the execution log into the ID server's settings (ATR_SHEET_SYNC_KEY).
 */
function setupIdentification() {
  idSheet_(true);
  const p = PropertiesService.getScriptProperties();
  let k = p.getProperty('ID_SYNC_KEY');
  if (!k) { k = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''); p.setProperty('ID_SYNC_KEY', k); }
  try {
    const f = DriveApp.getFolderById(PHOTO_FOLDER_ID);
    const test = f.createFile('access-test.txt', 'ok');
    test.setTrashed(true);
    console.log('OK: photos will be saved in the Drive folder "' + f.getName() + '".');
  } catch (err) {
    console.log('PROBLEM: this Google account cannot save into the Tiger_photos folder. Share that folder with this account as Editor, then run setupIdentification again. (' + err + ')');
  }
  console.log('ID_Queue tab is ready. Sync key for the ID server (ATR_SHEET_SYNC_KEY):  ' + k);
}

/** Signs everyone out at once (e.g. if a password leaked). */
function signOutEveryone() {
  PropertiesService.getScriptProperties().deleteProperty('TOKEN_SECRET');
  console.log('All sign-ins cancelled. Everyone must sign in again.');
}
