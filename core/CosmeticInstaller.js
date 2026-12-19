"use strict";

/**
 * CosmeticInstaller — passe les cosmetiques equipes au jeu.
 *
 * ------------------------------------------------------------------------
 * Le probleme resolu
 * ------------------------------------------------------------------------
 *
 * La boutique vit dans le launcher, le rendu dans Minecraft. Deux processus
 * distincts, lances a des moments differents. Le mod doit donc pouvoir
 * apprendre, au demarrage du jeu, ce que le joueur a equipe.
 *
 * Le mod lit deja `config.json` pour savoir quels mods activer. On pourrait
 * y ajouter les cosmetiques, mais deux raisons l'en dissuadent : ce fichier
 * contient le compte et le jeton, qu'il vaut mieux ne pas donner a lire au
 * jeu ; et les textures doivent de toute facon etre ecrites quelque part
 * que le jeu peut atteindre.
 *
 * On ecrit donc un dossier dedie dans le repertoire de jeu :
 *
 *     <gameDir>/evergreen/
 *         equipped.json      ce qui est equipe, par emplacement
 *         capes/active.png   la texture de la cape equipee
 *         wings/active.png   la texture des ailes equipees
 *         hats/active.png    la texture du chapeau equipe
 *
 * ------------------------------------------------------------------------
 * Consequence de ce choix
 * ------------------------------------------------------------------------
 *
 * Le contenu cosmetique est decouple du jar du mod. Ajouter des capes ne
 * demande pas de reconstruire le mod : le launcher ecrit de nouvelles
 * textures, le mod les lit. C'est le seul moyen de faire evoluer la
 * boutique sans republier un jar a chaque fois.
 */

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

/**
 * La copie en place a-t-elle le meme CONTENU que la source ?
 *
 * La taille seule ne suffisait pas : un PNG retouche (une couleur changee)
 * garde souvent son octetage, et l'ancienne texture restait en jeu sans que
 * rien ne le signale. La taille reste un raccourci : differente, on recopie
 * sans rien lire. Sinon une empreinte sha256 tranche. Une cible absente ou
 * illisible renvoie faux : on recopie.
 */
function memeContenu(src, cible) {
  let b;
  try { b = fs.statSync(cible); } catch { return false; }
  if (b.size !== fs.statSync(src).size) return false;
  const empreinte = (f) =>
    crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
  try { return empreinte(src) === empreinte(cible); } catch { return false; }
}

/**
 * Emplacements dont le rendu en jeu est reellement implemente.
 *
 * Les autres categories restent achetables et s'affichent dans le Locker,
 * mais rien ne les dessine en jeu. Les ecrire ici ferait croire au mod
 * qu'il doit les rendre, et il resterait silencieux — l'utilisateur
 * conclurait a une panne. Mieux vaut que le launcher sache ce qui est
 * effectivement rendu, et le dise.
 */
const RENDERABLE_SLOTS = new Set([
  "cape",      // texture appliquee au joueur
  "hat",       // chapeau : deux boites posees sur la tete
  "nametag",   // etiquette : couleur du nom au-dessus du joueur
  "animation", // animation : spirale de particules le long du joueur
  "aura",      // particules autour du joueur
  "trail",     // particules en deplacement
  "footstep",  // particules aux pieds
  "kill",      // particules a l'elimination
  "crosshair", // dessin HUD
  "back",      // ailes : modele texture dans le dos
  "head",      // aureole : anneau de particules au-dessus de la tete
  "pet",       // compagnon : lueur en orbite autour du joueur
  "emote",     // emote : spirale de particules, declenchee a la touche
]);

/**
 * Dossier de textures par defaut, pour un emplacement donne.
 *
 * Seules les capes illustrees portent un `textureDir` explicite : leurs
 * styles — « forest », « ocean » — portent des noms deja pris par la grille,
 * et deux fichiers ne peuvent pas se partager un nom. Tout le reste suit la
 * convention.
 */
const TEXTURE_DEFAUT = { cape: "capes", back: "wings", hat: "hats" };

