"use strict";

/* Validation de `apiEndpoint`.

   Ce reglage n'est pas un reglage comme un autre. Il est recopie dans
   config.json, que le mod Java lit EN JEU pour y envoyer l'UUID du joueur,
   son pseudo et l'adresse du serveur sur lequel il se trouve (voir
   EverGreenPresence.java). Avant ce correctif, cfg-set l'acceptait par son
   cas generique — n'importe quelle chaine de moins de 2000 caracteres.

   Consequence concrete : une adresse en « http:// » expediait cette
   identite en clair, lisible par quiconque partage le reseau ; une adresse
   pointant ailleurs l'expediait a un tiers. Aucune des deux ne demandait
   autre chose que de coller une valeur dans un champ de texte.

   Les deux cotes sont verifies ici : le filtre du launcher (JS) et celui du
   mod (Java, lu comme texte — il n'y a pas de JVM dans cette suite). Ils
   doivent rester d'accord : le fichier de configuration est un fichier
   ordinaire, editable a la main, donc le mod ne peut pas se reposer sur le
   seul filtre du launcher. */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/* ------------------------------------------------------------------ */
/* Cote launcher : on rejoue la logique de cfg-set                      */
/* ------------------------------------------------------------------ */

const mainSrc = fs.readFileSync(ROOT + "/main.js", "utf8");

