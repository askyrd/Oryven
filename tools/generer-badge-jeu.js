"use strict";
/* Fabrique le glyphe du badge Oryven affiche en jeu (TAB, etiquettes) :
 *
 *   node tools/generer-badge-jeu.js
 *
 * La marque est la meme que partout (assets/oryven-saturne.svg), sans tuile,
 * rendue par Edge sans fenetre sur fond transparent a 36 x 36 px — le jeu
 * l'affiche sur 9 px de haut, soit deux pixels de texture par pixel d'ecran,
 * ce qui lisse mieux qu'un 9 px dessine tel quel. Le fichier alimente le
 * fournisseur de police « evergreen:oryven » (assets/evergreen/font/oryven.json),
 * seulement lu par l'arbre 1.21.11 (la 1.8.9 n'a pas de polices a images). */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const png = require("./png-io.js");

const ROOT = path.resolve(__dirname, "..");
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const T = 36;
const SOURCE = fs.readFileSync(path.join(ROOT, "assets", "oryven-saturne.svg"), "utf8");
const MARQUE = SOURCE.slice(SOURCE.indexOf(">") + 1, SOURCE.lastIndexOf("</svg>"));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oryven-badge-"));
const html = path.join(tmp, "b.html");
const capture = path.join(tmp, "b.png");
fs.writeFileSync(html, `<!doctype html><html><body style="margin:0;background:transparent"><svg width="${T}" height="${T}" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">${MARQUE}</svg></body></html>`);
try {
  execFileSync(EDGE, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
    "--default-background-color=00000000", "--user-data-dir=" + path.join(tmp, "profil"),
    "--window-size=" + T + "," + T, "--screenshot=" + capture, "file:///" + html.replace(/\\/g, "/")],
    { stdio: "ignore", timeout: 60000 });
  const img = png.lire(capture);
  const pixels = Buffer.alloc(T * T * 4);
  for (let y = 0; y < T; y++) img.pixels.copy(pixels, y * T * 4, y * img.largeur * 4, (y * img.largeur + T) * 4);
  if (pixels[3] !== 0) throw new Error("le coin n'est pas transparent");
  const dest = path.join(ROOT, "mods-source-1.21", "src", "main", "resources", "assets", "evergreen", "textures", "font", "oryven.png");
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  png.ecrire(dest, { largeur: T, hauteur: T, pixels });
  console.log("badge ecrit : " + path.relative(ROOT, dest));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
