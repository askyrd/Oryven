"use strict";

/**
 * Copie le catalogue des cosmetiques et les empreintes des codes promo dans
 * le plugin Oryven du site (site/plugins/oryven/data).
 *
 * Le relais PHP ne peut pas importer core/CosmeticCatalog.js comme le faisait
 * le Worker : il lit un JSON. Ce JSON est donc DERIVE, jamais edite a la main,
 * et tests/relais-php-catalogue.test.js echoue s'il ne correspond plus a la
 * source. Apres toute modification du catalogue :
 *
 *     node tools/exporter-catalogue-relais.js
 *
 * Seuls les champs utiles au relais sont gardes (prix pour debiter, nom pour
 * l'affichage, emplacement pour la presence) : pas les icones, qui pesent
 * des centaines de kilo-octets.
 */

const fs = require("fs");
const path = require("path");

const RACINE = path.join(__dirname, "..");
const DATA = path.join(RACINE, "site", "plugins", "oryven", "data");

function catalogueRelais() {
  const { buildCatalog } = require(path.join(RACINE, "core", "CosmeticCatalog.js"));
  return buildCatalog().map((it) => ({
    id: it.id,
    name: it.name,
    price: it.price,
    slot: it.slot,
    style: it.style,
    rarity: it.rarity,
  }));
}

function promos() {
  const brut = JSON.parse(fs.readFileSync(path.join(RACINE, "core", "promo-hashes.json"), "utf8"));
  return { entries: (brut.entries || []).map((e) => ({ label: e.label, hash: e.hash, coins: e.coins })) };
}

function ecrire() {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(path.join(DATA, "catalogue.json"), JSON.stringify(catalogueRelais(), null, 1) + "\n");
  fs.writeFileSync(path.join(DATA, "promo-hashes.json"), JSON.stringify(promos(), null, 1) + "\n");
}

module.exports = { catalogueRelais, promos, DATA };

if (require.main === module) {
  ecrire();
  console.log("catalogue et promos ecrits dans " + path.relative(RACINE, DATA));
}