console.log("\n=== Le filtre existe et n'est pas le cas generique ===");
{
  ok(/if \(k === "apiEndpoint"\)/.test(mainSrc),
     "cfg-set traite apiEndpoint a part, pas par le fourre-tout des chaines");

  // La regression exacte a eviter : que le branchement disparaisse et que
  // la valeur retombe dans `cfg[k] = v` sans controle.
  const block = mainSrc.slice(mainSrc.indexOf('if (k === "apiEndpoint")'));
  ok(/new URL\(/.test(block.slice(0, 900)),
     "l'adresse est analysee comme URL, pas comparee a une chaine");
  ok(/https:/.test(block.slice(0, 900)),
     "https est exige");
  ok(/127\.0\.0\.1|loopback/.test(block.slice(0, 900)),
     "le bouclage est traite explicitement (l'API locale y ecoute en http)");
}

/* La logique elle-meme, extraite pour etre exercee sur des cas reels.
   Reproduire plutot qu'importer : main.js demarre Electron a l'import. */
function accepteLauncher(raw) {
  if (typeof raw !== "string") return false;
  const v = raw.trim();
  if (v === "") return true;              // vide = "pas de reglage", legitime
  if (v.length > 2000) return false;

  let u;
  try { u = new URL(v); } catch { return false; }

  const loopback = u.hostname === "127.0.0.1"
                || u.hostname === "localhost"
                || u.hostname === "[::1]"
                || u.hostname === "::1";

  const notreHote = u.hostname === "oryven-client.com";
  return (u.protocol === "https:" && notreHote) || (u.protocol === "http:" && loopback);
}

console.log("\n=== Seul notre relais recoit l'identite (revue du 06/12/2026) ===");
{
  const block = mainSrc.slice(mainSrc.indexOf('if (k === "apiEndpoint")'));
  ok(/notreHote/.test(block.slice(0, 1400)) && /relais\.ORIGINE/.test(block.slice(0, 1400)),
     "l'hote https est compare a celui du relais");
}

console.log("\n=== Adresses acceptees ===");
{
  const bonnes = [
    "https://oryven-client.com/api/oryven",
    "http://127.0.0.1:8765",          // API locale du launcher
    "http://localhost:8765",
    "",                                // champ vide : pas de reglage
  ];
  for (const v of bonnes) {
    ok(accepteLauncher(v) === true, "acceptee : " + JSON.stringify(v));
  }
}

console.log("\n=== Adresses refusees ===");
{
  const mauvaises = [
    // Le cas qui motive tout : identite du joueur en clair sur le reseau.
    "http://oryven-client.com/api/oryven",
    // https, mais chez un tiers : il recevrait le jeton de presence.
    "https://example.com/api",
    "https://oryven-client.com.attaquant.test/api",
    "http://192.168.1.50:8080",       // clair, hors machine
    "http://exemple.test/api",        // clair, hors machine
    "file:///etc/passwd",
    "ftp://exemple.test",
    "javascript:alert(1)",
    "pas-une-url",
    "//exemple.test",
    "a".repeat(2100),
  ];
  for (const v of mauvaises) {
    ok(accepteLauncher(v) === false, "refusee : " + JSON.stringify(v.slice(0, 60)));
  }
}

console.log("\n=== L'ancien comportement aurait tout accepte ===");
{
  /* Documente la regression corrigee : l'ancien cas generique se contentait
     de la longueur. On le rejoue pour montrer qu'il laissait passer
     exactement ce que le filtre refuse maintenant. */
  const ancien = (v) => !(typeof v === "string" && v.length > 2000);

  const clair = "http://oryven-client.com/api/oryven";
  ok(ancien(clair) === true && accepteLauncher(clair) === false,
     "reproduction : l'ancien acceptait le http en clair, le nouveau le refuse");

  ok(ancien("file:///etc/passwd") === true && accepteLauncher("file:///etc/passwd") === false,
     "reproduction : l'ancien acceptait file://, le nouveau le refuse");
}

console.log("\n=== Une adresse figee sur l'ancien Worker est migree (revue du 07/12/2026, H1) ===");
{
  /* Le lancement recopie l'adresse effective dans config.json : ceux qui
     ont joue du temps du Worker gardaient un *.workers.dev supprime, prioritaire
     sur le relais. main.js la remet a vide au chargement. */
  ok(/function apiEndpointPerime\(valeur\)/.test(mainSrc),
     "main.js porte la detection d'une adresse perimee");
  ok(/if \(apiEndpointPerime\(cfg\.apiEndpoint\)\)[\s\S]{0,200}cfg\.apiEndpoint = "";/.test(mainSrc),
     "et la remet a vide (= relais par defaut) au chargement");
  ok(mainSrc.indexOf("if (apiEndpointPerime(cfg.apiEndpoint))") < mainSrc.indexOf("const api = new ApiManager("),
     "avant que le premier client d'API ne lise la valeur");

  /* Rejeu de la regle (main.js demarre Electron a l'import). */
  const perime = (valeur) => {
    if (valeur === undefined || valeur === null || valeur === "") return false;
    if (typeof valeur !== "string") return true;
    let u;
    try { u = new URL(valeur); } catch { return true; }
    if (/\.workers\.dev$/i.test(u.hostname)) return true;
    const bouclage = u.hostname === "127.0.0.1" || u.hostname === "localhost"
                  || u.hostname === "[::1]" || u.hostname === "::1";
    if (u.protocol === "http:" && bouclage) return false;
    return !(u.protocol === "https:" && u.hostname === "oryven-client.com");
  };
  ok(perime("https://evergreen-relay.exemple.workers.dev"), "un *.workers.dev est migre");
  ok(perime("https://example.com/api"), "un autre hote est migre");
  ok(perime("http://oryven-client.com/api/oryven"), "notre hote en clair est migre");
  ok(!perime("https://oryven-client.com/api/oryven"), "notre relais est garde");
  ok(!perime("http://127.0.0.1:8765"), "l'API locale en bouclage est gardee");
  ok(!perime("") && !perime(undefined), "une valeur absente reste absente");
}

/* ------------------------------------------------------------------ */
/* Cote mod : la meme regle, lue dans le source Java                    */
/* ------------------------------------------------------------------ */

console.log("\n=== Le mod refait le controle de son cote ===");
{
  const javaRaw = fs.readFileSync(
    ROOT + "/mods-source/src/main/java/fr/evergreen/mods/EverGreenPresence.java", "utf8");

  /* Commentaires retires avant d'examiner la structure : ces fichiers sont
     abondamment commentes, et une fenetre de recherche mesuree en
     caracteres compterait surtout de la prose.

     Ce retrait est volontairement naif : il ne connait pas les chaines de
     caracteres, donc le « // » d'un littoral comme "https://" y est pris
     pour un debut de commentaire et la fin de ligne disparait. Sans
     consequence pour ce qu'on cherche ici (des structures, pas des URL),
     a condition de ne pas ecrire d'assertion sur une chaine contenant
     « // ». Les assertions plus bas portent donc sur des noms de methodes
     (getUserInfo, getHost) et sur des littéraux d'hote sans schema. */
  const javaSrc = javaRaw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

  ok(/static boolean isAcceptable\(/.test(javaSrc),
     "EverGreenPresence garde son point d'entree de controle d'adresse");

  // Il doit etre applique AVANT de programmer les envois, pas apres.
  const start = javaSrc.slice(javaSrc.indexOf("public static void start("));
  const gardePos = start.indexOf("isAcceptable");
  const envoiPos = start.indexOf("scheduleWithFixedDelay");
  ok(gardePos >= 0 && envoiPos >= 0 && gardePos < envoiPos,
     "le controle precede la programmation des envois");

  /* La garde doit SORTIR, pas seulement journaliser. On regarde le bloc
     entre le test et la programmation des envois : un return doit s'y
     trouver, sinon l'execution continue jusqu'aux envois malgre le refus. */
  const blocGarde = start.slice(gardePos, envoiPos);
  ok(/return;/.test(blocGarde),
     "une adresse refusee arrete le demarrage, elle ne journalise pas seulement");

  /* La regle elle-meme vit desormais dans AdresseLocale, partagee par
     EverGreenPresence et ModManager. Elle y a ete deplacee parce que les DEUX
     controles comparaient un prefixe de chaine :

         adresse.startsWith("http://127.0.0.1:")

     Ce qui precede un « @ » dans l'autorite d'une URL est de l'information
     d'utilisateur, pas un hote : http://127.0.0.1:8787@evil.example.com
     franchissait le controle en resolvant, pour java.net.URL, vers
     evil.example.com — et le jeton partait chez l'attaquant.

     On verifie donc la nouvelle implantation, avec la meme intention
     qu'avant : memes exceptions de bouclage des deux cotes, une divergence
     rendant l'API locale injoignable ou rouvrant le http vers l'exterieur. */
  const localeRaw = fs.readFileSync(
    ROOT + "/mods-source/src/main/java/fr/evergreen/mods/AdresseLocale.java", "utf8");
  const localeSrc = localeRaw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

  ok(/estBoucleLocale/.test(javaSrc) || /AdresseLocale/.test(javaSrc),
     "EverGreenPresence delegue son controle d'adresse");

  for (const hote of ["127.0.0.1", "localhost", "[::1]"]) {
    ok(localeSrc.includes('"' + hote + '"'),
       "bouclage reconnu cote mod : " + hote);
  }
  ok(/"https"/.test(localeSrc), "https reconnu cote mod pour le relais partage");

  /* Le coeur du correctif : sans ce refus, tout le reste est decoratif. */
  ok(/getUserInfo\(\)/.test(localeSrc),
     "l'information d'utilisateur est refusee — c'est elle qui permettait l'usurpation");
  ok(/getHost\(\)/.test(localeSrc),
     "la comparaison porte sur l'hote analyse, pas sur un prefixe de chaine");
  ok(!/startsWith\("http/.test(localeSrc),
     "aucun controle par prefixe de chaine ne subsiste");

  /* Et ModManager doit s'en servir, sinon le correctif n'atteint pas le
     chemin qui porte le jeton de l'API locale. */
  const mmRaw = fs.readFileSync(
    ROOT + "/mods-source/src/main/java/fr/evergreen/mods/ModManager.java", "utf8");
  const mmSrc = mmRaw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  ok(/AdresseLocale\.estBoucleLocale\(/.test(mmSrc),
     "ModManager passe par AdresseLocale avant de confier le jeton local");
  ok(!/startsWith\("http:/.test(mmSrc),
     "et n'a plus de controle par prefixe");
}

console.log("\n=== La version annoncee est celle qu'on execute ===");
{
  /* Le corps de /v1/presence porte un champ « version ». Cote 1.21, il
     valait « 1.21.1 » en dur — un reste du portage initial, jamais corrige
     quand l'arbre est passe a la 1.21.11. Chaque joueur de cette version
     etait donc enregistre au relais sous une version qui n'etait pas la
     sienne, et rien ne pouvait le signaler : une chaine litterale ne se
     perime pas bruyamment.

     Les deux arbres sont traites differemment, et c'est assume. La 1.21
     demande la version au client, ce qui ne peut pas diverger. La 1.8.9
     n'a pas cette API sous --release 8 : elle garde un litteral, et ce test
     le confronte a gradle.properties — la seule autre place ou la version
     visee est ecrite. */
  const p121 = fs.readFileSync(
    ROOT + "/mods-source-1.21/src/main/java/fr/evergreen/mods/EverGreenPresence.java", "utf8");

  ok(/getGameVersion\(\)/.test(p121),
     "1.21 : la version vient du client");
  ok(!/\\"version\\":\\"1\.[0-9]/.test(p121),
     "1.21 : plus aucune version de Minecraft ecrite en dur dans le corps");

  const p189 = fs.readFileSync(
    ROOT + "/mods-source/src/main/java/fr/evergreen/mods/EverGreenPresence.java", "utf8");
  const gradle = fs.readFileSync(ROOT + "/mods-source/gradle.properties", "utf8");
  const visee = (/^minecraft_version\s*=\s*(.+)$/m.exec(gradle) || [])[1];

  ok(!!visee, "1.8.9 : gradle.properties declare la version visee : " + visee);
  const litteral = (/\\"version\\":\\"([0-9][^\\"]*)\\"/.exec(p189) || [])[1];
  ok(litteral === (visee || "").trim(),
     "1.8.9 : le litteral du corps est celui vise (" + litteral + " / "
     + (visee || "?").trim() + ")");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
