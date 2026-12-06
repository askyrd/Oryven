"use strict";
/* Fabrique build/icon.ico — l'icone de l'exe, du raccourci et de la barre
 * des taches — a partir de la marque Oryven DESSINEE, pas d'une capture.
 *
 *   node tools/generer-icone.js
 *
 * La marque envoyee par le proprietaire mesure une vingtaine de pixels sur
 * une capture du site : l'agrandir a 256 aurait donne une icone floue. Elle
 * est donc redessinee en vecteur — la meme geometrie que la marque de la
 * barre laterale (anneau, orbite inclinee de 40 degres, point) — avec les
 * couleurs RELEVEES sur la capture : un degrade du cyan #2FC1F0 a l'indigo
 * #6C6DFC, et le point presque blanc #EBFAFF.
 *
 * Le rendu est fait par Edge sans fenetre, sur fond transparent, a chaque
 * taille separement : un vecteur rendu a 16 px est net, une image de 256
 * reduite a 16 ne l'est pas. Le .ico embarque ensuite les sept tailles en
 * PNG (format reconnu par Windows depuis Vista).
 *
 * Rien n'est telecharge : Edge est celui de la machine. */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const png = require("./png-io.js");

const ROOT = path.resolve(__dirname, "..");
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const TAILLES = [256, 128, 64, 48, 32, 24, 16];

/* La marque, dans un carre de 24. Les chemins sont ceux de index.html. */
const MARQUE = `
  <defs>
    <linearGradient id="g" x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#2FC1F0"/>
      <stop offset="1" stop-color="#6C6DFC"/>
    </linearGradient>
  </defs>
  <path fill="url(#g)" fill-rule="evenodd"
        d="M 12 3 A 9 9 0 0 0 12 21 A 9 9 0 0 0 12 3 Z
           M 12 5.2 A 6.8 6.8 0 0 1 12 18.8 A 6.8 6.8 0 0 1 12 5.2 Z"/>
  <g transform="rotate(-40 12 12)">
    <path fill="url(#g)" fill-rule="evenodd" opacity=".75"
          d="M 2 12 A 10 3.6 0 0 0 22 12 A 10 3.6 0 0 0 2 12 Z
             M 3.1 12 A 8.9 2.5 0 0 1 20.9 12 A 8.9 2.5 0 0 1 3.1 12 Z"/>
  </g>
  <circle cx="19.85" cy="7.61" r="1.9" fill="#EBFAFF"/>`;

/* Une tuile sombre aux coins arrondis porte la marque : sur une barre des
   taches claire, un anneau fin et seul disparaitrait. En dessous de 32 px,
   la marque occupe davantage la tuile — a 16 px, chaque pixel compte. */
function tuile(t) {
  const marge = t >= 48 ? 0.17 : t >= 32 ? 0.12 : 0.06;
  const m = Math.round(t * marge);
  const r = Math.round(t * 0.22);
  return `<div style="position:absolute;left:XPX;top:0;width:${t}px;height:${t}px;">
    <svg width="${t}" height="${t}" viewBox="0 0 ${t} ${t}" xmlns="http://www.w3.org/2000/svg">
      <rect width="${t}" height="${t}" rx="${r}" fill="#111113"/>
      <svg x="${m}" y="${m}" width="${t - 2 * m}" height="${t - 2 * m}" viewBox="0 0 24 24">${MARQUE}</svg>
    </svg></div>`;
}

const positions = [];
let x = 0;
let page = "";
for (const t of TAILLES) {
  positions.push({ t, x });
  page += tuile(t).replace("XPX", x + "px");
  x += t + 8;
}
const L = x, H = TAILLES[0];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oryven-icone-"));
const html = path.join(tmp, "icone.html");
const capture = path.join(tmp, "icone.png");
fs.writeFileSync(html, `<!doctype html><html><body style="margin:0;background:transparent">${page}</body></html>`);

try {
  execFileSync(EDGE, [
    "--headless=new", "--disable-gpu", "--hide-scrollbars",
    "--force-device-scale-factor=1", "--default-background-color=00000000",
    "--user-data-dir=" + path.join(tmp, "profil"),
    "--window-size=" + L + "," + H,
    "--screenshot=" + capture, "file:///" + html.replace(/\\/g, "/"),
  ], { stdio: "ignore", timeout: 60000 });

  const img = png.lire(capture);
  if (img.largeur < L || img.hauteur < H) {
    throw new Error("capture " + img.largeur + "x" + img.hauteur + ", attendu au moins " + L + "x" + H);
  }

  const entrees = positions.map(({ t, x: x0 }) => {
    const pixels = Buffer.alloc(t * t * 4);
    for (let y = 0; y < t; y++) {
      img.pixels.copy(pixels, y * t * 4, (y * img.largeur + x0) * 4, (y * img.largeur + x0 + t) * 4);
    }
    /* Un coin doit etre TRANSPARENT : sinon le fond n'a pas ete rendu
       transparent, et l'icone aurait un carre opaque autour de ses coins. */
    if (pixels[3] !== 0) throw new Error(t + " px : le coin n'est pas transparent");
    const f = path.join(tmp, t + ".png");
    png.ecrire(f, { largeur: t, hauteur: t, pixels });
    return { t, data: fs.readFileSync(f) };
  });

  /* Le conteneur ICO : un en-tete, une entree de 16 octets par taille, puis
     les PNG bout a bout. 256 s'ecrit 0 dans les champs d'un octet. */
  const tete = Buffer.alloc(6 + 16 * entrees.length);
  tete.writeUInt16LE(0, 0);
  tete.writeUInt16LE(1, 2);
  tete.writeUInt16LE(entrees.length, 4);
  let decalage = tete.length;
  entrees.forEach((e, i) => {
    const o = 6 + 16 * i;
    tete.writeUInt8(e.t >= 256 ? 0 : e.t, o);
    tete.writeUInt8(e.t >= 256 ? 0 : e.t, o + 1);
    tete.writeUInt8(0, o + 2);
    tete.writeUInt8(0, o + 3);
    tete.writeUInt16LE(1, o + 4);
    tete.writeUInt16LE(32, o + 6);
    tete.writeUInt32LE(e.data.length, o + 8);
    tete.writeUInt32LE(decalage, o + 12);
    decalage += e.data.length;
  });

  const sortie = path.join(ROOT, "build", "icon.ico");
  fs.writeFileSync(sortie, Buffer.concat([tete, ...entrees.map((e) => e.data)]));
  console.log("build/icon.ico : " + entrees.map((e) => e.t).join(", ") + " px, "
              + fs.statSync(sortie).size + " octets");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
