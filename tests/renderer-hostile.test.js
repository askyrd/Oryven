"use strict";

/* Le launcher attaque de l'EXTERIEUR : relais compromis, serveur Minecraft
 * malveillant, joueur malveillant.
 *
 * ------------------------------------------------------------------------
 * Ce que ce fichier verifie
 * ------------------------------------------------------------------------
 *
 * Le VRAI renderer/app.js sous jsdom, nourri de reponses hostiles :
 *
 *   1. aucune donnee venue du reseau n'est interpretee comme du balisage
 *      (pseudo, MOTD, notification, version) ;
 *   2. une adresse de skin piegee ne sort pas de son url() CSS ;
 *   3. un pseudo qui n'est pas une chaine — un nombre, un objet portant un
 *      `length` — ne fait plus tomber la liste d'amis. Avant correction :
 *      « pseudo.charCodeAt is not a function », la liste s'arretait a la
 *      ligne fautive, sur l'onglet Amis comme sur l'accueil ;
 *   4. cote principal, le ping d'un serveur ne rend que des NOMBRES de
 *      joueurs (il rendait jusqu'a 256 Ko de texte libre, affiche sous
 *      l'adresse), et le fourre-tout de cfg-set n'ecrit plus d'objet sans
 *      borne dans config.json.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { JSDOM } = require("jsdom");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const rejets = [];
process.on("unhandledRejection", (e) => rejets.push(String(e && e.message || e)));

const XSS = '<img src=x id=pwn onerror="window.PWN=1"><b class=pwn>X</b>';

function monter(eg) {
  const html = fs.readFileSync(path.join(ROOT, "renderer/index.html"), "utf8");
  const dom = new JSDOM(html, {
    runScripts: "outside-only", pretendToBeVisual: true, url: "http://localhost/",
    beforeParse(w) {
      w.eg = eg;
      w.navigator.clipboard = { writeText: async () => {} };
      w.onerror = () => {};
    },
  });
  const w = dom.window;
  const erreurs = [];
  w.console.error = (...a) => erreurs.push(a.join(" "));
  w.addEventListener("error", (e) => erreurs.push(e.message));
  w.matchMedia = () => ({
    matches: false, addEventListener() {}, removeEventListener() {},
    addListener() {}, removeListener() {},
  });
  try {
    w.eval(fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8"));
  } catch (e) {
    erreurs.push("chargement: " + e.message);
  }
  return { w, erreurs };
}

function pont(sur) {
  const base = {
    cfgGet: async () => ({
      authMode: "msa", mods: {}, servers: ["evil.example:25565"],
      account: { name: "A", uuid: "u", mode: "msa",
                 skinUrl: 'https://textures.minecraft.net/x") , url("https://evil.example/' },
      statutPresence: "en_ligne",
    }),
    appInfo: async () => ({ version: XSS }),
    modCatalog: async () => [],
    modsVersions: async () => require(ROOT + "/core/ModsParVersion").table(),
    walletGet: async () => ({ balance: 0, playtime: { totalMs: 0 }, collection: {} }),
    shopMeta: async () => ({ categories: [], styles: [], rarities: [] }),
    shopIcons: async () => ({}),
    shopList: async () => [],
    licenseStatus: async () => ({ ok: true, applicable: false, licensed: true }),
  };
  Object.assign(base, sur || {});
  return new Proxy(base, { get: (t, k) =>
    k in t ? t[k] : (typeof k === "string" ? async () => ({ ok: true }) : undefined) });
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms || 60));
const aller = async (w, vue) => {
  w.document.querySelector('[data-go="' + vue + '"]')
    .dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await pause(200);
};

(async () => {

  console.log("\n=== Donnees hostiles du relais et d'un serveur : rien n'est du balisage ===");
  {
    const amis = {
      ok: true,
      friends: [
        { id: "a", other_pseudo: XSS, other_uuid: "1", online: true },
        { id: "b", other_pseudo: { length: 3 }, other_uuid: "2", online: false },
        { id: "c", other_pseudo: 12345, other_uuid: "3", online: false },
      ],
      incoming: [], outgoing: [],
    };
    rejets.length = 0;
    const { w, erreurs } = monter(pont({
      friendsList: async () => JSON.parse(JSON.stringify(amis)),
      serverPing: async () => ({ ok: true, motd: XSS, online: 3, max: 10, ping: 20 }),
      notifsEtat: async () => ({ nonLues: 1, liste: [
        { type: "__proto__", titre: XSS, note: XSS, ton: "good", date: "x" }] }),
    }));
    await pause(200);
    await aller(w, "friends");
    await aller(w, "servers");
    await aller(w, "home");
    w.document.getElementById("notifBtn").click();
    await pause(150);

    const d = w.document;
    ok(!d.getElementById("pwn") && d.querySelectorAll(".pwn").length === 0,
       "aucun element injecte par un pseudo, un MOTD, une notification ou une version");
    ok(d.body.textContent.includes('<img src=x id=pwn'),
       "la charge reste du TEXTE, affichee telle quelle");
    ok(d.querySelectorAll("#frList .fr-row").length === 3,
       "les trois amis s'affichent, meme ceux dont le pseudo n'est pas une chaine ("
       + d.querySelectorAll("#frList .fr-row").length + ")");
    const sansCharCode = rejets.concat(erreurs).filter((m) => /charCodeAt/.test(m));
    ok(sansCharCode.length === 0,
       "aucune erreur « charCodeAt » : " + sansCharCode.join(" | "));

    /* L'adresse du skin vient du profil Mojang, rangee dans config.json.
       Une adresse piegee ne doit pas fermer son url() pour en ouvrir une
       seconde vers un autre hote. */
    const bg = d.getElementById("acctFace").style.backgroundImage;
    const urls = bg.match(/url\("(?:[^"\\]|\\.)*"\)/g) || [];
    ok(urls.length === 2 && urls.every((u) => u.startsWith('url("https://textures.minecraft.net/')),
       "la tete du compte : deux url() seulement, toutes deux sur textures.minecraft.net");
  }

  console.log("\n=== Cote principal : le ping ne rend que des nombres ===");
  {
    const main = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");
    const bloc = main.slice(main.indexOf('ipcMain.handle("server-ping"'));
    const rep = bloc.slice(bloc.indexOf("const reponse"), bloc.indexOf("const reponse") + 1200);
    ok(/online:\s*j\.players && Number\.isSafeInteger\(j\.players\.online\)/.test(rep),
       "players.online n'est retenu que s'il est un entier");
    ok(/max:\s*j\.players && Number\.isSafeInteger\(j\.players\.max\)/.test(rep),
       "players.max n'est retenu que s'il est un entier");

    /* Le fourre-tout de cfg-set : chaines bornees et booleens, rien d'autre. */
    const cfgSet = main.slice(main.indexOf('ipcMain.handle("cfg-set"'));
    const fin = cfgSet.indexOf("cfg[k] = v;");
    ok(fin > 0 && /typeof v !== "string" && typeof v !== "boolean"\) continue;/
         .test(cfgSet.slice(Math.max(0, fin - 600), fin)),
       "cfg-set : un objet ou un tableau ne tombe plus dans `cfg[k] = v`");
  }

  console.log("");
  if (fails) { console.log(fails + " echec(s)"); process.exit(1); }
  console.log("Tout est vert.");
  process.exit(0);
})();