/** Dossier SOURCE d'une piece, ou null si son emplacement n'a pas de texture. */
function dossierSource(item) {
  if (!item) return null;
  return item.textureDir || TEXTURE_DEFAUT[item.slot] || null;
}

/**
 * Emplacements qui font quelque chose DANS LE LAUNCHER, faute d'etre rendus
 * en jeu.
 *
 * Un seul, et il est desormais le SEUL emplacement du catalogue a ne pas se
 * dessiner en jeu : le fond de launcher, reellement applique par
 * `applyTheme()` dans renderer/app.js — qui pose un degrade sur `#bgTint`
 * depuis les deux couleurs du style, et un lisere sur le rail.
 *
 * Ce renvoi nommait « appliquerFond », une fonction qui n'a jamais existe
 * sous ce nom. Un audit a conclu de ce nom introuvable que la categorie
 * entiere etait inerte, et l'a ecrit — alors que la chaine est complete et
 * tenue par `tests/run.js`. Un renvoi perime coute plus cher qu'un renvoi
 * absent : il se verifie, et il repond faux.
 *
 * Les categories que ce commentaire citait autrefois comme inertes —
 * chapeaux, emotes, etiquettes, animations — ont toutes recu leur rendu
 * depuis. Il ne reste donc plus une seule piece achetable sans effet, ce qui
 * etait le but ; et le fond, lui, ne rejoindra jamais la liste du dessus :
 * un fond de launcher n'a rien a faire dans le jeu.
 */
const LAUNCHER_SLOTS = new Set(["background"]);

/**
 * Ce qu'une piece fait reellement, en un mot.
 *
 * ------------------------------------------------------------------------
 * Pourquoi trois etats et non deux
 * ------------------------------------------------------------------------
 *
 * (Deux seulement sont peuples aujourd'hui : 380 pieces « jeu » et 16
 * « launcher ». « inactif » n'est plus atteint par aucune piece — il reste
 * comme garde, pour qu'un emplacement ajoute sans rendu se signale au lieu
 * de se faire passer pour visible.)
 *
 * La boutique n'en connaissait que deux : « Visible en jeu » ou « Launcher
 * seulement ». Le second etait FAUX pour soixante-quatre pieces sur
 * quatre-vingts. Un joueur achetait un chapeau quatre cents Ory Coins, lisait
 * « Launcher seulement », et ne voyait rien — ni en jeu, ni dans le launcher.
 * Il n'avait aucun moyen de savoir que la piece etait inerte.
 *
 * Le depot a deja tranche ce genre de cas : trois mods dont le code ne faisait
 * rien ont ete marques INDISPONIBLE plutot que laisses activables. Meme
 * regle ici — on le dit, au lieu de le taire.
 */
function effetDe(slot) {
  if (RENDERABLE_SLOTS.has(slot)) return "jeu";
  if (LAUNCHER_SLOTS.has(slot)) return "launcher";
  return "inactif";
}

/* Les valeurs que `effetDe` peut rendre, nommees une fois.
 *
 * La boutique filtre dessus et doit donc savoir reconnaitre un effet valide
 * d'une chaine arbitraire venue du renderer. Elle en tenait sa propre liste ;
 * c'est la troisieme copie d'une meme enumeration dans ce depot, et les deux
 * premieres avaient deja divergé. */
const EFFETS = ["jeu", "launcher", "inactif"];

class CosmeticInstaller {
  /**
   * @param {string} gameDir       dossier .minecraft
   * @param {string} assetsDir     dossier assets/cosmetics du launcher
   * @param {object} cosmetics     CosmeticManager
   * @param {object} logger
   */
  /**
   * @param {object} currency  CurrencyManager, facultatif — sert seulement a
   *                           afficher le solde dans le menu en jeu, qui ne
   *                           permet aucun achat.
   */
  constructor(gameDir, assetsDir, cosmetics, logger = console, currency = null) {
    this.gameDir = gameDir;
    this.assetsDir = assetsDir;
    this.cosmetics = cosmetics;
    this.log = logger;
    this.currency = currency;
  }

