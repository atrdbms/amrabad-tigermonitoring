/* Amrabad Tiger Reserve – Tiger photo upload
 * Opened from its own icon on the ATR-DBMS main window. Staff sign in here with an account that may upload
 * (role "upload" or "edit" in the Users tab). The sign-in given to this page can only add photos: the
 * service (apps-script/Code.gs) refuses to send it any tiger record. */
(function () {
  "use strict";
  const CFG = window.ATR_CONFIG, API = CFG.apiUrl;
  const { MONTHS, $, esc, natural, findColumn, parseCoord, parseDate, resizeToDataUrl, postPrivate } = window.ATR_SHARED;

  // ---------- sign-in (upload only) ----------
  // Kept on this device so photos can be added without internet; the ATR-DBMS app sends them later with the
  // same sign-in. The service gives it 60 days and this page asks again after 30, so photos waiting on a
  // phone always have at least 30 days to go through.
  const KEY = "atr_upload_session", KEEP_MS = 30 * 864e5;
  let sess = null, info = null;
  function readSession() {
    try { const s = JSON.parse(localStorage.getItem(KEY) || "null"); return s && s.token && s.scope === "upload" && s.exp - Date.now() > KEEP_MS ? s : null; } catch (e) { return null; }
  }
  // Normal fetch, so the Android app keeps a photo that could not be sent and uploads it later.
  async function api(action, extra = {}) {
    const res = await fetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(Object.assign({ action, token: sess && sess.token }, extra)) });
    const out = await res.json();
    if (out.auth) { signOut(out.error); throw new Error(out.error || "Please sign in again."); }
    return out;
  }
  function signOut(msg) {
    sess = null; info = null;
    try { localStorage.removeItem(KEY); } catch (e) { /* storage blocked */ }
    document.body.classList.add("locked");
    $("#loginPass").value = ""; $("#loginMsg").textContent = msg || ""; $("#loginMsg").className = msg ? "small err" : "small";
  }
  async function doLogin(ev) {
    ev.preventDefault();
    const msg = $("#loginMsg");
    $("#loginBtn").disabled = true; msg.className = "small"; msg.textContent = "Signing in…";
    try {
      const out = await postPrivate(API, { action: "login", scope: "upload", username: $("#loginUser").value.trim(), password: $("#loginPass").value });
      if (!out.ok) throw new Error(out.error || "Sign-in failed.");
      // An older service ignores "scope" and would give a sign-in that can read everything: do not keep it.
      if (out.scope !== "upload") throw new Error("Photo upload is not switched on yet. The Google script needs its new version (see README → Tiger photo upload).");
      sess = { token: out.token, user: out.user, scope: out.scope, exp: out.exp };
      try { localStorage.setItem(KEY, JSON.stringify(sess)); } catch (e) { /* this visit only */ }
      $("#loginPass").value = ""; msg.textContent = "";
      open();
    } catch (err) {
      msg.textContent = err.message; msg.className = "small err";
    } finally { $("#loginBtn").disabled = false; }
  }
  function open() {
    document.body.classList.remove("locked");
    $("#whoami").textContent = "👤 " + sess.user;
    loadInfo();
  }
  // Column names of the sheet (no records)
  async function loadInfo() {
    try {
      const out = await api("photoInfo");
      if (!out.ok) throw new Error(out.error || "Could not connect to the sheet.");
      info = out; $("#upPickMsg").textContent = "";
      return true;
    } catch (err) {
      $("#upPickMsg").textContent = /fetch/i.test(err.message) ? "No internet. Open this page once with internet, then it also works offline." : err.message;
      return false;
    }
  }

  // ---------- bulk upload: a folder of camera trap photos → Drive + new sheet rows ----------
  // The page never receives tiger records: the sign-in here can only add photos.
  // Reads the date and GPS from each JPEG's EXIF, finds Division/Range/Section/Beat/Block/Compt
  // from the boundary KMLs, shows an editable preview, then saves each photo with the
  // existing Apps Script "add" action (one new row per photo, Sl_No = next number).
  const up = { rows: [], skipped: [], busy: false, stop: false };
  const UP_DONE_KEY = "atr_uploaded_files";

  // Minimal EXIF reader: DateTimeOriginal / DateTime and GPS latitude / longitude.
  async function readExif(file) {
    const buf = await file.slice(0, 512 * 1024).arrayBuffer();
    const dv = new DataView(buf);
    if (dv.byteLength < 4 || dv.getUint16(0) !== 0xFFD8) return {};
    let p = 2;
    while (p + 4 <= dv.byteLength) {
      if (dv.getUint8(p) !== 0xFF) return {};
      const marker = dv.getUint8(p + 1), len = dv.getUint16(p + 2);
      if (marker === 0xDA || marker === 0xD9) return {};
      if (marker === 0xE1 && p + 10 <= dv.byteLength && dv.getUint32(p + 4) === 0x45786966) return parseTiff(dv, p + 10);
      p += 2 + len;
    }
    return {};
  }
  function parseTiff(dv, t) {
    const le = dv.getUint16(t) === 0x4949;
    const u16 = (o) => dv.getUint16(o, le), u32 = (o) => dv.getUint32(o, le);
    const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
    function readIfd(off) {
      const out = {};
      if (t + off + 2 > dv.byteLength) return out;
      const n = u16(t + off);
      for (let i = 0; i < n; i++) {
        const e = t + off + 2 + i * 12;
        if (e + 12 > dv.byteLength) break;
        const tag = u16(e), type = u16(e + 2), cnt = u32(e + 4);
        const sz = (SIZE[type] || 1) * cnt;
        const vo = sz <= 4 ? e + 8 : t + u32(e + 8);
        if (vo + sz > dv.byteLength) continue;
        if (type === 2) { let s = ""; for (let k = 0; k < cnt; k++) { const c = dv.getUint8(vo + k); if (!c) break; s += String.fromCharCode(c); } out[tag] = s.trim(); }
        else if (type === 5 || type === 10) { const a = []; for (let k = 0; k < cnt; k++) { const d = u32(vo + k * 8 + 4); a.push(d ? u32(vo + k * 8) / d : 0); } out[tag] = a; }
        else if (type === 3) out[tag] = u16(vo);
        else if (type === 4) out[tag] = u32(vo);
      }
      return out;
    }
    const ifd0 = readIfd(u32(t + 4));
    const exif = ifd0[0x8769] ? readIfd(ifd0[0x8769]) : {};
    const gps = ifd0[0x8825] ? readIfd(ifd0[0x8825]) : {};
    const res = { when: exif[0x9003] || exif[0x9004] || ifd0[0x0132] || "", camera: [ifd0[0x010F], ifd0[0x0110]].filter(Boolean).join(" ") };
    const dms = (a) => (Array.isArray(a) && a.length >= 1 ? a[0] + (a[1] || 0) / 60 + (a[2] || 0) / 3600 : NaN);
    let lat = dms(gps[2]), lon = dms(gps[4]);
    if (/S/i.test(gps[1] || "")) lat = -lat;
    if (/W/i.test(gps[3] || "")) lon = -lon;
    if (isFinite(lat) && isFinite(lon) && (lat || lon)) { res.lat = lat; res.lon = lon; }
    return res;
  }
  // "2024:05:12 06:31:10" → {y,m,d,time}; falls back to a date in the file name (IMG_20240512_…, 2024-05-12 …)
  function exifDate(when, name) {
    let m = String(when || "").match(/^(\d{4})[:\-/](\d{2})[:\-/](\d{2})[ T]?(\d{2}:\d{2}(?::\d{2})?)?/);
    if (!m || +m[1] < 1990) m = String(name || "").match(/(20\d{2})[-_.]?([01]\d)[-_.]?([0-3]\d)(?:[-_ T]?([0-2]\d)[-_.:]?([0-5]\d)[-_.:]?([0-5]\d))?/);
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const time = m[4] && m[4].includes(":") ? m[4] : m[4] ? `${m[4]}:${m[5]}:${m[6]}` : "";
    return { y, m: mo, d, time };
  }
  const pad2 = (n) => String(n).padStart(2, "0");
  const fmtDate = (d) => (d ? `${pad2(d.d)}/${pad2(d.m)}/${d.y}` : "");
  const validLL = (lat, lon) => lat > 8 && lat < 38 && lon > 68 && lon < 98;

  // Boundary polygons for the location lookup (same KML files as the map, see config.js → kmlLayers).
  let boundaryIndex = null;
  function loadBoundaries() {
    if (boundaryIndex) return boundaryIndex;
    boundaryIndex = Promise.all((CFG.kmlLayers || []).map((k) => fetch(new URL("../" + k.url, location.href)).then((r) => (r.ok ? r.text() : "")).catch(() => "")))
      .then((texts) => texts.map((text) => {
        if (!text) return [];
        const doc = new DOMParser().parseFromString(text, "text/xml");
        return [...doc.getElementsByTagName("Placemark")].map((pm) => {
          const data = {};
          pm.querySelectorAll("ExtendedData Data, ExtendedData SimpleData").forEach((d) => { data[String(d.getAttribute("name")).toUpperCase()] = (d.querySelector("value") || d).textContent.trim(); });
          const polys = [...pm.getElementsByTagName("Polygon")].map((pg) => {
            const ring = (el) => (el ? el.textContent.trim().split(/\s+/).map((x) => x.split(",").map(Number)).filter((a) => isFinite(a[0]) && isFinite(a[1])) : []);
            return { outer: ring(pg.querySelector("outerBoundaryIs coordinates")), holes: [...pg.querySelectorAll("innerBoundaryIs coordinates")].map(ring) };
          }).filter((p) => p.outer.length > 2);
          const xs = polys.flatMap((p) => p.outer.map((c) => c[0])), ys = polys.flatMap((p) => p.outer.map((c) => c[1]));
          return { data, polys, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
        }).filter((f) => f.polys.length);
      }))
      // finest layer first (most features), so a Compartment answer wins over a Beat / Section / Range one
      .then((layers) => layers.filter((l) => l.length).sort((a, b) => b.length - a.length));
    return boundaryIndex;
  }
  function ringHas(x, y, ring) {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) c = !c;
    }
    return c;
  }
  const BOUNDARY_FIELDS = { division: ["DIVISION"], range: ["RANGE"], section: ["SECTION"], beat: ["BEAT"], block: ["BLOCK"], compt: ["COMP_NEW", "COMPT_NO", "COMPT", "COMPARTMENT", "COMP_NO"] };
  function lookupPlace(layers, lat, lon) {
    const out = Object.fromEntries(Object.keys(BOUNDARY_FIELDS).map((k) => [k, ""]));
    if (!validLL(lat, lon)) return out;
    for (const layer of layers) {
      const f = layer.find((f) => lon >= f.box[0] && lon <= f.box[2] && lat >= f.box[1] && lat <= f.box[3] &&
        f.polys.some((p) => ringHas(lon, lat, p.outer) && !p.holes.some((h) => ringHas(lon, lat, h))));
      if (!f) continue;
      for (const [k, keys] of Object.entries(BOUNDARY_FIELDS)) {
        if (out[k]) continue;
        const key = keys.find((x) => f.data[x]);
        if (key) out[k] = f.data[key];
      }
    }
    return out;
  }

  // Columns written for each photo: [row field, sheet column]
  function uploadColumns() {
    const H = info.headers, C = CFG.columns;
    const c = Object.fromEntries(Object.keys(C).map((k) => [k, findColumn(H, C[k])]));
    const find = (re) => H.find((h) => re.test(h));
    return {
      date: c.date, monthCode: find(/^month_?code$/i), month: c.month, year: c.year,
      evid: c.evidence, tiger: c.tigerId, division: c.division, range: c.range, section: c.section, beat: c.beat,
      block: c.block, compt: c.compt, location: find(/^location$/i), lat: c.lat, lon: c.lon, remarks: find(/^remarks?$/i),
    };
  }
  const UP_COLS = [
    ["date", "Date", "w-m"], ["lat", "Latitude", "w-m"], ["lon", "Longitude", "w-m"], ["tiger", "Tiger_ID", "w-m"], ["evid", "Tiger_evid", "w-m"],
    ["division", "Division", "w-m"], ["range", "Range", "w-m"], ["section", "Section", "w-m"], ["beat", "Beat", "w-l"], ["block", "Block", "w-m"],
    ["compt", "Compt_No", "w-s"], ["location", "Location", "w-l"], ["remarks", "Remarks", "w-l"],
  ];

  function fileKey(f) { return `${f.name}|${f.size}|${f.lastModified}`; }
  function doneFiles() { try { return new Set(JSON.parse(localStorage.getItem(UP_DONE_KEY) || "[]")); } catch (e) { return new Set(); } }
  function rememberDone(k) { try { const s = doneFiles(); s.add(k); localStorage.setItem(UP_DONE_KEY, JSON.stringify([...s].slice(-5000))); } catch (e) { /* ignore */ } }

  async function pickFiles(list) {
    if (up.busy) return;
    if (!info && !(await loadInfo())) return;
    const files = [...list];
    const jpgs = files.filter((f) => /\.jpe?g$/i.test(f.name) || f.type === "image/jpeg");
    up.skipped = files.filter((f) => !jpgs.includes(f) && !/^\./.test(f.name) && !/^(thumbs\.db|desktop\.ini)$/i.test(f.name));
    if (!jpgs.length) { $("#upPickMsg").textContent = files.length ? "No JPG photos were found in what you chose." : ""; return; }
    $("#upPickMsg").textContent = `Reading ${jpgs.length} photos…`;
    const layers = await loadBoundaries();
    const already = doneFiles();
    const rows = [];
    for (let i = 0; i < jpgs.length; i++) {
      const f = jpgs[i];
      let ex = {};
      try { ex = await readExif(f); } catch (e) { /* unreadable → treat as no EXIF */ }
      const d = exifDate(ex.when, f.name);
      const lat = ex.lat, lon = ex.lon;
      const row = {
        file: f, name: f.webkitRelativePath || f.name, time: d ? d.time : "", key: fileKey(f),
        v: { date: fmtDate(d), lat: isFinite(lat) ? lat.toFixed(5) : "", lon: isFinite(lon) ? lon.toFixed(5) : "", tiger: "", evid: "CT_image", location: "", remarks: "" },
        sel: true, saved: "", err: "",
      };
      Object.assign(row.v, lookupPlace(layers, lat, lon));
      if (already.has(row.key)) row.note = "Already uploaded from this computer";
      if (row.note || !rowReady(row).ok) row.sel = false;
      rows.push(row);
      if (i % 20 === 19) $("#upPickMsg").textContent = `Reading photos… ${i + 1} of ${jpgs.length}`;
    }
    await markExisting(rows);
    rows.sort((a, b) => sortVal(a) - sortVal(b) || natural(a.name, b.name));
    up.rows = rows;
    $("#upPickMsg").textContent = `${rows.length} photos read.`;
    $("#upStep2").hidden = false; $("#upStep3").hidden = false;
    $("#upMsg").textContent = ""; $("#upMsg").className = "small"; document.querySelector(".up-bar").hidden = true;
    renderUpload();
    makeThumbs(rows);
  }
  // Ask the service which photos match the date and place of a record already in the sheet (yes / no only).
  async function markExisting(rows) {
    const ask = rows.filter((r) => !r.note && rowReady(r).ok);
    for (let i = 0; i < ask.length; i += 500) {
      const part = ask.slice(i, i + 500);
      try {
        const out = await api("photoCheck", { items: part.map((r) => ({ date: r.v.date, lat: r.v.lat, lon: r.v.lon })) });
        (out.exists || []).forEach((yes, k) => { if (yes) { part[k].note = "Same date & place as a record in the sheet"; part[k].sel = false; } });
      } catch (e) { return; } // offline: photos are saved without this check
    }
  }
  function sortVal(r) { const d = parseDate(r.v.date); return d ? d.y * 1e10 + d.m * 1e8 + d.d * 1e6 + Number((r.time || "").replace(/\D/g, "").padEnd(6, "0").slice(0, 6)) : 9e15; }
  function rowReady(r) {
    const d = parseDate(r.v.date), lat = parseFloat(r.v.lat), lon = parseFloat(r.v.lon);
    if (!d) return { ok: false, why: "No date – type it (dd/mm/yyyy)" };
    if (!r.v.lat && !r.v.lon) return { ok: false, why: "No GPS – type Latitude/Longitude" };
    if (!validLL(lat, lon)) return { ok: false, why: "Latitude/Longitude look wrong" };
    return { ok: true };
  }
  function statusHtml(r) {
    if (r.queued) return `<span class="up-st warn">⬆ Kept on this phone, uploads when online</span>`;
    if (r.saved) return `<span class="up-st ok">✔ Saved #${esc(r.saved)}</span>`;
    if (r.err) return `<span class="up-st err">✖ ${esc(r.err)}</span>`;
    const st = rowReady(r);
    if (!st.ok) return `<span class="up-st err">${esc(st.why)}</span>`;
    const outside = !r.v.range && !r.v.compt ? `<span class="up-st warn">Outside ATR boundary maps</span><br>` : "";
    return outside + (r.note ? `<span class="up-st warn">⚠ ${esc(r.note)}</span>` : `<span class="up-st ok">Ready</span>`);
  }
  function rowHtml(r, i) {
    const st = rowReady(r);
    const bad = (k) => (!st.ok && ((k === "date" && !parseDate(r.v.date)) || ((k === "lat" || k === "lon") && /GPS|Latitude/.test(st.why))) ? " bad" : "");
    return `<tr data-r="${i}" class="${r.saved ? "done" : ""}${r.sel || r.saved ? "" : " off"}">
      <td><input type="checkbox" data-sel ${r.sel ? "checked" : ""} ${r.saved ? "disabled" : ""}></td>
      <td><img class="uth" alt="" data-thumb="${i}" ${r.thumb ? `src="${r.thumb}"` : ""}></td>
      <td><div class="fname" title="${esc(r.name)}">${esc(r.file.name)}</div><div class="muted">${esc(r.time)}</div></td>
      <td><select data-k="side" ${r.saved ? "disabled" : ""}>${["", "Left", "Right"].map((o) => `<option value="${o}" ${r.v.side === o ? "selected" : ""}>${o || "–"}</option>`).join("")}</select></td>
      ${UP_COLS.map(([k, , w]) => `<td><input type="text" class="${w}${bad(k)}" data-k="${k}" value="${esc(r.v[k] || "")}" ${r.saved ? "readonly" : ""}></td>`).join("")}
      <td>${statusHtml(r)}</td></tr>`;
  }
  function renderUpload() {
    const rows = up.rows;
    $("#upTable").innerHTML = `<table class="data"><thead><tr><th><input type="checkbox" id="upAll" title="Tick / untick all"></th><th>Photo</th><th>File / time</th><th title="Which side of the tiger is seen (for identification)">Side</th>${UP_COLS.map(([, h]) => `<th>${h}</th>`).join("")}<th>Status</th></tr></thead>
      <tbody>${rows.map(rowHtml).join("")}</tbody></table>`;
    $("#upSkipped").innerHTML = up.skipped.length ? `<p>Not photos (JPG), skipped: ${up.skipped.slice(0, 30).map((f) => esc(f.webkitRelativePath || f.name)).join(", ")}${up.skipped.length > 30 ? ` … and ${up.skipped.length - 30} more` : ""}</p>` : "";
    updateUploadSummary();
  }
  function refreshRow(i) {
    const tr = $(`#upTable tr[data-r="${i}"]`); if (!tr) return;
    const tmp = document.createElement("tbody"); tmp.innerHTML = rowHtml(up.rows[i], i);
    tr.replaceWith(tmp.firstElementChild);
  }
  function updateUploadSummary() {
    const rows = up.rows;
    const saved = rows.filter((r) => r.saved).length;
    const todo = rows.filter((r) => r.sel && !r.saved && rowReady(r).ok).length;
    const need = rows.filter((r) => !r.saved && !rowReady(r).ok).length;
    const warn = rows.filter((r) => !r.saved && r.note).length;
    $("#upSummary").textContent = `· ${rows.length} photos · ${todo} ticked and ready` + (need ? ` · ${need} need date or GPS` : "") + (warn ? ` · ${warn} may already be in the sheet (not ticked)` : "") + (saved ? ` · ${saved} saved` : "");
    $("#upSaveBtn").textContent = `💾 Save ${todo} photo${todo === 1 ? "" : "s"} to the sheet`;
    $("#upSaveBtn").disabled = !todo || up.busy;
  }
  async function makeThumbs(rows) {
    for (let i = 0; i < rows.length; i++) {
      if (up.rows !== rows) return; // a new folder was chosen
      try { rows[i].thumb = await resizeToDataUrl(rows[i].file, 160); } catch (e) { continue; }
      const im = $(`#upTable img[data-thumb="${i}"]`); if (im) im.src = rows[i].thumb;
    }
  }
  async function onUploadEdit(e) {
    const tr = e.target.closest("tr[data-r]"); if (!tr) return;
    const i = +tr.dataset.r, r = up.rows[i]; if (!r || r.saved) return;
    if (e.target.matches("[data-sel]")) { r.sel = e.target.checked; tr.classList.toggle("off", !r.sel); updateUploadSummary(); return; }
    const k = e.target.dataset.k; if (!k) return;
    const wasReady = rowReady(r).ok;
    r.v[k] = e.target.value.trim(); r.err = "";
    if (k === "date") { const d = parseDate(r.v.date); if (d) r.v.date = fmtDate(d); }
    if (k === "lat" || k === "lon") Object.assign(r.v, lookupPlace(await loadBoundaries(), parseFloat(r.v.lat), parseFloat(r.v.lon)));
    if (!wasReady && rowReady(r).ok && !r.note) r.sel = true;
    refreshRow(i); updateUploadSummary();
  }
  async function useGpsForMissing() {
    const lat = parseCoord($("#upLat").value), lon = parseCoord($("#upLon").value);
    if (!validLL(lat, lon)) { alertUp("Type a Latitude (about 16.x) and Longitude (about 78.x or 79.x) first.", true); return; }
    const layers = await loadBoundaries();
    let n = 0;
    up.rows.forEach((r) => {
      if (r.saved || (r.v.lat && r.v.lon)) return;
      r.v.lat = lat.toFixed(5); r.v.lon = lon.toFixed(5); Object.assign(r.v, lookupPlace(layers, lat, lon));
      if (rowReady(r).ok && !r.note) r.sel = true; n++;
    });
    renderUpload();
    alertUp(n ? `Location set for ${n} photo${n === 1 ? "" : "s"} with no GPS.` : "Every photo already has a location.", false);
  }
  function fillAll() {
    const vals = { evid: $("#upAllEvid").value.trim(), tiger: $("#upAllTiger").value.trim(), location: $("#upAllLoc").value.trim(), remarks: $("#upAllRem").value.trim() };
    let n = 0;
    up.rows.forEach((r) => { if (!r.sel || r.saved) return; Object.entries(vals).forEach(([k, v]) => { if (v) r.v[k] = v; }); n++; });
    renderUpload();
    alertUp(n ? `Filled for ${n} ticked photo${n === 1 ? "" : "s"}.` : "Tick some photos first.", !n);
  }
  function alertUp(t, bad) { const m = $("#upMsg"); m.textContent = t; m.className = "small " + (bad ? "err" : "ok"); }

  async function saveUploads() {
    if (up.busy) return;
    // oldest first, so the new Sl_No numbers follow the photo dates
    const todo = up.rows.map((r, i) => [r, i]).filter(([r]) => r.sel && !r.saved && rowReady(r).ok).sort((a, b) => sortVal(a[0]) - sortVal(b[0]));
    if (!todo.length) return;
    const C = uploadColumns();
    const identify = $("#upIdentify").checked;
    up.busy = true; up.stop = false;
    $("#upSaveBtn").disabled = true; $("#upStopBtn").hidden = false;
    const bar = document.querySelector(".up-bar"); bar.hidden = false;
    let ok = 0, fail = 0, waiting = 0;
    for (let n = 0; n < todo.length; n++) {
      if (up.stop) break;
      const [r, i] = todo[n];
      $("#upBar").style.width = Math.round((n / todo.length) * 100) + "%";
      alertUp(`Saving photo ${n + 1} of ${todo.length}… (${r.file.name})`, false);
      const d = parseDate(r.v.date);
      const v = { ...r.v, date: fmtDate(d), monthCode: String(d.m), month: MONTHS[d.m - 1], year: String(d.y),
        lat: parseFloat(r.v.lat).toFixed(5), lon: parseFloat(r.v.lon).toFixed(5) };
      const values = {};
      Object.entries(C).forEach(([k, h]) => { if (h && v[k] != null) values[h] = String(v[k]); });
      try {
        const data = await resizeToDataUrl(r.file, 2000);
        const out = await api("add", { values, photo: { data: data.split(",")[1], mime: "image/jpeg" }, identify: identify, side: r.v.side || "" });
        if (!out.ok) throw new Error(out.error || "Not saved");
        r.saved = out.key || "yes"; r.queued = !!out.queued && out.offline === true; r.err = ""; r.sel = false; ok++;
        if (r.queued) waiting++;
        rememberDone(r.key);
      } catch (err) {
        r.err = err.message || "Not saved"; fail++;
        if (document.body.classList.contains("locked")) { up.stop = true; }
      }
      refreshRow(i); updateUploadSummary();
    }
    $("#upBar").style.width = "100%";
    up.busy = false; $("#upStopBtn").hidden = true; updateUploadSummary();
    const left = todo.length - ok - fail;
    alertUp(`Finished: ${ok - waiting} photo${ok - waiting === 1 ? "" : "s"} saved to the sheet` + (waiting ? `, ${waiting} kept on this phone (no internet) and will upload by themselves` : "") + (fail ? `, ${fail} failed (see red Status, then press Save again to retry)` : "") + (left ? `, ${left} not done (stopped)` : "") + ".", !!fail && !ok);
  }

  function wireUpload() {
    ["#upFolder", "#upFiles"].forEach((s) => $(s).addEventListener("change", (e) => { pickFiles(e.target.files); e.target.value = ""; }));
    $("#upTable").addEventListener("change", onUploadEdit);
    $("#upTable").addEventListener("click", (e) => {
      if (e.target.id === "upAll") { const on = e.target.checked; up.rows.forEach((r) => { if (!r.saved && rowReady(r).ok) r.sel = on; }); renderUpload(); $("#upAll").checked = on; return; }
      const im = e.target.closest("img.uth");
      if (im) { const r = up.rows[+im.dataset.thumb]; if (!r) return; const lb = $("#lightbox"); const url = URL.createObjectURL(r.file); lb.querySelector("img").src = url; lb.querySelector(".lb-open").href = url; lb.hidden = false; }
    });
    $("#upGpsBtn").addEventListener("click", useGpsForMissing);
    $("#upFillBtn").addEventListener("click", fillAll);
    $("#upSaveBtn").addEventListener("click", saveUploads);
    $("#upStopBtn").addEventListener("click", () => { up.stop = true; alertUp("Stopping after this photo…", false); });
    window.addEventListener("beforeunload", (e) => { if (up.busy) { e.preventDefault(); e.returnValue = ""; } });
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("#loginForm").addEventListener("submit", doLogin);
    $("#logoutBtn").addEventListener("click", () => { if (!up.busy) signOut("You have signed out."); });
    $("#lightbox").addEventListener("click", (e) => { if (e.target.matches(".lightbox, .lb-close")) $("#lightbox").hidden = true; });
    if (window.ATRApp) { // Android's picker cannot open a whole folder
      $("#upFolder").closest("label").hidden = true;
      const l = $("#upFiles").closest("label"); l.firstChild.textContent = "🖼 Choose photos"; l.classList.add("primary");
    }
    wireUpload();
    sess = readSession();
    if (sess) open(); else signOut("");
  });
})();
