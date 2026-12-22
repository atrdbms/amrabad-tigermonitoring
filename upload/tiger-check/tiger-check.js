/* Tiger photo check. Runs completely on the phone or computer: no photo is sent anywhere.
 * check(canvasSource) → { tiger: 0…1, blur: number, verdict: "ok" | "ask" | "blurred" | "nottiger" }
 *   tiger  how sure the check is that the photo shows a tiger (config.js → photoCheck.tigerMin)
 *   blur   how blurred the tiger itself is: about 5–40 = clear, 100 = the limit set from the example photo
 *          that the office wants refused (config.js → photoCheck.blurAsk and blurRefuse)
 * How the model was made and how well it works: see README → "Tiger photo check". */
window.ATR_TIGER_CHECK = (function () {
  "use strict";
  const BASE = new URL(".", document.currentScript.src).href, V = "?v=1";
  const LIB = ["tf-core.min.js", "tf-converter.min.js", "tf-backend-wasm.min.js"];
  // blur 100 = edges this soft, in pixels of a photo 1000 pixels wide, and in % of the size of the tiger. Both must be
  // reached, so a close-up whose stripes are still clear is not refused.
  const SOFT_PX = 3.1, SOFT_PCT = 1.42;
  const TOP = 6; // the tiger score is the average of the 6 most tiger-like squares of the photo
  let ready = null;

  const script = (name) => new Promise((ok, bad) => {
    const s = document.createElement("script");
    s.src = BASE + name + V; s.onload = ok; s.onerror = () => { s.remove(); bad(new Error("Could not load " + name)); };
    document.head.appendChild(s);
  });
  function load() {
    if (!ready) {
      ready = (async () => {
        for (const f of LIB) await script(f);
        const tf = window.tf;
        // one thread only, so the file for several threads is never needed
        tf.env().set("WASM_HAS_MULTITHREAD_SUPPORT", false);
        const file = (f) => BASE + f + V, simd = file("tfjs-backend-wasm-simd.wasm");
        tf.wasm.setWasmPaths({ "tfjs-backend-wasm.wasm": file("tfjs-backend-wasm.wasm"), "tfjs-backend-wasm-simd.wasm": simd, "tfjs-backend-wasm-threaded-simd.wasm": simd });
        if (!(await tf.setBackend("wasm"))) throw new Error("This browser cannot run the photo check");
        await tf.ready();
        return tf.loadGraphModel(BASE + "model.json" + V, { weightUrlConverter: (f) => Promise.resolve(BASE + f + V) });
      })();
      ready.catch(() => { ready = null; }); // try again next time
    }
    return ready;
  }

  const sizeOf = (im) => [im.naturalWidth || im.width, im.naturalHeight || im.height];
  function draw(src, w, h) {
    let [sw, sh] = sizeOf(src), cur = src;
    // halve step by step, so a large photo is averaged and not just sampled
    for (;;) {
      const last = sw <= w * 2 && sh <= h * 2;
      const nw = last ? w : Math.max(w, Math.round(sw / 2)), nh = last ? h : Math.max(h, Math.round(sh / 2));
      const c = document.createElement("canvas"); c.width = nw; c.height = nh;
      const g = c.getContext("2d", { willReadFrequently: last }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
      g.drawImage(cur, 0, 0, sw, sh, 0, 0, nw, nh);
      if (last) return c;
      cur = c; sw = nw; sh = nh;
    }
  }

  // ---------- blur ----------
  function smooth(a, w, h, s) {
    const r = Math.ceil(3 * s), k = []; let sum = 0;
    for (let i = -r; i <= r; i++) { const v = Math.exp(-i * i / (2 * s * s)); k.push(v); sum += v; }
    for (let i = 0; i < k.length; i++) k[i] /= sum;
    const t = new Float32Array(a.length), o = new Float32Array(a.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = 0; for (let i = -r; i <= r; i++) v += k[i + r] * a[y * w + Math.min(w - 1, Math.max(0, x + i))]; t[y * w + x] = v;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = 0; for (let i = -r; i <= r; i++) v += k[i + r] * t[Math.min(h - 1, Math.max(0, y + i)) * w + x]; o[y * w + x] = v;
    }
    return o;
  }
  // average of the strongest 5 % of edges
  function strongEdges(a, w, h, use) {
    const e = [];
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      if (!use(x, y)) continue;
      const p = y * w + x; e.push(Math.hypot(a[p + 1] - a[p - 1], a[p + w] - a[p - w]));
    }
    const f = Float32Array.from(e).sort(), n = Math.floor(f.length * 0.95); let s = 0;
    for (let i = n; i < f.length; i++) s += f[i];
    return f.length > n ? s / (f.length - n) : 0;
  }
  // Smoothing a sharp edge weakens it much more than an edge that is already soft. Comparing the edges after a
  // light (1 px) and a strong (4 px) smoothing gives the softness in pixels, for bright and dark photos alike.
  function softness(src, cells, gw, gh) {
    const [sw, sh] = sizeOf(src), k = 1000 / Math.max(sw, sh), W = Math.round(sw * k), H = Math.round(sh * k);
    const px = draw(src, W, H).getContext("2d").getImageData(0, 0, W, H).data;
    const cols = cells.map((c) => c % gw), rows = cells.map((c) => Math.floor(c / gw));
    const x0 = Math.floor(Math.min(...cols) * W / gw), x1 = Math.ceil((Math.max(...cols) + 1) * W / gw);
    // the date strip at the bottom of the photo is always sharp, so it is left out
    const y0 = Math.floor(Math.min(...rows) * H / gh), y1 = Math.min(Math.ceil((Math.max(...rows) + 1) * H / gh), Math.floor(H * 0.955));
    const w = x1 - x0, h = y1 - y0; if (w < 8 || h < 8) return 0;
    const a = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = ((y + y0) * W + x + x0) * 4; a[y * w + x] = 0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2]; }
    const on = new Set(cells), use = (x, y) => on.has(Math.floor((y + y0) * gh / H) * gw + Math.floor((x + x0) * gw / W));
    const R = strongEdges(smooth(a, w, h, 1), w, h, use) / (strongEdges(smooth(a, w, h, 4), w, h, use) + 1e-6);
    return Math.sqrt(Math.max(0, (16 - R * R) / Math.max(R * R - 1, 1e-3)));
  }

  async function check(src, limits) {
    const model = await load(), tf = window.tf;
    const [sw, sh] = sizeOf(src), tall = sh > sw, w = tall ? 320 : 416, h = tall ? 416 : 320, gw = w / 32, gh = h / 32;
    const d = draw(src, w, h).getContext("2d").getImageData(0, 0, w, h).data, rgb = new Float32Array(w * h * 3);
    for (let i = 0, j = 0; i < d.length; i += 4) { rgb[j++] = d[i]; rgb[j++] = d[i + 1]; rgb[j++] = d[i + 2]; }
    const out = tf.tidy(() => model.predict(tf.tensor(rgb, [1, h, w, 3])));
    const z = await out.data(); out.dispose();
    const order = [...z.keys()].sort((a, b) => z[b] - z[a]);
    const tiger = 1 / (1 + Math.exp(-order.slice(0, TOP).reduce((s, c) => s + z[c], 0) / TOP));
    const isTiger = tiger >= limits.tigerMin;
    // blur is measured on the tiger; with no tiger, on the whole photo (to tell "blurred" from "not a tiger")
    const cells = isTiger ? order.filter((c, i) => i < TOP || z[c] > 0) : order;
    const soft = softness(src, cells, gw, gh);
    const size = 1000 / Math.max(sw, sh) * Math.sqrt(sw * sh * cells.length / (gw * gh));
    const blur = 100 * (isTiger ? Math.min(soft / SOFT_PX, soft / size * 100 / SOFT_PCT) : soft / SOFT_PX);
    const verdict = blur >= limits.blurRefuse ? "blurred" : !isTiger ? "nottiger" : blur >= limits.blurAsk ? "ask" : "ok";
    return { tiger, blur, verdict };
  }
  return { load, check };
})();
