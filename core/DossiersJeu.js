"use strict";

const fs = require("fs");
const path = require("path");

/**
 * Ce que contient un dossier de jeu : packs, mondes, captures.
 *
 * ------------------------------------------------------------------------
 * Pourquoi lire le disque plutot que tenir une liste
 * ------------------------------------------------------------------------
 *
 * Le joueur depose ses packs et ses mondes lui-meme, par l'explorateur, ou
 * les recoit d'un serveur. Une liste tenue par le launcher serait fausse le
 * jour ou il glisse un fichier sans passer par nous — c'est-a-dire tout de
 * suite. On regarde donc le dossier a chaque fois.
 *
 * ------------------------------------------------------------------------
 * Ce module ne modifie RIEN
 * ------------------------------------------------------------------------
 *
 * Il lit, il compte, il decrit. Activer un pack de ressources veut dire
 * reecrire `options.txt` ; supprimer un monde veut dire effacer le travail
 * de quelqu'un. Les deux meritent leur propre porte, explicite, et pas d'une
 * fonction dont le nom promet un inventaire.
 *
 * ------------------------------------------------------------------------
 * Le dossier vient du PROFIL
 * ------------------------------------------------------------------------
 *
 * Chaque version a le sien. Ce module ne le devine pas et ne le lit nulle
 * part : il le recoit. C'est ce qui a manque cinq fois ailleurs — le
 * launcher ecrivait dans le dossier global pendant que le jeu tournait dans
 * celui du profil.
 */

/** Au-dela, on s'arrete : une liste que personne ne peut parcourir ne sert pas. */
const MAX_ENTREES = 400;

/* Combien d'entrees un parcours de taille s'autorise a visiter.
 *
 * Un dossier de monde porte des milliers de fichiers de region : sans borne,
 * l'ouverture du panneau resterait figee plusieurs secondes. Au-dela, la
 * mesure s'arrete et se declare INCOMPLETE — c'est tout l'objet du drapeau
 * rendu par tailleDossier.
 *
 * Nomme et exporte pour que le test puisse franchir la borne sans la
 * recopier : un test qui porte son propre 4000 cesse de prouver quoi que ce
 * soit le jour ou le budget change ici. */
const BUDGET_PARCOURS = 4000;

/** Extensions d'image que la galerie sait montrer. */
const IMAGES = new Set([".png", ".jpg", ".jpeg", ".webp"]);

function lisible(octets) {
  if (!Number.isFinite(octets) || octets < 0) return "";
  if (octets < 1024) return octets + " o";
  if (octets < 1024 * 1024) return Math.round(octets / 1024) + " Ko";
  if (octets < 1024 * 1024 * 1024) return (octets / (1024 * 1024)).toFixed(1) + " Mo";
  return (octets / (1024 * 1024 * 1024)).toFixed(2) + " Go";
}

/** Entrees d'un dossier, triees, sans jamais lever. */
function entrees(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    /* Dossier absent : c'est le cas NORMAL avant la premiere partie, pas une
       panne. On rend une liste vide et l'interface dit « rien ici », ce qui
       est vrai. */
    return [];
  }
}

function statOuNull(p) {
  try { return fs.statSync(p); } catch { return null; }
}

/**
 * Taille d'un dossier, bornee en nombre d'entrees.
 *
 * ------------------------------------------------------------------------
 * Elle rend aussi si elle a pu tout compter
 * ------------------------------------------------------------------------
 *
 * Le budget existe pour une bonne raison : un dossier de monde peut porter
 * des dizaines de milliers de regions, et l'inventaire doit rester
 * instantane. Mais il ne rendait qu'un NOMBRE, et ce nombre etait alors un
 * sous-comptage presente comme une mesure. Un monde de plusieurs gigaoctets
 * s'affichait a quelques dizaines de megaoctets, sans rien pour le dire — et
 * l'on en conclut que la partie est presque vide.
 *
 * Ce depot tranche partout ailleurs dans l'autre sens : `modsSurVersion`
 * rend `null` plutot qu'un `false` qui mentirait, l'ecran des mondes signale
 * « sans level.dat » au lieu de cacher la ligne, et la boutique dit « 64 pas
 * encore actives ». Un chiffre incertain doit se presenter comme incertain.
 *
 * Les liens ne sont pas suivis, et ce n'est pas un oubli : `isDirectory()`
 * rend faux pour un lien symbolique comme pour une jonction Windows. Une
 * boucle de liens ne peut donc pas se former — et le budget l'arreterait de
 * toute facon.
 */
