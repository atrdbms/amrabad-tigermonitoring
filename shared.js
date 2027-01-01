/* Helpers used by both the Tiger Monitoring page (app.js) and the Tiger photo upload page (upload/upload.js). */
window.ATR_SHARED = (function () {
  "use strict";
  const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (s) => String(s || "").toLowerCase().replace(/[\s._\-()/]+/g, "");
  const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
  const uniq = (arr) => [...new Set(arr.filter((v) => v !== "" && v != null))];

  function findColumn(headers, aliases) {
    const map = new Map(headers.map((h) => [norm(h), h]));
    for (const a of aliases) if (map.has(norm(a))) return map.get(norm(a));
    // looser: header starts with alias (e.g. "Latitude (Decimal)")
    for (const a of aliases) {
      const n = norm(a);
      if (n.length < 3) continue;
      const hit = headers.find((h) => norm(h).startsWith(n));
      if (hit) return hit;
    }
    return null;
  }

  function parseCoord(v) {
    if (v == null) return NaN;
    let s = String(v).trim();
    if (!s) return NaN;
    const neg = /[SW]/i.test(s) || /^-/.test(s);
    const nums = s.match(/\d+(?:\.\d+)?/g);
    if (!nums) return NaN;
    let d = parseFloat(nums[0]);
    const isDecimal = /^\s*[NSEW]?\s*-?\d+(?:\.\d+)?\s*°?\s*[NSEW]?\s*$/i.test(s);
    if (!isDecimal && nums.length >= 2) {
      const m = parseFloat(nums[1] || 0), sec = parseFloat(nums[2] || 0);
      if (m < 60 && sec < 60) d = d + m / 60 + sec / 3600;
    }
    return neg ? -d : d;
  }

  // Returns {y, m, d} from common Indian / ISO / sheet formats.
  function parseDate(v) {
    const s = String(v ?? "").trim();
    if (!s) return null;
    let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) return { y: +m[1], m: +m[2], d: +m[3] };
    m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
    if (m) {
      let a = +m[1], b = +m[2], y = +m[3];
      if (y < 100) y += 2000;
      // default dd/mm/yyyy; switch if that is impossible
      if (b > 12 && a <= 12) [a, b] = [b, a];
      return { y, m: b, d: a };
    }
    m = s.match(/^(\d{1,2})[\s-]([A-Za-z]{3,})[\s-,]*(\d{4})/);
    if (m) { const mi = MONTHS.findIndex((x) => x.toLowerCase().startsWith(m[2].toLowerCase().slice(0, 3))); if (mi >= 0) return { y: +m[3], m: mi + 1, d: +m[1] }; }
    const t = Date.parse(s);
    if (!isNaN(t)) { const dt = new Date(t); return { y: dt.getFullYear(), m: dt.getMonth() + 1, d: dt.getDate() }; }
    return null;
  }

  function resizeToDataUrl(file, max = 700) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => { const im = new Image(); im.onload = () => {
        const k = Math.min(1, max / Math.max(im.width, im.height)); const cv = document.createElement("canvas");
        cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
        cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height); res(cv.toDataURL("image/jpeg", 0.85)); }; im.onerror = rej; im.src = fr.result; };
      fr.onerror = rej; fr.readAsDataURL(file);
    });
  }

  // Sends a request to the Apps Script service without leaving a copy on the phone. The ATR-DBMS Android
  // app wraps fetch(url, {body}) to save answers for offline use; a Request object is passed straight through.
  // Use it for the login and tiger records.
  async function postPrivate(url, body) {
    let res;
    try {
      res = await fetch(new Request(url, { method: "POST", cache: "no-store",
        headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) }));
    } catch (e) { throw new Error("No internet connection. Tiger Monitoring needs internet, so please connect and try again."); }
    return res.json();
  }

  return { MONTHS, $, esc, norm, natural, uniq, findColumn, parseCoord, parseDate, resizeToDataUrl, postPrivate };
})();
