const { ipcRenderer } = require("electron");
const fs = require("fs"), path = require("path");
const cfg = JSON.parse(fs.readFileSync(new URLSearchParams(location.search).get("cfg"), "utf8"));
const info = (s) => ipcRenderer.send("info", s);
const W = cfg.largeur, H = cfg.hauteur, T = cfg.tuile, Q = cfg.qualite, FPS = cfg.fps;
const COLS = W / T, ROWS = H / T, NT = COLS * ROWS, ATLAS = cfg.atlas || 16;
const v = document.getElementById("v");
v.src = "file:///" + cfg.src.split(String.fromCharCode(92)).join("/");
const mk = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
const cur = mk(W, H), ref = mk(W, H);
const gc = cur.getContext("2d", { willReadFrequently: true }), gr = ref.getContext("2d", { willReadFrequently: true });
gc.imageSmoothingQuality = "high";
const jpeg = (c) => new Promise((r) => c.toBlob((b) => b.arrayBuffer().then((a) => r(Buffer.from(a))), "image/jpeg", Q));
const decode = (buf) => createImageBitmap(new Blob([buf], { type: "image/jpeg" }));
function u16(n) { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; }
v.onloadedmetadata = async () => {
  try {
    const total = Math.floor(v.duration * FPS);
    const n = Math.min(total, cfg.max || total);
    /* recadrage « couvrir » de la source vers W x H */
    const rs = v.videoWidth / v.videoHeight, rd = W / H;
    let sx = 0, sy = 0, sw = v.videoWidth, sh = v.videoHeight;
    if (rs > rd) { sw = Math.round(sh * rd); sx = Math.round((v.videoWidth - sw) / 2); }
    else { sh = Math.round(sw / rd); sy = Math.round((v.videoHeight - sh) / 2); }
    info(JSON.stringify({ d: v.duration, w: v.videoWidth, h: v.videoHeight, n, crop: [sx, sy, sw, sh] }));
    const records = [];
    let stats = { cle: 0, delta: 0, vide: 0, tuiles: 0 };
    const keyEvery = Math.round(cfg.cle * FPS);
    for (let i = 0; i < n; i++) {
      await new Promise((r) => { v.onseeked = r; v.currentTime = i / FPS; });
      gc.drawImage(v, sx, sy, sw, sh, 0, 0, W, H);
      const a = gc.getImageData(0, 0, W, H).data;
      let changed = null;
      if (i % keyEvery !== 0) {
        const b = gr.getImageData(0, 0, W, H).data;
        changed = [];
        for (let ty = 0; ty < ROWS; ty++) for (let tx = 0; tx < COLS; tx++) {
          let sum = 0, gros = 0;
          for (let y = ty * T; y < ty * T + T; y++) {
            let p = (y * W + tx * T) * 4;
            for (let x = 0; x < T; x++, p += 4) {
              const d = Math.abs(a[p] - b[p]) + Math.abs(a[p + 1] - b[p + 1]) + Math.abs(a[p + 2] - b[p + 2]);
              sum += d; if (d > cfg.seuilPixel) gros++;
            }
          }
          if (sum / (T * T * 3) > cfg.seuilMoyen || gros > T * T * cfg.seuilPart) changed.push(ty * COLS + tx);
        }
        if (changed.length > NT * 0.55) changed = null;
      }
      let rec;
      if (changed === null) {
        const j = await jpeg(cur);
        gr.drawImage(await decode(j), 0, 0);
        rec = Buffer.concat([Buffer.from([0]), j]); stats.cle++;
      } else if (changed.length === 0) {
        rec = Buffer.from([2]); stats.vide++;
      } else {
        const cols = Math.min(changed.length, ATLAS), rows = Math.ceil(changed.length / cols);
        const at = mk(cols * T, rows * T), ga = at.getContext("2d");
        changed.forEach((t, k) => ga.drawImage(cur, (t % COLS) * T, Math.floor(t / COLS) * T, T, T, (k % cols) * T, Math.floor(k / cols) * T, T, T));
        const j = await jpeg(at);
        const bm = await decode(j);
        changed.forEach((t, k) => gr.drawImage(bm, (k % cols) * T, Math.floor(k / cols) * T, T, T, (t % COLS) * T, Math.floor(t / COLS) * T, T, T));
        rec = Buffer.concat([Buffer.from([1]), u16(changed.length), ...changed.map(u16), j]);
        stats.delta++; stats.tuiles += changed.length;
      }
      records.push(rec);
      if ((cfg.apercu||[]).includes(i)) { const c2=mk(W,H); c2.getContext("2d").drawImage(ref,0,0); fs.writeFileSync(path.join(cfg.out,"ref-"+i+".png"), Buffer.from(c2.toDataURL("image/png").split(",")[1],"base64")); }
      if (i % 100 === 0) info("image " + i + "/" + n);
    }
    /* en-tete v2 */
    const head = Buffer.alloc(4 + 4 * 7);
    head.write("OFND", 0, "ascii");
    head.writeInt32BE(2, 4); head.writeInt32BE(n, 8); head.writeInt32BE(Math.round(FPS * 1000), 12);
    head.writeInt32BE(W, 16); head.writeInt32BE(H, 20); head.writeInt32BE(T, 24); head.writeInt32BE(keyEvery, 28);
    const index = Buffer.alloc(8 * n);
    let off = head.length + index.length;
    records.forEach((r, k) => { index.writeUInt32BE(off, k * 8); index.writeInt32BE(r.length, k * 8 + 4); off += r.length; });
    fs.writeFileSync(path.join(cfg.out, "menu.pack"), Buffer.concat([head, index, ...records]));
    stats.taille = off; stats.moyTuiles = (stats.tuiles / Math.max(1, stats.delta)).toFixed(1) + "/" + NT;
    info("fin " + JSON.stringify(stats));
  } catch (e) { info("err " + e.stack); }
  ipcRenderer.send("fin");
};
v.onerror = () => { info("erreur video " + (v.error && v.error.code)); ipcRenderer.send("fin"); };