function tailleDossier(dir, restant) {
  let total = 0;
  let budget = restant === undefined ? BUDGET_PARCOURS : restant;
  let complet = true;
  const pile = [dir];

  while (pile.length) {
    if (budget <= 0) { complet = false; break; }
    const courant = pile.pop();
    for (const e of entrees(courant)) {
      if (budget-- <= 0) { complet = false; break; }
      const p = path.join(courant, e.name);
      if (e.isDirectory()) { pile.push(p); continue; }
      const st = statOuNull(p);
      if (st) total += st.size;
    }
  }

  /* Un dossier reste a explorer alors qu'on s'arrete : la mesure est
     partielle, meme si le budget n'est pas tout a fait epuise. */
  if (pile.length) complet = false;

  return { octets: total, complet };
}

/**
 * Combien d'entrees une liste a laissees de cote.
 *
 * Les listes sont plafonnees a MAX_ENTREES, et le disaient a personne : un
 * joueur avec quatre cent cinquante mondes en voyait quatre cents, sans
 * indice. Le nombre cache permet a l'interface de le dire.
 */
function restantes(dir) {
  const n = entrees(dir).length;
  return n > MAX_ENTREES ? n - MAX_ENTREES : 0;
}

/* ------------------------------------------------------------------ */

/** Packs de ressources deposes dans le dossier de jeu. */
function resourcePacks(gameDir) {
  const dir = path.join(gameDir, "resourcepacks");
  const out = [];
  for (const e of entrees(dir).slice(0, MAX_ENTREES)) {
    /* Un pack est un .zip OU un dossier : Minecraft accepte les deux, et
       n'en montrer qu'une moitie ferait croire a une disparition. */
    const estZip = e.isFile() && e.name.toLowerCase().endsWith(".zip");
    if (!e.isDirectory() && !estZip) continue;

    const p = path.join(dir, e.name);
    const st = statOuNull(p);

    /* Mesuree UNE fois : la mesure coute des acces disque, et l'inventaire
       doit rester instantane. Un fichier a une taille exacte ; un dossier
       peut avoir ete trop grand pour etre compte en entier. */
    const mesure = st && e.isDirectory() ? tailleDossier(p) : null;

    out.push({
      nom: e.name.replace(/\.zip$/i, ""),
      fichier: e.name,
      dossier: e.isDirectory(),
      taille: mesure ? mesure.octets : (st ? st.size : 0),
      tailleExacte: mesure ? mesure.complet : true,
      modifie: st ? st.mtime.toISOString() : null,
    });
  }
  return out.sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
}

/** Packs de shaders. Meme forme que les packs de ressources. */
function shaderPacks(gameDir) {
  const dir = path.join(gameDir, "shaderpacks");
  const out = [];
  for (const e of entrees(dir).slice(0, MAX_ENTREES)) {
    const estZip = e.isFile() && e.name.toLowerCase().endsWith(".zip");
    if (!e.isDirectory() && !estZip) continue;
    const p = path.join(dir, e.name);
    const st = statOuNull(p);

    /* Mesuree UNE fois : la mesure coute des acces disque, et l'inventaire
       doit rester instantane. Un fichier a une taille exacte ; un dossier
       peut avoir ete trop grand pour etre compte en entier. */
    const mesure = st && e.isDirectory() ? tailleDossier(p) : null;

    out.push({
      nom: e.name.replace(/\.zip$/i, ""),
      fichier: e.name,
      dossier: e.isDirectory(),
      taille: mesure ? mesure.octets : (st ? st.size : 0),
      tailleExacte: mesure ? mesure.complet : true,
      modifie: st ? st.mtime.toISOString() : null,
    });
  }
  return out.sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
}

/**
 * Mondes sauvegardes.
 *
 * Le nom AFFICHE par le jeu vit dans level.dat, au format NBT compresse.
 * On ne le decompresse pas : le nom de dossier suffit a s'y retrouver, et
 * embarquer un lecteur NBT pour un libelle serait payer cher une commodite.
 * La date de derniere partie, elle, se lit sans rien decoder — c'est la date
 * de modification de level.dat.
 */
