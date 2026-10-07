/**
 * L'emote partagee : trois programmes qui doivent se parler.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier existe
 * ------------------------------------------------------------------------
 *
 * Le client 1.8.9, le client 1.21 et le plugin Paper echangent sur un canal
 * dont le nom est une CHAINE, ecrite trois fois. Rien ne les relie : chacun
 * compile parfaitement avec sa propre valeur, et le jour ou l'une derive,
 * l'emote cesse simplement d'etre partagee — le paquet part, personne ne le
 * reprend, et chacun continue de voir la sienne. Aucune erreur, nulle part.
 *
 * C'est exactement la forme de defaut que ce depot a deja rencontree deux
 * fois : une chaine cablee d'un cote et muette de l'autre.
 *
 * Le FORMAT porte le meme risque. Le client envoie un octet, le plugin en
 * renvoie dix-sept — version, puis l'identifiant en deux longs. Un seul des
 * trois qui compte autrement, et le message est lu de travers.
 */

const fs = require("fs");
const path = require("path");
const { codeSeul } = require("./helpers/code-seul");

const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => {
  console.log((c ? "  ok   " : "  ECHEC") + "  " + l);
  if (!c) fails++;
};

const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const C189 = "mods-source/src/main/java/fr/evergreen/mods/EmoteReseau.java";
const C121 = "mods-source-1.21/src/main/java/fr/evergreen/mods/EmoteReseau.java";
const PLUG = "plugin/src/main/java/fr/evergreen/plugin/EverGreenPlugin.java";

console.log("");
console.log("=== Les trois bouts nomment le MEME canal ===");
{
  /* La 1.8.9 porte le nom entier ; la 1.21 et le plugin le composent de deux
     morceaux. On reconstruit, et on compare les trois. */
  const m189 = lire(C189).match(/CANAL\s*=\s*"([^"]+)"/);
  const espace = lire(C121).match(/ESPACE\s*=\s*"([^"]+)"/);
  const sujet = lire(C121).match(/SUJET\s*=\s*"([^"]+)"/);
  const mPlug = lire(PLUG).match(/CANAL_EMOTE\s*=\s*"([^"]+)"/);

  ok(m189 !== null, "1.8.9 declare un canal");
  ok(espace !== null && sujet !== null, "1.21 declare un canal");
  ok(mPlug !== null, "le plugin declare un canal");

  if (m189 && espace && sujet && mPlug) {
    const nom121 = espace[1] + ":" + sujet[1];
    ok(m189[1] === nom121,
       `1.8.9 et 1.21 : ${m189[1]} === ${nom121}`);
    ok(m189[1] === mPlug[1],
       `le client et le plugin : ${m189[1]} === ${mPlug[1]}`);

    /* Forme MODERNE, « espace:sujet ».
     *
     * Paper refuse depuis la 1.13 d'enregistrer un canal qui n'a pas deux
     * parties : l'ancienne forme « EverGreen|Emote » n'aurait pas pu etre
     * declaree cote serveur, et le plugin aurait echoue au demarrage. La 1.8
     * n'impose aucune forme, donc le nom moderne passe des deux cotes. */
    ok(/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(m189[1]),
       "la forme est celle que Paper accepte : " + m189[1]);
  }
}

console.log("");
console.log("=== Et le MEME format ===");
{
  const s189 = codeSeul(lire(C189));
  const s121 = codeSeul(lire(C121));
  const plug = codeSeul(lire(PLUG));

  /* Le client envoie UN octet. Le plugin en attend exactement un : il ne
     devine pas ce que contiendrait un message plus long. */
  ok(/writeByte\(VERSION\)/.test(s189), "1.8.9 envoie la version seule");
  ok(/new byte\[\] \{ VERSION \}/.test(s121), "1.21 envoie la version seule");
  ok(/message\.length != 1/.test(plug), "le plugin n'accepte qu'un octet");

  /* Le plugin repond dix-sept : version, puis deux longs. Les deux clients
     doivent refuser plus court AVANT de lire — readLong sur un tampon trop
     petit leve, et ce serait sur le fil reseau. */
  ok(/new byte\[17\]/.test(plug), "le plugin renvoie dix-sept octets");
  ok(/readableBytes\(\) < 17/.test(
       codeSeul(lire("mods-source/src/main/java/fr/evergreen/mods/mixin/CanalEmoteMixin.java"))),
     "1.8.9 verifie la longueur avant de lire");
  ok(/length < 17/.test(s121), "1.21 verifie la longueur avant de lire");
}

