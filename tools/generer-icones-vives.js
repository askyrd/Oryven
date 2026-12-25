/* Planche d'icones lisses des mods (traits blancs arrondis, facon iOS).
   Sortie : (les deux arbres) src/main/resources/assets/evergreen/textures/gui/modicons.png
   (8 x 8 cases de 64 px) et la liste des identifiants dans la meme ordre. */
const fs = require("fs"), zlib = require("zlib"), path = require("path");
const T = 64, N = 8, S = T / 24, SW = 2.1 * S;

const bez = (x0, y0, cx, cy, x1, y1, n = 14) => { const o = []; for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t; o.push([u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1]); } return o; };
const arc = (cx, cy, r, a0, a1, n = 28) => { const o = []; for (let i = 0; i <= n; i++) { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180; o.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } return o; };
const circ = (cx, cy, r) => arc(cx, cy, r, 0, 360, 40);
const rect = (x, y, w, h, r = 0) => { if (!r) return [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
  return [].concat(arc(x + w - r, y + r, r, -90, 0, 6), arc(x + w - r, y + h - r, r, 0, 90, 6), arc(x + r, y + h - r, r, 90, 180, 6), arc(x + r, y + r, r, 180, 270, 6), [[x + w - r, y]]); };
const closed = (p) => p.concat([p[0]]);
const L = (...a) => { const o = []; for (let i = 0; i < a.length; i += 2) o.push([a[i], a[i + 1]]); return o; };
const dot = (x, y, r = 1.6) => ({ fill: [x, y, r] });
const star = (cx, cy, r) => closed([[cx, cy - r], [cx + r * .22, cy - r * .22], [cx + r, cy], [cx + r * .22, cy + r * .22], [cx, cy + r], [cx - r * .22, cy + r * .22], [cx - r, cy], [cx - r * .22, cy - r * .22]]);
const eye = () => [].concat(bez(2, 12, 12, 2, 22, 12), bez(22, 12, 12, 22, 2, 12));
const heart = () => { const o = []; for (let i = 0; i <= 48; i++) { const t = i / 48 * 2 * Math.PI; o.push([12 + 0.56 * 16 * Math.pow(Math.sin(t), 3), 10.8 - 0.56 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]); } return o; };
const person = (cx, cy) => [circ(cx, cy - 4, 3.6), arc(cx, cy + 12, 7, 200, 340, 16)];
const cube = () => [closed(L(12, 3, 20, 7.5, 20, 16.5, 12, 21, 4, 16.5, 4, 7.5)), L(4, 7.5, 12, 12, 20, 7.5), L(12, 12, 12, 21)];
const camera = () => [rect(3, 7, 18, 13, 3), circ(12, 13.5, 3.6), L(8, 7, 9.5, 4, 14.5, 4, 16, 7)];
const slash = () => L(4, 20, 20, 4);

const ICONES = {
  waypoints: [].concat([L(6.2, 12.5, 12, 21, 17.8, 12.5), arc(12, 9, 6.5, 152, 388, 30), circ(12, 9, 2.2)]),
  coords: [circ(12, 12, 7), L(12, 2, 12, 6), L(12, 18, 12, 22), L(2, 12, 6, 12), L(18, 12, 22, 12), dot(12, 12, 1.6)],
  coordshud: cube().concat([]),
  directionhud: [circ(12, 12, 9), closed(L(15.5, 8.5, 13.5, 13.5, 8.5, 15.5, 10.5, 10.5))],
  lightlevel: [circ(12, 12, 4.2)].concat([0, 45, 90, 135, 180, 225, 270, 315].map(a => { const r = a * Math.PI / 180; return L(12 + 7.3 * Math.cos(r), 12 + 7.3 * Math.sin(r), 12 + 10 * Math.cos(r), 12 + 10 * Math.sin(r)); })),
  minimap: [closed(L(3, 6, 9, 4, 15, 6, 21, 4, 21, 18, 15, 20, 9, 18, 3, 20)), L(9, 4, 9, 18), L(15, 6, 15, 20)],
  combo: [L(3, 17, 9, 11, 13, 15, 21, 6), dot(3, 17), dot(9, 11), dot(13, 15), dot(21, 6)],
  cps: [closed(L(6, 3.5, 6, 18, 10, 14, 13, 20, 15.5, 19, 12.5, 13, 18, 13)), L(17, 4, 19, 2), L(19, 8, 22, 8), L(4, 3, 2, 1.5)],
  reach: [L(3, 12, 21, 12), L(3, 12, 7, 8), L(3, 12, 7, 16), L(21, 12, 17, 8), L(21, 12, 17, 16)],
  keystrokes: [rect(2, 6, 20, 12, 2.5), L(6, 10, 6.1, 10), L(10, 10, 10.1, 10), L(14, 10, 14.1, 10), L(18, 10, 18.1, 10), L(7, 14.5, 17, 14.5)],
  crosshair: [circ(12, 12, 6.5), L(12, 2, 12, 7), L(12, 17, 12, 22), L(2, 12, 7, 12), L(17, 12, 22, 12)],
  potionfx: [star(12, 12, 10)],
  armorstatus: [closed(L(8, 3, 3, 7, 6, 10.5, 8, 9, 8, 21, 16, 21, 16, 9, 18, 10.5, 21, 7, 16, 3)), L(9.5, 3, 12, 6, 14.5, 3)],
  itemcounter: cube(),
  fps: [rect(2, 4, 20, 13, 2.5), L(8, 21, 16, 21), L(12, 17, 12, 21)],
  ping: [L(4.5, 20, 4.5, 15), L(10, 20, 10, 11), L(15.5, 20, 15.5, 7), L(21, 20, 21, 3)],
  clock: [circ(12, 12, 9), L(12, 6.5, 12, 12, 16, 14.5)],
  playtime: [closed(L(6, 3, 18, 3, 18, 6, 12, 12, 18, 18, 18, 21, 6, 21, 6, 18, 12, 12, 6, 6))],
  memory: [rect(6, 6, 12, 12, 2.5), L(9, 2.5, 9, 6), L(15, 2.5, 15, 6), L(9, 18, 9, 21.5), L(15, 18, 15, 21.5), L(2.5, 9, 6, 9), L(2.5, 15, 6, 15), L(18, 9, 21.5, 9), L(18, 15, 21.5, 15), rect(9.5, 9.5, 5, 5, 1)],
  scoreboard: [dot(5, 6.5), dot(5, 12), dot(5, 17.5), L(9, 6.5, 20, 6.5), L(9, 12, 20, 12), L(9, 17.5, 20, 17.5)],
  bossbar: [rect(3, 8.5, 18, 7, 3.5), L(6, 12, 13, 12)],
  tabeditor: [circ(9, 8, 3.6), arc(9, 20, 7, 205, 335, 16), circ(17, 9, 2.6), arc(17.5, 19, 5, 215, 325, 10)],
  itemphysics: [rect(5, 9, 14, 11, 2.5), L(5, 13.5, 19, 13.5), L(9, 3, 9, 6), L(15, 3, 15, 6), L(12, 2, 12, 6)],
  togglesprint: [circ(14.5, 4.5, 2.2), L(13, 8, 10, 13, 14, 15.5, 13, 21), L(10, 13, 5.5, 11.5), L(13.2, 8.5, 18, 12), L(14, 15.5, 19, 19)],
  togglesneak: [L(6, 7, 12, 13, 18, 7), L(6, 13, 12, 19, 18, 13)],
  freelook: [eye(), circ(12, 12, 3.2)],
  zoom: [circ(10.5, 10.5, 6.8), L(15.5, 15.5, 21, 21), L(8, 10.5, 13, 10.5), L(10.5, 8, 10.5, 13)],
  autotext: [rect(3, 4, 18, 13, 3.5), L(8, 17, 8, 21, 12.5, 17), L(8, 9, 16, 9), L(8, 12.5, 13, 12.5)],
  chat: [rect(3, 4, 18, 13, 3.5), L(8, 17, 8, 21, 12.5, 17), dot(8, 10.5, 1.2), dot(12, 10.5, 1.2), dot(16, 10.5, 1.2)],
  hitcolor: [circ(12, 12, 9), dot(8, 10, 1.4), dot(12, 7, 1.4), dot(16, 10, 1.4), dot(15.5, 15.5, 1.4)],
  hitdelay: [circ(12, 13.5, 8), L(9.5, 2.5, 14.5, 2.5), L(12, 13.5, 12, 8.5), L(12, 13.5, 15, 15.5)],
  damagetint: [circ(12, 14.5, 6.2), L(12, 3, 7, 11.3), L(12, 3, 17, 11.3)],
  motionblur: [L(3, 7, 14, 7), L(3, 12, 21, 12), L(3, 17, 14, 17), circ(18, 7, 1.2), circ(18, 17, 1.2)],
  hurtcam: camera(),
  noblind: [eye(), circ(12, 12, 3.2), slash()],
  glint: [star(10, 14, 8), star(18.5, 5.5, 3.2)],
  hudfond: [closed(L(12, 3, 21, 8, 12, 13, 3, 8)), L(3, 12, 12, 17, 21, 12), L(3, 16, 12, 21, 21, 16)],
  playerhealth: [heart()],
  nickhider: [circ(12, 8, 4), arc(12, 22, 8.5, 205, 335, 16), slash()],
  mediaplayer: [L(11, 17, 11, 5), L(11, 5, 19, 7.5), L(19, 7.5, 19, 15.5), dot(8, 17.5, 3), dot(16, 16, 3)],
  nohitdelay: [closed(L(13, 2, 5, 13, 11, 13, 10, 22, 19, 10, 13, 10))],
  removeparticles: [star(12, 12, 8), slash()],
  hitboxes: [rect(4, 4, 16, 16, 1.5), rect(8.5, 8.5, 7, 7, 1)],
  invhud: [rect(3, 8, 18, 12, 2.5), L(3, 13.5, 21, 13.5), L(9, 8, 9, 5, 15, 5, 15, 8), L(11, 13.5, 11, 16), L(13, 13.5, 13, 16)],
  potionhud: [closed(L(10, 3, 14, 3, 14, 9, 19, 19, 5, 19, 10, 9)), L(8.5, 3, 15.5, 3), L(7.5, 15, 16.5, 15)],
  tooltip: [rect(3, 4, 18, 14, 3.5), L(8, 18, 8, 21.5, 12, 18), L(12, 10, 12, 14), dot(12, 7.2, 1.1)],
  titlescreen: [L(3, 11, 12, 3, 21, 11), L(6, 9.5, 6, 20.5, 18, 20.5, 18, 9.5), L(10, 20.5, 10, 14, 14, 14, 14, 20.5)],
  cosmeticcape: [closed(L(8, 3, 16, 3, 19.5, 20.5, 4.5, 20.5)), L(8, 3, 12, 7, 16, 3)],
  cosmeticfx: [L(4, 20, 14.5, 9.5), star(17, 7, 4.5), dot(6, 6, 1), dot(19, 17, 1)],
  cosmeticcrosshair: [closed(L(12, 3.5, 20.5, 12, 12, 20.5, 3.5, 12)), dot(12, 12, 1.8)],
  cosmetickill: [L(5, 5, 19, 19), L(19, 5, 5, 19), L(5, 5, 8.5, 5), L(5, 5, 5, 8.5), L(19, 5, 15.5, 5), L(19, 5, 19, 8.5)],
  cosmeticemote: [circ(12, 12, 9), dot(8.8, 10, 1.2), dot(15.2, 10, 1.2), arc(12, 12.5, 4.6, 20, 160, 12)],
  nametag: [closed(L(3, 4, 12, 4, 21, 13, 13, 21, 4, 12)), dot(8, 8.5, 1.4)],
  selfnametag: [rect(3, 7, 18, 10, 3.5), L(7.5, 12, 16.5, 12)],
  screenshot: [L(3, 8, 3, 3, 8, 3), L(16, 3, 21, 3, 21, 8), L(21, 16, 21, 21, 16, 21), L(8, 21, 3, 21, 3, 16), circ(12, 12, 3.6)],
  replay: [arc(12, 12, 8, -50, 245, 36), L(5.3, 3, 5.3, 8, 10.3, 8), closed(L(10.5, 9.2, 15, 12, 10.5, 14.8))],
  wifi: [arc(12, 19, 15, 222, 318, 20), arc(12, 19, 10, 225, 315, 16), arc(12, 19, 5, 230, 310, 10), dot(12, 19, 1.7)],
  pulse: [L(2, 12, 7, 12, 9.5, 6, 13.5, 18, 16, 10, 17.5, 12, 22, 12)],
  gem: [closed(L(7, 4, 17, 4, 21, 9, 12, 20.5, 3, 9)), L(3, 9, 21, 9), L(9.5, 4, 8, 9, 12, 20.5, 16, 9, 14.5, 4)],
  souris: [rect(6, 2.5, 12, 19, 6), L(12, 6.5, 12, 10.5)],
  animations17: [L(4, 20, 17.5, 6.5), L(17.5, 6.5, 20, 4, 20, 6.5, 17.5, 6.5), L(7.5, 13, 11, 16.5), L(3.5, 20.5, 6, 18)],
};
const IDS = Object.keys(ICONES);
if (IDS.length > N * N) throw new Error("trop d'icones");

const W = T * N, px = Buffer.alloc(W * W * 4);
function dseg(x, y, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy; let t = l ? ((x - a[0]) * dx + (y - a[1]) * dy) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy)); }
IDS.forEach((id, n) => {
  const ox = (n % N) * T, oy = Math.floor(n / N) * T;
  const parts = ICONES[id].map(p => Array.isArray(p) ? { pts: p.map(q => [q[0] * S, q[1] * S]) } : { fill: p.fill.map((v, i) => v * S) });
  for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) {
    let d = 1e9;
    for (const p of parts) {
      if (p.fill) d = Math.min(d, Math.hypot(i + .5 - p.fill[0], j + .5 - p.fill[1]) - p.fill[2] + SW / 2);
      else for (let k = 0; k + 1 < p.pts.length; k++) d = Math.min(d, dseg(i + .5, j + .5, p.pts[k], p.pts[k + 1]));
    }
    const a = Math.max(0, Math.min(1, SW / 2 - d + 0.5));
    const o = ((oy + j) * W + ox + i) * 4; px[o] = px[o + 1] = px[o + 2] = 255; px[o + 3] = Math.round(a * 255);
  }
});
function crc(b) { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let r = 0xffffffff; for (const x of b) r = t[(r ^ x) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; }
const chunk = (type, data) => { const b = Buffer.alloc(8 + data.length + 4); b.writeUInt32BE(data.length, 0); b.write(type, 4); data.copy(b, 8); b.writeUInt32BE(crc(b.slice(4, 8 + data.length)), 8 + data.length); return b; };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(W, 4); ihdr[8] = 8; ihdr[9] = 6;
const raw = Buffer.alloc((W * 4 + 1) * W); for (let y = 0; y < W; y++) { raw[y * (W * 4 + 1)] = 0; px.copy(raw, y * (W * 4 + 1) + 1, y * W * 4, (y + 1) * W * 4); }
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
for (const t of ["mods-source", "mods-source-1.21"]) {
  const d = path.join(__dirname, "..", t, "src/main/resources/assets/evergreen/textures/gui"); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, "modicons.png"), png);
}
console.log(IDS.length + " icones ; ordre : " + IDS.join(","));
fs.writeFileSync(path.join(__dirname, "icones-vives-ordre.txt"), IDS.join(",") + "\n");
if (process.env.APERCU) {
  const p2 = Buffer.from(px);
  for (let i = 0; i < p2.length; i += 4) { const a = p2[i + 3] / 255; p2[i] = 40 + (255 - 40) * a; p2[i + 1] = 44 + (255 - 44) * a; p2[i + 2] = 52 + (255 - 52) * a; p2[i + 3] = 255; }
  const r2 = Buffer.alloc((W * 4 + 1) * W); for (let y = 0; y < W; y++) { p2.copy(r2, y * (W * 4 + 1) + 1, y * W * 4, (y + 1) * W * 4); }
  fs.writeFileSync(process.env.APERCU, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(r2, { level: 9 })), chunk("IEND", Buffer.alloc(0))]));
}