function mondes(gameDir) {
  const dir = path.join(gameDir, "saves");
  const out = [];
  /* Trier AVANT de couper. La coupe se faisait dans l'ordre du disque
     (alphabetique) puis on triait par date : au-dela de MAX_ENTREES, les
     parties les plus RECENTES pouvaient disparaitre de la liste. La date
     se lit d'un stat de level.dat, peu couteux ; la mesure de taille, elle,
     ne se fait que sur ce qui sera montre. */
  const candidats = entrees(dir)
    .filter((e) => e.isDirectory())
    .map((e) => ({ e, level: statOuNull(path.join(dir, e.name, "level.dat")) }))
    .sort((a, b) => (b.level ? b.level.mtimeMs : 0) - (a.level ? a.level.mtimeMs : 0))
    .slice(0, MAX_ENTREES);
  for (const { e, level } of candidats) {
    const p = path.join(dir, e.name);
    const mesure = tailleDossier(p);

    out.push({
      nom: e.name,
      taille: mesure.octets,
      /* Un monde depasse souvent le budget de parcours : le dire evite de
         lire quelques dizaines de megaoctets la ou il y en a plusieurs
         gigaoctets, et d'en conclure que la partie est presque vide. */
      tailleExacte: mesure.complet,
      joue: level ? level.mtime.toISOString() : null,
      /* Un dossier de saves sans level.dat n'est pas un monde : c'est un
         reste, ou un dossier que quelqu'un a pose la. Le dire evite de
         chercher pourquoi le jeu ne le propose pas. */
      valide: !!level,
      datapacks: entrees(path.join(p, "datapacks")).filter(
        (d) => d.isDirectory() || d.name.toLowerCase().endsWith(".zip")).length,
    });
  }
  /* La partie la plus recente d'abord : c'est celle qu'on cherche. */
  return out.sort((a, b) => String(b.joue || "").localeCompare(String(a.joue || "")));
}

/**
 * Data packs, qui appartiennent a un MONDE et non au jeu.
 *
 * C'est la difference qui surprend : un pack de ressources vaut pour toute
 * l'installation, un data pack ne vaut que pour la partie ou il est pose.
 * On les rend donc groupes par monde, jamais en liste plate — une liste
 * plate laisserait croire qu'ils s'appliquent partout.
 */
function dataPacks(gameDir) {
  const dir = path.join(gameDir, "saves");
  const out = [];
  for (const e of entrees(dir).slice(0, MAX_ENTREES)) {
    if (!e.isDirectory()) continue;
    const dp = path.join(dir, e.name, "datapacks");
    const packs = [];
    for (const d of entrees(dp).slice(0, MAX_ENTREES)) {
      const estZip = d.isFile() && d.name.toLowerCase().endsWith(".zip");
      if (!d.isDirectory() && !estZip) continue;
      const st = statOuNull(path.join(dp, d.name));
      packs.push({
        nom: d.name.replace(/\.zip$/i, ""),
        fichier: d.name,
        taille: st ? st.size : 0,
      });
    }
    if (packs.length) {
      out.push({ monde: e.name, packs: packs.sort((a, b) => a.nom.localeCompare(b.nom, "fr")) });
    }
  }
  return out.sort((a, b) => a.monde.localeCompare(b.monde, "fr"));
}

/** Captures d'ecran, la plus recente d'abord. */
function captures(gameDir) {
  const dir = path.join(gameDir, "screenshots");
  const out = [];
  /* Meme regle que les mondes : on filtre et on trie par date AVANT de
     couper. Les captures se nomment par date, donc l'ordre du disque est
     chronologique : couper d'abord gardait les 400 plus ANCIENNES et cachait
     justement les dernieres prises. */
  for (const e of entrees(dir)) {
    if (!e.isFile()) continue;
    if (!IMAGES.has(path.extname(e.name).toLowerCase())) continue;
    const st = statOuNull(path.join(dir, e.name));
    out.push({
      nom: e.name,
      taille: st ? st.size : 0,
      prise: st ? st.mtime.toISOString() : null,
      /* Le chemin complet sert a l'afficher. Il ne quitte pas la machine :
         c'est le renderer qui le charge en `file://`, la CSP l'y autorisant
         pour les images locales. */
      chemin: path.join(dir, e.name),
    });
  }
  return out.sort((a, b) => String(b.prise || "").localeCompare(String(a.prise || "")))
    .slice(0, MAX_ENTREES);
}

