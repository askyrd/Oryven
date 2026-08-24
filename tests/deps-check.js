/* Verifie que les dependances de developpement sont installees avant de
   lancer la suite.

   Sans ce controle, une dependance manquante fait echouer un test sur un
   « Cannot find module » noye au milieu d'une trace de pile — indiscernable
   d'une vraie regression, alors que la correction tient en une commande. */

const path = require("path");
const ROOT = path.resolve(__dirname, "..");

const need = {
  jsdom: "banc de test de l'interface",
  three: "verification geometrique du rendu 3D",
  pngjs: "verification du skin par defaut",
};

const missing = [];
for (const [pkg, why] of Object.entries(need)) {
  try {
    require.resolve(pkg, { paths: [ROOT] });
  } catch {
    missing.push(pkg + " (" + why + ")");
  }
}

if (missing.length) {
  console.error("\nDependances de developpement manquantes :");
  for (const m of missing) console.error("  - " + m);
  console.error("\n  npm install --no-save " +
                missing.map((m) => m.split(" ")[0]).join(" ") + "\n");
  process.exit(1);
}

console.log("Dependances de developpement : presentes.");