console.log("");
console.log("=== Le style ne voyage pas ===");
{
  /* Le point de securite du canal.
   *
   * Les clients qui recoivent savent deja ce que l'emetteur porte : ils le
   * tiennent du relais, qui l'a verifie contre le catalogue et contre ce que
   * le joueur possede. Si le STYLE voyageait dans le message, n'importe quel
   * client modifie pourrait afficher une piece qu'il n'a pas achetee, et ni
   * le serveur ni les receveurs n'auraient de quoi en juger. */
  for (const [nom, f] of [["1.8.9", "mods-source"], ["1.21", "mods-source-1.21"]]) {
    const emote = codeSeul(lire(
      f + "/src/main/java/fr/evergreen/mods/mods/CosmeticEmoteMod.java"));
    ok(/EverGreenPresence\.wornBy\(/.test(emote),
       nom + " : le style des autres vient du relais, pas du paquet");
  }

  const plug = codeSeul(lire(PLUG));
  /* L'identifiant vient de la SESSION, jamais du corps du message : un
     client qui pretendrait etre quelqu'un d'autre verrait sa propre emote
     diffusee sous son nom. */
  ok(/emetteur\.getUniqueId\(\)/.test(plug),
     "le plugin prend l'identifiant de la connexion");
}

console.log("");
console.log("=== Le serveur borne ce qu'il diffuse ===");
{
  const plug = codeSeul(lire(PLUG));

  /* Le client s'impose un repos, mais le client est precisement ce qu'on ne
     controle pas : un client modifie peut marteler le canal, et chaque
     message coute un paquet a TOUS les joueurs proches. */
  ok(/REPOS_MS/.test(plug) && /derniereEmote/.test(plug),
     "un delai minimal est impose cote serveur");

  /* Diffuser a tout le serveur ferait un paquet par joueur connecte a chaque
     appui sur une touche. */
  ok(/PORTEE/.test(plug) && /distanceSquared/.test(plug),
     "seuls les joueurs proches sont prevenus");
  ok(/getWorld\(\) != la\.getWorld\(\)/.test(plug),
     "et « proche » exige le meme monde");
}

console.log("");
console.log("=== Rien ne casse quand le serveur ne relaie pas ===");
{
  /* C'est le cas le PLUS COURANT : un serveur sans le plugin. Le paquet part
     et personne ne le reprend. L'emote doit rester visible par son auteur,
     exactement comme avant — et surtout, rien ne doit lever. */
  for (const [nom, f] of [["1.8.9", C189], ["1.21", C121]]) {
    const src = codeSeul(lire(f));
    ok(/catch \(Throwable/.test(src),
       nom + " : un canal refuse ne remonte pas");
    ok(/isInSingleplayer\(\)/.test(src),
       nom + " : en solo, on n'annonce rien");
  }

  /* La file est remplie par le RESEAU. Sans plafond, un serveur bavard — ou
     hostile — la ferait grossir jusqu'a ce que la memoire manque. */
  for (const [nom, f] of [["1.8.9", C189], ["1.21", C121]]) {
    const src = codeSeul(lire(f));
    ok(/FILE_MAX/.test(src) && /pollFirst\(\)/.test(src),
       nom + " : la file recue est plafonnee");
  }
}

console.log("");
console.log("=== La particule n'est jamais posee depuis le fil reseau ===");
{
  /* Un paquet arrive sur le fil de Netty. Y poser une particule revient a
     modifier le monde pendant que le rendu le parcourt : c'est un plantage
     differe, dont la cause ne se voit pas dans la trace.
     *
     * La reception ne fait donc que RANGER, et le mod sort la file a son
     * battement. */
  const mixin = codeSeul(lire(
    "mods-source/src/main/java/fr/evergreen/mods/mixin/CanalEmoteMixin.java"));
  ok(!/addParticle/.test(mixin),
     "1.8.9 : le mixin ne dessine rien");
  ok(/EmoteReseau\.recevoir\(/.test(mixin),
     "il range, et c'est tout");

  const s121 = codeSeul(lire(C121));
  ok(!/addParticle/.test(s121),
     "1.21 : le recepteur ne dessine rien");

  for (const [nom, f] of [["1.8.9", "mods-source"], ["1.21", "mods-source-1.21"]]) {
    const emote = codeSeul(lire(
      f + "/src/main/java/fr/evergreen/mods/mods/CosmeticEmoteMod.java"));
    ok(/EmoteReseau\.prochaine\(\)/.test(emote),
       nom + " : c'est le battement du mod qui vide la file");
  }
}

console.log("");
console.log("=== Le mixin 1.8.9 est declare, et facultatif ===");
{
  const json = JSON.parse(lire("mods-source/src/main/resources/evergreen.mixins.json"));
  ok((json.client || []).includes("CanalEmoteMixin"),
     "CanalEmoteMixin figure dans la liste");

  /* require = 0 : si la cible disparait, l'emote cesse d'etre partagee et
     rien d'autre ne change. Refuser de charger le mod entier pour une
     decoration serait sans commune mesure. */
  const mixin = lire("mods-source/src/main/java/fr/evergreen/mods/mixin/CanalEmoteMixin.java");
  ok(/require = 0/.test(codeSeul(mixin)),
     "et il n'empeche pas le mod de charger s'il rate");

  /* HEAD sans cancellable : on REGARDE passer le paquet. Vanilla ignore
     poliment un canal inconnu, et les autres mods qui ecoutent doivent le
     recevoir aussi. */
  ok(!/cancellable\s*=\s*true/.test(codeSeul(mixin)),
     "il ne detourne pas le paquet des autres");
}

console.log("");
console.log("--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
