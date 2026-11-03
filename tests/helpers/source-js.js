"use strict";

/**
 * Extraire une fonction d'un module ES pour la tester telle qu'elle est
 * ecrite, sans bundler.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce detour
 * ------------------------------------------------------------------------
 *
 * renderer/character-viewer.js est un module ES qui importe three.js. Un
 * test Node classique ne peut pas le charger. La parade habituelle est de
 * recopier les fonctions pures dans le test — et c'est precisement le defaut
 * que ce depot passe son temps a corriger : deux ecritures de la meme regle,
 * dont une seule est testee, et rien qui mesure l'ecart.
 *
 * On lit donc le fichier reel, on en decoupe le corps de la fonction
 * demandee et on l'evalue. Le test porte alors sur le code livre.
 *
 * ------------------------------------------------------------------------
 * Sa limite, qu'il faut connaitre avant de s'en servir
 * ------------------------------------------------------------------------
 *
 * Le decoupage compte les accolades sans comprendre le JavaScript : une
 * accolade dans une chaine, un gabarit ou un commentaire du corps de la
 * fonction le ferait s'arreter au mauvais endroit. Il convient aux fonctions
 * de calcul — celles qu'on veut tester ici — et pas a du code qui construit
 * du texte. L'echec serait d'ailleurs bruyant (SyntaxError a l'evaluation),
 * pas silencieux.
 *
 * Ce fichier a d'abord vecu dans tests/viewer-geometry.test.js. Il en est
 * sorti le jour ou un second test en a eu besoin : deux copies d'un
 * decoupeur d'accolades auraient diverge, et la seconde aurait ete la plus
 * negligee des deux.
 */

const fs = require("fs");

/**
 * @param {string} src    le contenu du fichier source
 * @param {string} nom    le nom de la fonction a extraire
 * @param {object} deps   les fonctions du meme fichier dont elle depend
 * @returns {Function}    la fonction, evaluee
 */
function extraireFonction(src, nom, deps = {}) {
  /* `async` est capture : sans lui, le corps d'une fonction asynchrone
     s'evaluait en fonction ordinaire et son premier `await` levait une
     SyntaxError — un echec bruyant, mais qui fermait la porte aux fonctions
     asynchrones de main.js. */
  const re = new RegExp("(async\\s+)?function " + nom + "\\([^)]*\\)\\s*\\{");
  const m = src.match(re);
  if (!m) throw new Error("fonction introuvable : " + nom);

  let i = m.index + m[0].length, profondeur = 1;
  const debut = i;
  while (profondeur > 0) {
    if (i >= src.length) throw new Error("accolade non fermee pour : " + nom);
    if (src[i] === "{") profondeur++;
    if (src[i] === "}") profondeur--;
    i++;
  }
  const corps = src.slice(debut, i - 1);
  const params = m[0].slice(m[0].indexOf("(") + 1, m[0].indexOf(")"));

  const noms = Object.keys(deps);
  const fabrique = new Function(
    ...noms,
    "return " + (m[1] ? "async " : "") + "function(" + params + ") {" + corps + "};");
  return fabrique(...noms.map((k) => deps[k]));
}

/** Raccourci : lit le fichier puis extrait. */
function extraireDuFichier(fichier, nom, deps = {}) {
  return extraireFonction(fs.readFileSync(fichier, "utf8"), nom, deps);
}

/**
 * Extraire le gestionnaire d'un canal IPC de main.js, pour l'APPELER.
 *
 * ------------------------------------------------------------------------
 * Pourquoi
 * ------------------------------------------------------------------------
 *
 * `main.js` ne se charge pas hors d'Electron. Les tests du depot lisaient
 * donc ses gestionnaires avec des expressions regulieres — ce qui mesure une
 * orthographe, jamais un comportement. `chaines-ipc.test.js` verifie ainsi
 * que chaque canal invoque existe ; il ne peut pas voir qu'un canal existant
 * PERD la moitie de ce qu'on lui confie.
 *
 * C'est arrive : `shop-list` recopiait six champs de requete sur huit, et
 * deux filtres de la boutique etaient inertes chez le joueur alors que
 * l'interface, le coeur et le test les portaient.
 *
 * On decoupe donc le corps du gestionnaire et on l'evalue, en lui fournissant
 * ses dependances. Le test appelle alors le vrai pont.
 *
 * Meme limite que `extraireFonction` : le decoupage compte les accolades sans
 * comprendre le JavaScript. Elle est bruyante, pas silencieuse.
 *
 * @param {string} src   le contenu de main.js
 * @param {string} canal le nom du canal, tel qu'il est ecrit
 * @param {object} deps  les variables du module dont le corps a besoin
 */
function extraireHandlerIpc(src, canal, deps = {}) {
  const re = new RegExp(
    "ipcMain\\.handle\\(\\s*\"" + canal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    + "\"\\s*,\\s*(async\\s+)?\\(([^)]*)\\)\\s*=>\\s*\\{");
  const m = src.match(re);
  if (!m) throw new Error("handler introuvable ou d'une autre forme : " + canal);

  let i = m.index + m[0].length, profondeur = 1;
  const debut = i;
  while (profondeur > 0) {
    if (i >= src.length) throw new Error("accolade non fermee pour : " + canal);
    if (src[i] === "{") profondeur++;
    if (src[i] === "}") profondeur--;
    i++;
  }

  const corps = src.slice(debut, i - 1);
  const noms = Object.keys(deps);
  const fabrique = new Function(
    ...noms,
    "return " + (m[1] ? "async " : "") + "function(" + m[2] + ") {" + corps + "};");
  return fabrique(...noms.map((k) => deps[k]));
}

module.exports = { extraireFonction, extraireDuFichier, extraireHandlerIpc };
