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
 *   Set Active to "No" (or delete the row) to remove someone's access immediately.
 *
 * ONE-TIME SETUP (sheet owner) – see README → "Sign-in and data protection".
 *   1. Open the existing "ATR Tiger Edit Service" project on https://script.google.com
 *      and replace all of its code with this file. Save.
 *   2. Choose the function "setupUsersTab" in the toolbar and press Run once. It creates the
 *      Users tab with an "admin" account; the admin password is shown in the execution log.
 *   3. Deploy → Manage deployments → ✏ → Version: New version → Deploy
 *      (Execute as: Me · Who has access: Anyone). The web-app URL stays the same.
 *   4. In the Google Sheet: File → Share → Publish to web → Stop publishing (every tab).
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
const PHOTO_FOLDER = 'Tiger monitoring database_Images'; // Drive folder for uploaded photos
const SESSION_HOURS = 12;                        // a sign-in lasts this long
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

    const user = checkToken_(req.token);
    if (!user) return json_({ ok: false, auth: true, error: 'Please sign in again.' });

    if (req.action === 'data') return json_(readData_(user));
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
  const exp = Date.now() + SESSION_HOURS * 3600 * 1000;
  return { ok: true, token: makeToken_(u.username, exp), user: u.username, role: u.role, exp: exp };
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
    const role = ci.r >= 0 && /edit|admin/i.test(String(v[i][ci.r])) ? 'edit' : 'view';
    return { username: String(v[i][ci.u]).trim(), password: String(v[i][ci.p]), role: role, active: active && String(v[i][ci.p]) !== '' };
  }
  return null;
}

// token = base64(username|expiry) . HMAC-SHA256 signature with a secret kept in Script Properties
function secret_() {
  const p = PropertiesService.getScriptProperties();
  let s = p.getProperty('TOKEN_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid(); p.setProperty('TOKEN_SECRET', s); }
  return s;
}
function sign_(payload) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payload, secret_()));
}
function makeToken_(username, exp) {
  const payload = Utilities.base64EncodeWebSafe(username + '|' + exp, Utilities.Charset.UTF_8);
  return payload + '.' + sign_(payload);
}
function checkToken_(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2 || !safeEqual_(sign_(parts[0]), parts[1])) return null;
  const body = Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString();
  const cut = body.lastIndexOf('|');
  const username = body.slice(0, cut), exp = Number(body.slice(cut + 1));
  if (!exp || Date.now() > exp) return null;
  const u = findUser_(username.toLowerCase()); // re-checked every time, so removing a user works at once
  return u && u.active ? u : null;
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
  const out = { ok: true, user: user.username, role: user.role, rows: sh.getDataRange().getDisplayValues() };
  const ps = ss.getSheetByName(PROFILES_SHEET);
  if (ps) out.profiles = ps.getDataRange().getDisplayValues();
  return out;
}

// ---------- write ----------
function writeRecord_(req, user) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME);
    if (!sh) return { ok: false, error: 'Sheet "' + SHEET_NAME + '" not found.' };
    const lastCol = sh.getLastColumn();
    const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
    const keyIdx = headers.indexOf(KEY_COLUMN);
    if (keyIdx < 0) return { ok: false, error: 'Column "' + KEY_COLUMN + '" not found.' };

    const lastRow = sh.getLastRow();
    const keys = lastRow > 1 ? sh.getRange(2, keyIdx + 1, lastRow - 1, 1).getDisplayValues().map(function (r) { return String(r[0]).trim(); }) : [];
    const values = Object.assign({}, req.values || {});
    let rowNum, key;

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

    if (req.photo && req.photo.data) {
      const folder = photoFolder_();
      const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss');
      const name = key + '.Photo.' + stamp + '.jpg';
      const blob = Utilities.newBlob(Utilities.base64Decode(req.photo.data), req.photo.mime || 'image/jpeg', name);
      const file = folder.createFile(blob);
      try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (err) { /* domain policy may block */ }
      const link = 'https://drive.google.com/open?id=' + file.getId();
      const old = req.keepOldPhotos && rowNum <= lastRow && headers.indexOf(PHOTO_URL_COLUMN) >= 0
        ? String(sh.getRange(rowNum, headers.indexOf(PHOTO_URL_COLUMN) + 1).getDisplayValue()).trim() : '';
      values[PHOTO_URL_COLUMN] = old ? old + ' ' + link : link;
      values[PHOTO_NAME_COLUMN] = PHOTO_FOLDER + '/' + name;
    }

    // write only the cells that were sent (other columns and formulas are left untouched)
    headers.forEach(function (h, c) {
      if (!Object.prototype.hasOwnProperty.call(values, h)) return;
      const v = values[h] == null ? '' : String(values[h]);
      const cell = sh.getRange(rowNum, c + 1);
      if (/^-?\d+(\.\d+)?$/.test(v)) cell.setValue(Number(v)); else cell.setValue(v);
    });
    if (req.action === 'add') sh.getRange(rowNum, keyIdx + 1).setValue(Number(key));

    console.log(user.username + ' ' + req.action + ' record ' + key);
    return { ok: true, key: key, row: rowNum, values: values };
  } finally {
    lock.releaseLock();
  }
}

function photoFolder_() {
  const it = DriveApp.getFoldersByName(PHOTO_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(PHOTO_FOLDER);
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

/** Signs everyone out at once (e.g. if a password leaked). */
function signOutEveryone() {
  PropertiesService.getScriptProperties().deleteProperty('TOKEN_SECRET');
  console.log('All sign-ins cancelled. Everyone must sign in again.');
}