  get outDir() {
    return path.join(this.gameDir, "evergreen");
  }

  /** Emplacements rendus en jeu, pour l'interface. */
  static renderableSlots() {
    return [...RENDERABLE_SLOTS];
  }

  static isRenderable(slot) {
    return RENDERABLE_SLOTS.has(slot);
  }

  /**
   * Ecrit l'etat courant dans le dossier de jeu.
   *
   * Appele juste avant le lancement : le joueur peut avoir change
   * d'equipement depuis la derniere partie, et un fichier perime afficherait
   * l'ancienne cape.
   *
   * @param {number|null} solde  solde de la source qui fait foi dans le mode
   *                             courant. Omis, on retombe sur le portefeuille
   *                             local — le bon en hors-ligne.
   */
  write(solde = null) {
    const equipped = this.cosmetics.equippedAll();
    const out = {
      version: 1,
      slots: {},
      notRendered: [],

      /* Solde de DEPART du menu en jeu — celui qu'il montre avant d'avoir pu
       * interroger le launcher.
       *
       * Il valait `this.currency.balance`, c'est-a-dire le portefeuille
       * LOCAL. En mode Microsoft ce portefeuille ne bouge plus : le temps de
       * jeu part au serveur et les achats y sont debites. Le menu en jeu
       * annoncait donc vingt-huit coins pendant que la boutique, elle, en
       * lisait quinze mille — deux ecrans du meme client, deux chiffres, et
       * aucun moyen de savoir lequel croire.
       *
       * L'appelant passe desormais le solde de la source qui fait foi dans
       * le mode courant. Sans argument, on retombe sur le portefeuille
       * local : c'est le bon en hors-ligne, et le moins faux ailleurs. */
      coins: solde != null ? Number(solde) : (this.currency ? this.currency.balance : 0),
    };

    for (const [slot, id] of Object.entries(equipped)) {
      if (!id) continue;

      const item = this.cosmetics.get(id);
      if (!item) continue;   // piece disparue du catalogue

      if (!RENDERABLE_SLOTS.has(slot)) {
        // On le consigne quand meme : cela permet a l'interface d'expliquer
        // pourquoi une piece equipee ne se voit pas en jeu.
        out.notRendered.push({ slot, id, name: item.name });
        continue;
      }

      out.slots[slot] = {
        id: item.id,
        style: item.style,
        name: item.name,
        colors: item.colors,
      };
    }

    try {
      fs.mkdirSync(this.outDir, { recursive: true });

      /* Les textures D'ABORD, equipped.json EN DERNIER. Le mod 1.8.9 lit
         equipped.json puis va chercher la texture qu'il annonce : pose en
         premier, il pouvait designer une cape dont active.png etait encore
         l'ancienne, ou absente. Ainsi, quand le fichier change, tout ce
         qu'il designe est deja en place. */
      const copied = this._copyTextures(out.slots);
      const biblio = this._writeLibrary();
      const pets = this._writeModelesCompagnons();

      // Ecriture atomique : le jeu peut lire ce fichier au demarrage pendant
      // que le launcher l'ecrit. Un fichier a demi ecrit serait illisible et
      // le mod repartirait sans cosmetiques.
      const target = path.join(this.outDir, "equipped.json");
      const tmp = target + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(out, null, 2));
      fs.renameSync(tmp, target);

      this.log.info(
        `Cosmetiques transmis au jeu : ${Object.keys(out.slots).length} rendu(s), `
        + `${out.notRendered.length} non rendu(s), ${copied} texture(s) copiee(s), `
        + `bibliotheque ${biblio.indexees} piece(s) indexee(s), `
        + `dont ${biblio.texturees} a texture `
        + `(${biblio.copiees} ecrite(s) cette fois), `
        + `${pets.modeles} modele(s) de compagnon.`);

      return { ok: true, rendered: Object.keys(out.slots), notRendered: out.notRendered };

    } catch (e) {
      // Un echec ici ne doit pas empecher de jouer : on perd les
      // cosmetiques, pas la partie.
      this.log.error("Cosmetiques non transmis — la partie se lance sans.", e);
      return { ok: false, error: String(e && e.message || e) };
    }
  }

  /**
   * Copie les textures necessaires.
   *
   * Seules celles qui sont equipees sont copiees, pas les trente-deux : le
   * dossier de jeu n'a pas a accumuler des textures inutilisees, et la copie
   * est refaite a chaque lancement de toute facon.
   */
  _copyTextures(slots) {
    // Emplacement -> sous-dossier ou le JEU lira la texture. Le nom du
    // fichier y est toujours `active.png` : le mod n'a pas a connaitre les
    // styles, donc ajouter un style ne demande aucun changement dans le mod.
    const DESTINATIONS = [["cape", "capes"], ["back", "wings"], ["hat", "hats"]];

    let copied = 0;
    for (const [slot, dossier] of DESTINATIONS) {
      copied += this._copyOne(slots[slot], dossier);
    }
    return copied;
  }

  /**
   * Ecrit la bibliotheque COMPLETE des textures, et son index.
   *
   * ----------------------------------------------------------------------
   * Pourquoi toutes, et pas seulement celles qu'on porte
   * ----------------------------------------------------------------------
   *
   * Jusqu'ici le launcher ne copiait que la piece equipee, ce qui suffisait
   * tant que les cosmetiques etaient strictement locaux. Maintenant que le
   * mod dessine aussi ceux des AUTRES joueurs, il lui faut la texture de la
   * cape d'autrui — qu'il ne peut pas deviner, et qu'il serait absurde de
   * telecharger en jeu alors qu'elle est deja sur le disque.
   *
   * Le cout est nul a l'echelle du reste : cent seize fichiers, 480 Ko en
   * tout, a cote des centaines de megaoctets d'un jeu Minecraft installe.
   *
   * L'index, lui, est ce qui evite au relais de dicter un chemin de fichier.
   * Le relais ne transmet que des IDENTIFIANTS ; c'est le launcher — qui
   * connait le catalogue — qui dit ou se trouve la texture correspondante.
   * Un identifiant inconnu du mod ne dessine rien, il n'ouvre aucun fichier.
   */
  /**
   * Les modeles voxel des compagnons, pour que le jeu les DESSINE.
   *
   * ------------------------------------------------------------------------
   * Ce qui manquait
   * ------------------------------------------------------------------------
   *
   * Le compagnon etait une particule en orbite, et le launcher n'envoyait
   * rien d'autre que son style — `dossierSource()` ne connait pas
   * l'emplacement `pet`, donc aucune texture ne partait. Les quarante-huit
   * modeles vivaient dans la boutique et nulle part ailleurs.
   *
   * On depose donc, pour chaque style, le JSON du modele et son atlas sous
   * `evergreen/pets/<style>.json` et `.png`. Le mod n'a ainsi besoin de
   * connaitre ni les variantes ni la table qui les choisit : le launcher a
   * deja tranche, et une seconde table dans le Java finirait par diverger de
   * celle-ci.
   *
   * Les seize modeles pesent environ cent kilo-octets. On ne recopie que ce
   * qui a change, par la meme comparaison de contenu que la bibliotheque.
   */
  _writeModelesCompagnons() {
    const dest = path.join(this.outDir, "pets");
    let modeles = 0, copies = 0;

    let MC = null;
    try {
      MC = require("./ModelesCompagnons");
    } catch (e) {
      /* Sans ce module, les compagnons restent des particules — c'est
         exactement l'etat d'avant, et ce n'est pas une raison de ne pas
         lancer la partie. */
      this.log.warn("Modeles de compagnons indisponibles : " + (e && e.message));
      return { modeles: 0, copies: 0 };
    }

    for (const item of (this.cosmetics.items || [])) {
      if (item.slot !== "pet") continue;

      const r = MC.lire(item.id);
      if (!r || !r.ok) continue;

      const idModele = MC.idModele(item.id);
      const srcJson = MC.chemin(idModele);
      const srcPng = MC.cheminAtlas(idModele);
      if (!fs.existsSync(srcJson) || !fs.existsSync(srcPng)) continue;

      try {
        fs.mkdirSync(dest, { recursive: true });
        for (const [src, nom] of [[srcJson, item.style + ".json"],
                                  [srcPng, item.style + ".png"]]) {
          const cible = path.join(dest, nom);
          if (memeContenu(src, cible)) continue;
          fs.copyFileSync(src, cible);
          copies++;
        }
        modeles++;
      } catch (e) {
        /* Un modele qui ne se copie pas en laisse quinze autres : on
           continue, et le compagnon concerne retombe sur sa particule. */
        this.log.warn("Modele de compagnon non transmis (" + item.id + ") : "
                      + (e && e.message));
      }
    }

    return { modeles, copies };
  }

  _writeLibrary() {
    const destRacine = path.join(this.outDir, "textures");
    const index = {};
    let copiees = 0;

    for (const item of (this.cosmetics.items || [])) {
      /* TOUTES les pieces sont indexees, pas seulement celles qui ont une
         texture. Une aura n'a pas de fichier — le jeu la dessine avec ses
         propres particules, choisies d'apres le STYLE. Sans son entree ici,
         le mod ne saurait pas quel style porte le joueur d'en face, et
         l'aura des autres ne se serait jamais affichee : une panne muette,
         puisque rien n'aurait leve d'erreur. */
      /* Le NOM vient avec. Le mod le reconstruisait sinon a partir de
         l'emplacement et du style — « Cape » + « ocean » — ce qui donne
         « Cape ocean » la ou la boutique dit « Cape Océan », et se trompe
         franchement sur les pieces dont le nom n'est pas mecanique. Deux
         noms pour une meme piece selon l'ecran ou on la regarde. */
      index[item.id] = { slot: item.slot, style: item.style, n: item.name };

      const dossier = dossierSource(item);
      if (!dossier) continue;   // emplacement sans texture (particules, HUD)

      const src = path.join(this.assetsDir, dossier, item.style + ".png");
      if (!fs.existsSync(src)) continue;

      index[item.id].tex = dossier + "/" + item.style + ".png";

      const dest = path.join(destRacine, dossier, item.style + ".png");

      /* La fiche d'une planche animee (voir _copyOne) voyage avec son image :
         la cape d'un AUTRE joueur s'anime de la meme facon que la notre. */
      const fiche = src.replace(/\.png$/, ".json");
      if (fs.existsSync(fiche)) {
        const ficheDest = dest.replace(/\.png$/, ".json");
        try {
          if (!memeContenu(fiche, ficheDest)) {
            fs.mkdirSync(path.dirname(ficheDest), { recursive: true });
            fs.copyFileSync(fiche, ficheDest);
          }
        } catch { /* sans fiche, la planche s'afficherait entiere : on ne la laisse pas passer pour une cape */ continue; }
      }

      /* Recopier cent seize fichiers a chaque lancement ne servirait a rien :
         ces textures ne changent qu'avec une version du launcher. On compare
         le CONTENU (voir memeContenu) : la taille seule laissait en place un
         PNG retouche au meme octetage. */
      try {
        if (memeContenu(src, dest)) continue;
      } catch { continue; }

      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
      copiees++;
    }

    // Ecriture atomique, pour la meme raison qu'equipped.json : le jeu peut
    // lire cet index pendant que le launcher le remplace.
    const cible = path.join(this.outDir, "catalogue.json");
    const tmp = cible + ".tmp";

    /* CE QUE LE JOUEUR POSSEDE, et ce qui se dessine vraiment.
     *
     * Le jeu ne recevait que l'EQUIPE. L'ecran Cosmetiques en jeu n'avait
     * donc rien d'autre a montrer : dix-huit pieces achetees, une seule
     * affichee — celle qu'on porte. L'ecran l'assumait meme en commentaire,
     * au motif qu'envoyer le catalogue entier serait trop cher. Or il est
     * deja envoye, juste au-dessus, et pese dix-huit kilo-octets : il ne
     * manquait que de dire lesquelles sont a lui.
     *
     * `rendus` evite une troisieme copie de la liste des emplacements
     * dessines. Le mod en tenait une, ecrite a la main, qui ignorait les
     * derniers rendus ajoutes : l'ecran annoncait qu'un compagnon achete ne
     * s'affiche pas, alors qu'il s'affiche depuis. Le launcher sait, il le
     * dit. */
    let possedees = [];
    try {
      possedees = this.cosmetics.ownedIds ? this.cosmetics.ownedIds() : [];
    } catch {
      /* Un coffre illisible ne doit pas empecher l'ecriture du catalogue :
         le mod retombe sur « rien de possede », ce qui est faux mais sans
         danger — la ou un catalogue absent prive AUSSI les autres joueurs de
         leurs cosmetiques. */
      possedees = [];
    }

    fs.writeFileSync(tmp, JSON.stringify({
      version: 1,
      pieces: index,
      owned: possedees,
      rendus: [...RENDERABLE_SLOTS],
    }));
    fs.renameSync(tmp, cible);

    return {
      copiees,
      indexees: Object.keys(index).length,
      texturees: Object.values(index).filter((v) => v.tex).length,
      possedees: possedees.length,
    };
  }

  /**
   * Copie la texture d'un emplacement, ou nettoie s'il est vide.
   *
   * Le nettoyage n'est pas un detail : sans lui, retirer sa cape dans le
   * launcher la laisserait affichee en jeu, le fichier restant sur le
   * disque. Le launcher dirait une chose, le jeu en montrerait une autre.
   */
  _copyOne(piece, dossier) {
    const destDir = path.join(this.outDir, dossier);

    if (!piece) {
      try {
        fs.rmSync(destDir, { recursive: true, force: true });
      } catch { /* absence normale */ }
      return 0;
    }

    /* Le dossier SOURCE n'est pas forcement celui de destination. Les capes
       illustrees vivent dans `capes-art/` parce que leurs styles portent des
       noms deja pris par la grille — « forest », « ocean » — et que deux
       fichiers ne peuvent pas se partager un nom. Le jeu, lui, lit toujours
       au meme endroit : c'est le catalogue qui sait d'ou vient la texture. */
    const item = this.cosmetics.get(piece.id);
    const source = dossierSource(item) || dossier;

    const src = path.join(this.assetsDir, source, piece.style + ".png");
    if (!fs.existsSync(src)) {
      this.log.warn("Texture absente : " + source + "/" + path.basename(src));
      return 0;
    }

    fs.mkdirSync(destDir, { recursive: true });
    fs.copyFileSync(src, path.join(destDir, "active.png"));

    /* Une cape animee est une PLANCHE d'images empilees, accompagnee de
       <style>.json : { frames, ms }. Le mod decoupe la planche d'apres ce
       fichier, et sans lui la lirait comme une seule image tres haute.
       Une cape ordinaire n'en a pas — et celui de la cape precedente doit
       disparaitre, sinon la nouvelle serait decoupee comme l'ancienne. */
    const jsonSrc = path.join(this.assetsDir, source, piece.style + ".json");
    const jsonDest = path.join(destDir, "active.json");
    if (fs.existsSync(jsonSrc)) fs.copyFileSync(jsonSrc, jsonDest);
    else fs.rmSync(jsonDest, { force: true });
    return 1;
  }

  /** Etat, pour l'interface. */
  status() {
    const equipped = this.cosmetics.equippedAll();
    const rendered = [];
    const notRendered = [];

    for (const [slot, id] of Object.entries(equipped)) {
      if (!id) continue;
      const item = this.cosmetics.get(id);
      if (!item) continue;
      (RENDERABLE_SLOTS.has(slot) ? rendered : notRendered)
        .push({ slot, id, name: item.name, category: item.categoryName });
    }

    return {
      rendered,
      notRendered,
      renderableSlots: [...RENDERABLE_SLOTS],
      outDir: this.outDir,
    };
  }
}

module.exports = {
  CosmeticInstaller, RENDERABLE_SLOTS, LAUNCHER_SLOTS, TEXTURE_DEFAUT,
  dossierSource, effetDe, EFFETS,
};