/**
 * Tout d'un coup, pour un dossier de jeu donne.
 *
 * Un seul appel plutot que six : les six onglets partagent le meme panneau,
 * et six allers-retours pour peindre un panneau qui s'ouvre d'un clic
 * feraient clignoter les onglets l'un apres l'autre.
 */
function inventaire(gameDir) {
  if (typeof gameDir !== "string" || !gameDir) {
    return { ok: false, error: "dossier de jeu inconnu" };
  }

  try {
    const m = mondes(gameDir);
    return {
      ok: true,
      gameDir,
      existe: !!statOuNull(gameDir),
      resourcepacks: resourcePacks(gameDir),
      shaderpacks: shaderPacks(gameDir),
      mondes: m,
      datapacks: dataPacks(gameDir),
      captures: captures(gameDir),

      /* Ce que les listes ont laisse de cote.
       *
       * Chacune est plafonnee a MAX_ENTREES, et ne le disait a personne : un
       * joueur avec quatre cent cinquante mondes en voyait quatre cents,
       * sans un indice. Une liste tronquee qui se presente comme complete
       * fait chercher ailleurs un monde qui est bien la.
       *
       * Les nombres sont rendus meme a zero : l'interface n'a pas a
       * distinguer « rien de cache » de « on ne sait pas ». */
      tronque: {
        resourcepacks: restantes(path.join(gameDir, "resourcepacks")),
        shaderpacks: restantes(path.join(gameDir, "shaderpacks")),
        mondes: restantes(path.join(gameDir, "saves")),
        captures: restantes(path.join(gameDir, "screenshots")),
      },
    };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

/* ------------------------------------------------------------------ */
/* Avant le lancement                                                  */
/* ------------------------------------------------------------------ */

/**
 * Les dossiers que le jeu suppose presents sans jamais les creer.
 *
 * « server-resource-packs » : la 1.8.9 le LISTE (FileUtils.listFiles, dans
 * ResourcePackLoader.deleteOldServerPack) des qu'un joueur accepte le pack
 * de textures d'un serveur, et leve « Parameter 'directory' is not a
 * directory » s'il manque — le jeu se ferme. Rien dans la 1.8.9 ne le cree.
 * La 1.21 le cree elle-meme, mais le poser ne lui coute rien et garde une
 * seule regle pour toutes les versions. Le mod 1.8.9 porte en plus un
 * garde-fou (PacksServeurMixin) pour un dossier efface en cours de partie.
 */
const DOSSIERS_REQUIS = ["server-resource-packs"];

/**
 * Cree les dossiers requis dans un dossier de jeu, avant le lancement.
 * Ne leve jamais : un dossier impossible a creer ne doit pas empecher de
 * jouer, il est seulement signale dans le retour.
 */
function preparerAvantLancement(gameDir) {
  const echecs = [];
  if (typeof gameDir !== "string" || !gameDir) return { ok: false, echecs: ["gameDir"] };
  for (const nom of DOSSIERS_REQUIS) {
    const p = path.join(gameDir, nom);
    try {
      const st = statOuNull(p);
      /* Un FICHIER du meme nom : on ne l'efface pas (ce n'est pas a nous de
         supprimer ce qu'un joueur a pose la), on le signale. */
      if (st && !st.isDirectory()) { echecs.push(nom); continue; }
      if (!st) fs.mkdirSync(p, { recursive: true });
    } catch {
      echecs.push(nom);
    }
  }
  return { ok: echecs.length === 0, echecs };
}

module.exports = {
  preparerAvantLancement,
  DOSSIERS_REQUIS,
  inventaire,
  restantes,
  resourcePacks,
  shaderPacks,
  mondes,
  dataPacks,
  captures,
  lisible,
  MAX_ENTREES,
  BUDGET_PARCOURS,
};
