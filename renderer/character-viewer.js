/**
 * CharacterViewer — rendu 3D d'un personnage Minecraft dans le Locker.
 *
 * ------------------------------------------------------------------------
 * Le format de skin, et pourquoi une erreur ici est invisible jusqu'a ce
 * qu'on la voie
 * ------------------------------------------------------------------------
 *
 * Une skin Minecraft est une feuille de texture 64x64 (ou 64x32 pour
 * l'ancien format). Chaque partie du corps est un pave rectangulaire dont
 * les six faces sont decoupees a des coordonnees precises de cette feuille.
 * Se tromper d'une coordonnee ne casse rien visiblement au premier coup
 * d'oeil : la face existe, elle a une couleur, mais c'est la mauvaise
 * portion de la feuille — un bras affiche la texture d'une jambe, par
 * exemple. C'est reperable seulement en comparant methodiquement chaque
 * face a la reference du format, ce que teste ce fichier.
 *
 * Les coordonnees suivent le format documente pour les skins 64x64
 * (standard depuis la 1.8). Chaque partie a deux jeux de faces : une couche
 * de base (le corps) et une "overlay" legerement plus grande, destinee aux
 * accessoires portes dessus (chapeau, veste, manches longues). C'est cette
 * couche overlay qui sert de point d'attache aux cosmetiques : agrandir
 * legerement le cube de l'overlay et y projeter la texture du cosmetique
 * evite de retoucher le modele a chaque nouvel accessoire.
 *
 * ------------------------------------------------------------------------
 * Ce que ce fichier NE fait PAS
 * ------------------------------------------------------------------------
 *
 * Il ne telecharge aucune texture depuis Mojang : la CSP du launcher
 * l'interdit (`img-src 'self' data:`), et ce conteneur ne peut de toute
 * facon pas joindre textures.minecraft.net pour verifier le comportement en
 * conditions reelles. Toutes les textures viennent du disque local
 * (skins par defaut, cosmetiques du catalogue) ou d'une donnee deja
 * recuperee par le processus principal.
 */

/* Chemin relatif A CE FICHIER, qui vit dans renderer/ : three.js est donc
   sous ./vendor/, pas ../vendor/ (qui designerait la racine du depot, ou il
   n'y a rien). L'erreur etait invisible a la lecture et fatale a
   l'execution : locker-bridge.js importe ce fichier statiquement, donc un
   chemin faux ici fait echouer TOUT le graphe de modules au chargement.
   window.lockerInit n'etait alors jamais defini, et l'appel depuis app.js
   tombait dans son catch — lequel annonce « Apercu 3D indisponible sur cet
   appareil », accusant le materiel pour une faute de chemin. */
import * as THREE from "./vendor/three.module.min.js";

/** Taille d'un pixel de skin en unites de monde. Purement conventionnel. */
const U = 1 / 16;

/**
 * Decoupe rectangulaire dans la feuille de texture, en pixels skin.
 * (x, y) = coin superieur gauche ; (w, h) = dimensions.
 */
function uvBox(texW, texH, x, y, w, h) {
  const u0 = x / texW, v0 = y / texH;
  const u1 = (x + w) / texW, v1 = (y + h) / texH;
  // v est inverse : l'origine de la texture est en haut, celle des UV
  // three.js en bas. Ne pas inverser ici fait apparaitre le skin
  // verticalement retourne sur chaque face — erreur frequente et
  // trompeuse, puisque la forme du modele reste correcte.
  return { u0, v0: 1 - v0, u1, v1: 1 - v1 };
}

/**
 * Construit les UV des six faces d'un pave, a partir de son origine dans la
 * feuille de skin et de ses dimensions en pixels (largeur, hauteur,
 * profondeur).
 *
 * L'agencement d'une skin Minecraft place les six faces d'un membre les
 * unes a cote des autres selon un patron fixe : deux bandes horizontales,
 * la premiere pour dessus/dessous, la seconde pour les quatre faces
 * laterales dans l'ordre droite/avant/gauche/arriere. C'est ce patron que
 * reproduit cette fonction plutot que de coder chaque partie du corps a la
 * main six fois.
 */
function limbUV(texW, texH, ox, oy, w, h, d) {
  return {
    // Face du dessus et du dessous, sur la bande superieure.
    top:    uvBox(texW, texH, ox + d,     oy,         w, d),
    bottom: uvBox(texW, texH, ox + d + w, oy,         w, d),
    // Quatre faces laterales, sur la bande inferieure.
    right:  uvBox(texW, texH, ox,         oy + d,     d, h),
    front:  uvBox(texW, texH, ox + d,     oy + d,     w, h),
    left:   uvBox(texW, texH, ox + d + w, oy + d,     d, h),
    back:   uvBox(texW, texH, ox + d + w + d, oy + d, w, h),
  };
}

/**
 * Applique un jeu d'UV a une BoxGeometry.
 *
 * BoxGeometry range ses faces dans l'ordre +x, -x, +y (dessus),
 * -y (dessous), +z (avant), -z (arriere). Cet ordre est fixe par three.js
 * et ne se devine pas : s'y tromper permute des faces entre elles, ce qui
 * est aussi silencieux qu'une coordonnee UV fausse.
 *
 * +x n'est PAS la droite du personnage. Il regarde vers +z (la camera est
 * en +z, la face avant est +z) : sa droite est donc du cote -x — c'est
 * d'ailleurs la que sont poses armR et legR. Les regions « right » et
 * « left » du skin sont celles du PERSONNAGE (la region « right », a
 * gauche de la face avant dans la feuille, se replie sur le flanc qui
 * borde le bord gauche de l'image de face, c'est-a-dire sa droite). Donc :
 * +x recoit « left », -x recoit « right ». L'ordre inverse peignait le
 * flanc gauche avec la texture du flanc droit, et reciproquement.
 *
 * Le sens horizontal de chaque flanc est bon tel quel : sur +x, le sommet 0
 * de BoxGeometry est en z = +d/2 (l'avant), et le bord gauche de la region
 * « left » est justement celui qui touche la face avant ; sur -x, le
 * sommet 0 est en z = -d/2 (l'arriere), bord gauche de la region « right ».
 */
function applyBoxUV(geometry, uv) {
  const order = [uv.left, uv.right, uv.top, uv.bottom, uv.front, uv.back];
  const attr = geometry.attributes.uv;

  order.forEach((box, faceIndex) => {
    /* Chaque face a 4 sommets. BoxGeometry les range dans cet ordre :
     *
     *     0 ---- 1      0 = haut-gauche, 1 = haut-droite
     *     |      |      2 = bas-gauche,  3 = bas-droite
     *     2 ---- 3
     *
     * Le HAUT de la face doit donc recevoir le HAUT de la region de
     * texture. `uvBox` rend v0 pour le bord superieur de la region et v1
     * pour l'inferieur (v0 > v1, l'axe v montant vers le haut).
     *
     * Les sommets 0/1 recevaient v1 et les sommets 2/3 recevaient v0 :
     * chaque face lisait sa region A L'ENVERS. Le modele restait
     * parfaitement forme — d'ou le silence — mais le visage se retrouvait
     * sous le menton, les cheveux en bas du crane, et chaque membre avait
     * son epaule a la place de sa main.
     *
     * Le test qui gardait cette fonction ne comparait que les U. Il passait
     * donc au vert sur une image retournee, et c'est exactement ce qui est
     * arrive. */
    const i = faceIndex * 4;
    attr.setXY(i + 0, box.u0, box.v0);
    attr.setXY(i + 1, box.u1, box.v0);
    attr.setXY(i + 2, box.u0, box.v1);
    attr.setXY(i + 3, box.u1, box.v1);
  });
  attr.needsUpdate = true;
}

/** Une partie du corps : un cube (ou deux, si overlay demandee). */
class BodyPart {
  /**
   * @param {THREE.Material} matBase     opaque — la peau
   * @param {THREE.Material} matOverlay  decoupee — le vetement par-dessus
   *
   * DEUX materiaux, et c'est la regle de Minecraft, pas un raffinement.
   * Voir le commentaire de MinecraftCharacter pour ce que coutait le
   * materiau unique.
   */
  constructor(texW, texH, dims, base, overlay, matBase, matOverlay) {
    const [w, h, d] = dims;

    this.group = new THREE.Group();

    const baseGeo = new THREE.BoxGeometry(w * U, h * U, d * U);
    applyBoxUV(baseGeo, limbUV(texW, texH, base.x, base.y, w, h, d));
    this.baseMesh = new THREE.Mesh(baseGeo, matBase);
    this.group.add(this.baseMesh);

    if (overlay) {
      // L'overlay est legerement plus grand que la base (facteur historique
      // Minecraft : +0.5 pixel par face). Une overlay a la meme taille que
      // la base semble plaquee au lieu de porter un accessoire par-dessus.
      const grow = 0.5 * U;
      const overGeo = new THREE.BoxGeometry(w * U + grow * 2, h * U + grow * 2, d * U + grow * 2);
      applyBoxUV(overGeo, limbUV(texW, texH, overlay.x, overlay.y, w, h, d));
      this.overlayMesh = new THREE.Mesh(overGeo, matOverlay);
      this.group.add(this.overlayMesh);
    }
  }

  setPivotBottom(height) {
    // Les membres pivotent au point d'attache (l'epaule, la hanche), pas au
    // centre du cube. Sans ce recalage, une rotation de bras ferait tourner
    // le cube autour de son propre centre au lieu de l'epaule.
    this.group.children.forEach((m) => { m.position.y = -height / 2; });
  }
}

/**
 * Modele complet d'un personnage Minecraft, format "classic" (bras 4px) ou
 * "slim" (bras 3px, skins Alex).
 *
 * Le format slim suit le meme patron avec des bras larges de 3 : le depliage
 * de limbUV s'en deduit seul (dessus en (44,16) 3x4, face avant en (44,20)
 * 3x12, etc.). Seule la position change : le bras reste colle au torse, donc
 * son centre est a 5,5 pixels de l'axe au lieu de 6.
 */
export class MinecraftCharacter {
  constructor(texture, texW = 64, texH = 64, slim = false) {
    this.root = new THREE.Group();

    /* DEUX materiaux, et c'est la regle de Minecraft.
     *
     * Il n'y en avait qu'un, `transparent: true, alphaTest: 0.5`, partage
     * par la couche de peau ET par le vetement pose dessus. Consequence : un
     * pixel transparent de la couche de BASE etait decoupe comme s'il
     * s'agissait d'un vetement — il perçait un trou dans le corps.
     *
     * Beaucoup de skins ont des zones de base transparentes, parce que leur
     * auteur n'a dessine que l'overlay a cet endroit. Le skin du
     * proprietaire en est un exemple : l'arriere de ses bras est entierement
     * transparent sur la couche de base. Resultat a l'ecran, « la moitie du
     * bras n'est pas visible ».
     *
     * Minecraft ne fait pas cela : il rend la base OPAQUE — l'alpha y est
     * ignore — et n'applique la decoupe qu'a l'overlay. C'est ce que font
     * les deux materiaux ci-dessous.
     *
     * Ils partagent la meme carte : changer de skin reste une seule
     * reference a remplacer de chaque cote (voir setTexture). */
    const materialBase = new THREE.MeshLambertMaterial({ map: texture });

    const materialOverlay = new THREE.MeshLambertMaterial({
      map: texture,
      transparent: true,
      alphaTest: 0.5,   // evite les halos translucides sur les bords decoupes
    });

    this.materialBase = materialBase;
    this.materialOverlay = materialOverlay;
    /* Conserve pour les appelants qui lisaient `material` : il designe
       desormais la couche de peau, celle qui porte le skin proprement dit. */
    this.material = materialBase;

    const mk = (dims, base, overlay) =>
      new BodyPart(texW, texH, dims, base, overlay, materialBase, materialOverlay);
    this._mk = mk;

    // Dimensions en pixels-skin : largeur, hauteur, profondeur.
    this.head  = mk([8, 8, 8],  { x: 0,  y: 0 },  { x: 32, y: 0 });
    this.torso = mk([8, 12, 4], { x: 16, y: 16 }, { x: 16, y: 32 });
    this.legR  = mk([4, 12, 4], { x: 0,  y: 16 }, { x: 0,  y: 32 });
    this.legL  = mk([4, 12, 4], { x: 16, y: 48 }, { x: 0,  y: 48 });

    // Positionnement vertical : pieds a y=0, tete vers le haut. Chaque
    // valeur est la somme des parties sous elle, en unites de monde.
    const legH = 12 * U, torsoH = 12 * U, headH = 8 * U;

    this.legR.group.position.set(-2 * U, legH / 2, 0);
    this.legL.group.position.set(2 * U, legH / 2, 0);
    this.torso.group.position.set(0, legH + torsoH / 2, 0);
    this.head.group.position.set(0, legH + torsoH + headH / 2, 0);
    this.head.group.position.y += 0; // pivot centre : correct pour la tete

    for (const part of [this.head, this.torso, this.legR, this.legL]) {
      this.root.add(part.group);
    }

    /* Les bras a part : ce sont les seules pieces qui dependent du modele
       (classic ou slim), et un changement de skin peut en changer. */
    this.slim = null;
    this.setSlim(slim);

    // Le modele est construit centre sur l'axe vertical mais pieds a
    // l'origine ; on le redescend de moitie pour centrer la camera sur le
    // torse plutot que sur les pieds.
    this.root.position.y = -(legH + torsoH + headH) / 2;

    /* Rotation voulue par le joueur, en radians. Distincte de
       `root.rotation.y`, que le balancement de repos reecrit a chaque
       image — voir idle(). */
    this.rotationJoueur = 0;
  }

  /**
   * Pose les bras au format demande : 4 pixels (classic) ou 3 (slim).
   *
   * Un skin slim rendu avec des bras de 4 lisait une colonne de pixels qui
   * n'appartient a aucune face : la region du bras slim fait 3 de large, la
   * quatrieme colonne est vide (transparente) ou celle de la face voisine.
   * D'ou des bras trop larges, a la tranche arriere decalee.
   *
   * Hauteur : le HAUT du bras est au niveau du haut du torse (24 pixels
   * au-dessus des pieds). Il etait pose un pixel plus bas, ce qui faisait
   * depasser le torse au-dessus des epaules.
   */
  setSlim(slim) {
    slim = !!slim;
    if (this.slim === slim) return;
    this.slim = slim;

    for (const bras of [this.armR, this.armL]) {
      if (!bras) continue;
      this.root.remove(bras.group);
      bras.group.traverse((n) => { if (n.geometry) n.geometry.dispose(); });
    }

    const l = slim ? 3 : 4;
    this.armR = this._mk([l, 12, 4], { x: 40, y: 16 }, { x: 40, y: 32 });
    this.armL = this._mk([l, 12, 4], { x: 32, y: 48 }, { x: 48, y: 48 });

    /* Colle au torse (demi-largeur 4) : centre a 4 + l/2 de l'axe. Le pivot
       est l'epaule, au niveau du haut du torse (pieds 12 + torse 12). */
    const epaule = 24 * U;
    this.armR.group.position.set(-(4 + l / 2) * U, epaule, 0);
    this.armL.group.position.set((4 + l / 2) * U, epaule, 0);
    this.armR.setPivotBottom(12 * U);
    this.armL.setPivotBottom(12 * U);

    this.root.add(this.armR.group);
    this.root.add(this.armL.group);
  }

  /**
   * Change le skin affiche sans reconstruire le modele.
   *
   * Les six parties partagent un materiau unique : remplacer sa carte suffit
   * donc, et evite de recreer geometries et maillages a chaque connexion.
   *
   * `needsUpdate` est indispensable : three.js met en cache la texture
   * televersee au GPU, et sans ce drapeau le modele garderait l'ancienne
   * image malgre la nouvelle reference — une panne muette, ou tout parait
   * correct cote JavaScript et rien ne change a l'ecran.
   */
  setTexture(texture) {
    if (!texture) return;
    /* LES DEUX. N'en mettre qu'un a jour laisserait le vetement sur
       l'ancien skin et la peau sur le nouveau — un modele composite, moitie
       l'un moitie l'autre, sans la moindre erreur nulle part. */
    for (const m of [this.materialBase, this.materialOverlay]) {
      m.map = texture;
      m.needsUpdate = true;
    }
  }

  /** Anime une pose de presentation legere, appelee a chaque image. */
  /**
   * Balancement de repos.
   *
   * `root.rotation.y` etait ASSIGNE ici a chaque image. Le glisser de la
   * souris incrementait bien la rotation — et l'image suivante l'effacait,
   * soixante fois par seconde. Le geste ne repondait donc jamais, alors que
   * son code etait juste : c'est l'animation qui le recouvrait.
   *
   * La rotation voulue par le joueur vit desormais dans son propre champ, et
   * le balancement s'y AJOUTE au lieu de la remplacer. Il s'arrete pendant le
   * glisser : un modele qui oscille sous le curseur donne l'impression de
   * resister a la main qui le tourne.
   */
  idle(t, immobile) {
    this.armR.group.rotation.x = Math.sin(t * 0.9) * 0.06;
    this.armL.group.rotation.x = -Math.sin(t * 0.9) * 0.06;
    const balancement = immobile ? 0 : Math.sin(t * 0.35) * 0.05;
    this.root.rotation.y = this.rotationJoueur + balancement;

    /* La cape respire.
     *
     * Une amplitude volontairement faible : on montre un vetement au repos,
     * pas quelqu'un qui court. Plus large, l'oscillation fait passer la cape
     * a travers les jambes au point bas — un defaut bien plus visible que
     * l'absence de mouvement qu'il pretendait corriger.
     *
     * L'oscillation s'AJOUTE a l'inclinaison de repos, elle ne la remplace
     * pas : c'est la meme faute que le balancement du corps effacant la
     * rotation du joueur, et elle rendrait ici la cape verticale une fois
     * par cycle. */
    if (this.cape) {
      this.cape.rotation.x = CAPE_REPOS + Math.sin(t * 0.8) * 0.045;
    }

    /* Les ailes battent, tres peu.
     *
     * Chaque cote s'ecarte et se resserre autour de son ouverture de repos,
     * en opposition de phase avec rien du tout : les deux bougent ENSEMBLE,
     * parce qu'une paire d'ailes desynchronisee se lit comme un defaut de
     * rendu plutot que comme une animation. */
    if (this.ailes) {
      const battement = Math.sin(t * 1.1) * 0.07;
      const [g, d] = this.ailes.children;
      if (g) g.rotation.y = -AILE_OUVERTURE - battement;
      if (d) d.rotation.y = AILE_OUVERTURE + battement;
    }

    /* Le compagnon tourne, et il regarde devant lui.
     *
     * L'orbite reprend les valeurs du mod (rayon, vitesse, oscillation),
     * converties en unites de scene a la construction — voir
     * attacherCompagnon.
     *
     * L'orientation n'est pas un detail : le modele a un devant (sa gemme,
     * son coeur, ses antennes sont sur la face -Z) et il tourne autour du
     * joueur. Laisse sans rotation, il fait tout le tour en marchant de
     * cote. On fait donc pointer son -Z sur la tangente de l'orbite, ce qui
     * donne theta = pi - angle.
     *
     * Le compagnon n'est PAS dans le groupe qui subit le balancement : il
     * est accroche a `root` comme la cape, donc il suit la rotation que le
     * joueur imprime a la souris. C'est le comportement voulu — on tourne
     * autour de la scene, pas autour du personnage seul. */
    if (this.compagnon) {
      const o = this.compagnon.userData.orbite;
      const angle = t * o.vitesse;
      this.compagnon.position.set(
        Math.cos(angle) * o.rayon,
        o.hauteur + Math.sin(angle * 2.3) * o.oscillation,
        Math.sin(angle) * o.rayon
      );
      this.compagnon.rotation.y = Math.PI - angle;
    }
  }
}

/**
 * Cosmetique superpose : un plan texture positionne pres d'une partie du
 * corps (une cape derriere le torse, par exemple), plutot qu'un cube UV
 * mappe comme les parties du corps elles-memes.
 *
 * Ce choix est deliberate : les cosmetiques generes par CosmeticCatalog.js
 * sont des icones SVG plates, pas des textures 3D avec un patron UV. Les
 * projeter sur un plan est le seul rendu qui leur correspond sans inventer
 * une geometrie 3D que le catalogue ne fournit pas.
 */
/**
 * Placement par emplacement du catalogue.
 *
 * Les quatorze categories de CosmeticCatalog.js ne se portent pas au meme
 * endroit, et les faire toutes flotter devant le torse — ce que faisait la
 * version precedente pour les dix qu'elle ne nommait pas — donnait le meme
 * apercu a une cape, un compagnon et une trainee de pas.
 *
 * Chaque entree dit : taille du plan (en pixels de skin), position relative
 * au personnage, et rotation. `dos: true` retourne le plan pour qu'il se
 * lise correctement vu de derriere.
 *
 * Les valeurs sont volontairement approximatives. Un cosmetique du catalogue
 * est une icone SVG plate, pas un modele 3D : l'apercu situe la piece, il ne
 * pretend pas la reproduire. Une aura est donc un disque derriere le joueur,
 * pas un volume de particules — c'est la meilleure approximation possible a
 * partir de ce que le catalogue fournit reellement.
 */
const PLACEMENTS = {
  /* La cape n'est pas un plan, et c'est tout le sujet.
   *
   * Elle l'etait : un rectangle plat pose a un pixel derriere le torse,
   * exactement a l'aplomb du dos. Vu de derriere, on ne voyait pas une cape
   * mais une decalcomanie collee sur la peau — aucune epaisseur, aucun
   * decrochement aux epaules, rien qui pende.
   *
   * `cape: true` la fait passer par attacherCape() : un volume 10x16x1
   * accroche a la nuque, incline vers l'arriere, qui oscille. Les
   * dimensions sont celles de Minecraft. */
  cape:       { cape: true },

  /* Les ailes partagent le dos avec la cape, pas sa forme.
   *
   * Elles etaient dessinees a l'identique : meme rectangle, meme place, et
   * depuis que la cape est un volume drape, elles heritaient meme de son
   * drape. Une paire d'ailes plaquee dans le dos comme un tissu ne se lit
   * pas comme des ailes.
   *
   * Deux panneaux, un par cote, ouverts vers l'exterieur et legerement
   * relaches vers l'arriere : c'est le minimum qui distingue une aile d'une
   * cape a la premiere image. */
  back:       { ailes: true },

  /* Au-dessus de la tete. Le nametag monte plus haut que le chapeau : les
     deux peuvent etre equipes en meme temps, et se superposer les rendrait
     illisibles tous les deux. */
  hat:        { taille: 8,  y: "tete", dy: 6,  z: 0 },
  head:       { taille: 8,  y: "tete", dy: 6,  z: 0 },
  nametag:    { taille: 9,  y: "tete", dy: 11, z: 0 },

  /* Autour du joueur : grand disque en arriere-plan, legerement incline
     pour ne pas se confondre avec une cape. */
  aura:       { taille: 20, y: "torse", z: -5, inclinaison: 0.25 },
  background: { taille: 26, y: "torse", z: -7 },

  /* Au sol. Couche a plat (rotation x = -90 deg) pour se lire comme une
     empreinte plutot que comme un panneau vertical. */
  footstep:   { taille: 9,  y: "pieds", dy: 0.5, z: 1, plat: true },
  trail:      { taille: 11, y: "pieds", dy: 0.5, z: -3, plat: true },

  /* A cote du joueur, plus bas et plus petit : un compagnon se tient au
     sol, pas au niveau du visage. */
  pet:        { taille: 7,  y: "pieds", dy: 4, x: 8, z: 2 },

  /* Devant, a hauteur de regard — ce sont des effets que le joueur voit,
     pas que les autres voient sur lui. */
  crosshair:  { taille: 6,  y: "tete", dy: 0, z: 5 },
  kill:       { taille: 10, y: "torse", z: 5 },
  emote:      { taille: 10, y: "torse", dy: 2, z: 5 },
  animation:  { taille: 10, y: "torse", dy: 2, z: 5 },
};

/** Position par defaut, pour un emplacement que le catalogue ajouterait. */
const PLACEMENT_DEFAUT = { taille: 10, y: "torse", z: 3 };

export function attachFlatCosmetic(character, svgTexture, slot) {
  const p = PLACEMENTS[slot] || PLACEMENT_DEFAUT;

  /* Une cape se drape ; elle ne se colle pas. Voir attacherCape(). */
  if (p.cape) return attacherCape(character, svgTexture);

  /* Des ailes s'ouvrent. Voir attacherAiles(). */
  if (p.ailes) return attacherAiles(character, svgTexture);

  const geo = new THREE.PlaneGeometry(p.taille * U, p.taille * U);
  const mat = new THREE.MeshBasicMaterial({
    map: svgTexture, transparent: true, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);

  /* Trois hauteurs de reference plutot que des valeurs absolues : le modele
     peut changer de proportions sans que ce tableau devienne faux. */
  let base;
  if (p.y === "tete") base = character.head.group.position.y;
  else if (p.y === "pieds") base = character.legR.group.position.y - 6 * U;
  else base = character.torso.group.position.y;

  mesh.position.set((p.x || 0) * U, base + (p.dy || 0) * U, (p.z || 0) * U);

  if (p.plat) mesh.rotation.x = -Math.PI / 2;
  if (p.dos) mesh.rotation.y = Math.PI;
  if (p.inclinaison) mesh.rotation.x = p.inclinaison;

  character.root.add(mesh);
  return mesh;
}

/* Dimensions d'une cape Minecraft, en pixels de skin. Ce ne sont pas des
   valeurs choisies : ce sont celles du jeu. */
const CAPE_L = 10, CAPE_H = 16, CAPE_E = 1;

/* Inclinaison au repos, en radians (~11 deg).
 *
 * Sans elle, la cape pend a la verticale, plaquee contre les jambes : c'est
 * exactement l'aspect « collee au skin » qu'on cherche a corriger. Le jeu
 * lui-meme tient la cape ecartee du dos au repos, et c'est ce decrochement
 * qui la fait lire comme un vetement distinct. */
const CAPE_REPOS = 0.19;

/**
 * Attache une vraie cape dans le dos du personnage.
 *
 * ------------------------------------------------------------------------
 * Ce qui n'allait pas
 * ------------------------------------------------------------------------
 *
 * La cape etait un `PlaneGeometry` de dix pixels de cote, pose a z = -3U —
 * soit un pixel derriere la face arriere du torse. Trois consequences,
 * toutes visibles sur une capture et aucune evidente a la lecture :
 *
 *   - aucune epaisseur : de profil, la cape disparaissait entierement ;
 *   - un carre, la ou une cape est nettement plus haute que large ;
 *   - collee au dos et parfaitement verticale, donc lue comme un motif
 *     imprime sur le torse plutot que comme un vetement.
 *
 * ------------------------------------------------------------------------
 * Ce qui la fait lire comme une cape
 * ------------------------------------------------------------------------
 *
 * Le point d'attache. Une cape ne flotte pas au milieu du dos : elle est
 * accrochee a la NUQUE et tombe de la. C'est pour cela qu'il y a un pivot
 * distinct du maillage — la rotation doit se faire aux epaules, pas au
 * centre du tissu, faute de quoi le haut s'ecarte du dos en meme temps que
 * le bas s'en rapproche.
 *
 * L'inclinaison de repos et le balancement font le reste : un tissu
 * parfaitement immobile et parfaitement vertical ne ressemble a rien.
 */
function attacherCape(character, texture) {
  /* Le pivot vit a la nuque, contre la face arriere du torse.
   *
   * Torse : 8 de large, 12 de haut, 4 de profond, centre a mi-hauteur. Sa
   * face arriere est donc a -2U, et l'overlay du torse deborde d'un demi
   * pixel : -2.5U. On se pose juste derriere, a -2.6U, sinon la cape entre
   * en conflit de profondeur avec la veste et clignote selon l'angle. */
  const pivot = new THREE.Group();
  const hautDuTorse = character.torso.group.position.y + 6 * U;
  pivot.position.set(0, hautDuTorse, -2.6 * U);
  pivot.rotation.x = CAPE_REPOS;

  const geo = new THREE.BoxGeometry(CAPE_L * U, CAPE_H * U, CAPE_E * U);

  /* Six materiaux, un par face.
   *
   * Seule la face EXTERIEURE porte l'illustration. Le personnage regarde
   * vers +Z, la cape pend derriere lui : sa face visible est donc -Z,
   * c'est-a-dire l'indice 5 dans l'ordre de three.js
   * (+X, -X, +Y, -Y, +Z, -Z).
   *
   * Plaquer la meme image sur les cinq autres faces etirerait l'icone sur
   * une tranche d'un pixel de large — le genre de detail qu'on ne remarque
   * qu'en tournant le modele, et qui trahit aussitot le trucage. Une
   * couleur sombre unie tient lieu de doublure et de tranche : c'est ce que
   * fait le jeu, dont la face interne de cape est un aplat. */
  const illustration = new THREE.MeshLambertMaterial({
    map: texture, transparent: true, side: THREE.FrontSide,
  });
  /* Assez sombre pour lire comme une doublure, assez claire pour que la
     tranche se detache du fond du panneau : a 0x1f232a, la cape vue de
     profil se confondait avec l'arriere-plan et semblait avoir disparu. */
  const doublure = new THREE.MeshLambertMaterial({ color: 0x343b45 });

  const mesh = new THREE.Mesh(geo, [
    doublure, doublure, doublure, doublure, doublure, illustration,
  ]);

  /* Le maillage pend SOUS le pivot : sa moitie de hauteur plus bas. C'est ce
     decalage qui fait tourner la cape autour des epaules. */
  mesh.position.y = -(CAPE_H * U) / 2;
  pivot.add(mesh);

  /* Le personnage retient sa cape pour l'animer — voir idle(). Sans cette
     reference, le balancement n'aurait aucun moyen de la trouver. */
  character.cape = pivot;

  character.root.add(pivot);
  return pivot;
}

/* Une aile, en pixels de skin. Plus haute que large : c'est ce qui la
   distingue d'un pan de tissu, avant meme le dessin qu'elle porte. */
const AILE_L = 11, AILE_H = 14;

/* Ouverture au repos, en radians (~28 deg de chaque cote). Assez pour qu'on
   voie deux panneaux distincts de face, pas au point d'occuper tout le
   cadre. */
const AILE_OUVERTURE = 0.49;

/* Inclinaison vers l'arriere, pour que les ailes ne coupent pas le torse. */
const AILE_RECUL = 0.12;

/**
 * Attache une paire d'ailes dans le dos.
 *
 * ------------------------------------------------------------------------
 * Pourquoi pas la meme chose qu'une cape
 * ------------------------------------------------------------------------
 *
 * L'emplacement `back` pointait sur le meme placement que `cape` : meme
 * rectangle, meme position, meme orientation. Depuis que la cape est un
 * volume drape accroche a la nuque, les ailes en heritaient jusqu'au drape —
 * une paire d'ailes tombant dans le dos comme un tissu.
 *
 * Ce qui fait lire « ailes » tient a deux choses, et aucune ne demande un
 * modele 3D que le catalogue ne fournit pas : elles sont DEUX, et elles sont
 * OUVERTES. Un seul panneau centre, ou deux panneaux parallelles, se lisent
 * comme un dossard.
 *
 * Chaque aile pivote depuis son bord INTERIEUR — le point d'attache au dos —
 * et non depuis son centre : faire tourner un panneau autour de son milieu
 * l'enfoncerait dans le torse d'un cote pendant qu'il s'en ecarte de
 * l'autre.
 */
function attacherAiles(character, texture) {
  const groupe = new THREE.Group();
  groupe.position.set(0, character.torso.group.position.y + 1 * U, -2.6 * U);

  const mat = new THREE.MeshLambertMaterial({
    map: texture, transparent: true, side: THREE.DoubleSide,
  });

  for (const cote of [-1, 1]) {
    /* Le pivot au bord interieur. L'aile est ensuite decalee de sa
       demi-largeur pour que ce bord-la coincide avec le pivot. */
    const pivot = new THREE.Group();
    pivot.position.set(cote * 1.5 * U, 0, 0);
    pivot.rotation.y = cote * AILE_OUVERTURE;
    pivot.rotation.x = AILE_RECUL;

    const geo = new THREE.PlaneGeometry(AILE_L * U, AILE_H * U);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.x = cote * (AILE_L * U) / 2;

    /* L'aile de gauche est le miroir de celle de droite : sans cela, les
       deux portent le dessin dans le meme sens et la paire parait de
       travers. */
    if (cote < 0) mesh.scale.x = -1;

    pivot.add(mesh);
    groupe.add(pivot);
  }

  /* Le personnage retient ses ailes pour les animer — voir idle(). */
  character.ailes = groupe;

  character.root.add(groupe);
  return groupe;
}

/* =========================================================================
   Compagnons — le seul cosmetique qui soit un vrai modele
   ========================================================================= */

/**
 * Un compagnon n'est pas une icone, et c'est le premier du catalogue.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce chemin existe a cote de attachFlatCosmetic
 * ------------------------------------------------------------------------
 *
 * Tout le reste du catalogue est une icone SVG : la projeter sur un plan est
 * le seul rendu honnete, et c'est ce que fait attachFlatCosmetic. Les
 * compagnons, eux, ont desormais une geometrie reelle sur le disque — une
 * liste de boites et un atlas 64x64 (voir core/ModelesCompagnons.js). Les
 * aplatir sur un carre de sept pixels reviendrait a jeter la seule donnee
 * 3D que le catalogue possede.
 *
 * ------------------------------------------------------------------------
 * Le depliage est deja ecrit, et c'est tout l'interet
 * ------------------------------------------------------------------------
 *
 * Les modeles suivent le « Box UV » de Minecraft : une boite (w, h, d) posee
 * a (u, v) occupe 2(d+w) x (d+h), dessus et dessous sur la bande haute, les
 * quatre cotes sur la bande basse. C'est exactement ce que `limbUV` applique
 * depuis toujours aux parties du corps — le format des skins. On ne reecrit
 * donc AUCUN code UV ici : la contrainte imposee au fournisseur des modeles
 * avait precisement pour but que ces deux mondes se rejoignent, et c'est
 * verifie par tests/modeles-compagnons.test.js.
 */

/**
 * Echelle de l'orbite, en unites de monde par bloc du jeu.
 *
 * Le mod fait tourner le compagnon a 0,85 bloc du joueur, 1,25 bloc au-
 * dessus de ses pieds (CosmeticParticlesMod.emitPet). Ici le personnage
 * mesure 32 pixels de skin, soit 2 unites, pour 1,8 bloc de haut en jeu.
 * Un bloc vaut donc 2 / 1,8 unite. Sans ce facteur, l'apercu montrerait une
 * orbite a 0,85 unite — presque moitie trop serree — et le compagnon
 * passerait dans le torse.
 */
const BLOC = 2 / 1.8;

/**
 * Ticks d'emission par seconde dans le mod.
 *
 * `vitesse` vaut 0,16 dans les modeles, et c'est un increment PAR EMISSION,
 * pas par seconde : le mod emet un tick sur deux a vingt ticks par seconde
 * (PET_EVERY = 2). L'apercu, lui, compte en secondes. Prendre 0,16 pour une
 * vitesse angulaire par seconde donnait une creature qui mettait quarante
 * secondes a faire un tour — immobile, a l'oeil.
 */
const EMISSIONS_PAR_SECONDE = 10;

/** Reduction du modele dans l'apercu. */
const COMPAGNON_ECHELLE = 0.55;

/**
 * Construit un compagnon voxel et l'accroche au personnage.
 *
 * @param {object} character  le personnage du viewer
 * @param {object} modele     le JSON de core/ModelesCompagnons.js
 * @param {THREE.Texture} texture  l'atlas, filtre au plus proche voisin
 * @returns {THREE.Group} le groupe a retirer de la scene
 */
export function attacherCompagnon(character, modele, texture) {
  const groupe = new THREE.Group();

  const aw = modele.atlas.largeur;
  const ah = modele.atlas.hauteur;

  /* Un seul materiau pour tout le modele : les boites partagent l'atlas, et
     en creer un par boite multiplierait les changements d'etat du GPU sans
     rien changer a l'image.

     `transparent` est FAUX et c'est voulu : l'atlas est entierement opaque
     la ou le patron le reclame (verifie pixel par pixel en test), et activer
     la transparence ferait trier ces dix paves par profondeur a chaque
     image — avec les artefacts de tri que cela implique sur des faces qui se
     touchent. */
  const mat = new THREE.MeshLambertMaterial({ map: texture });

  for (const b of modele.boites) {
    const [w, h, d] = b.taille;
    const [u, v] = b.uv;
    const [ox, oy, oz] = b.origine;

    const geo = new THREE.BoxGeometry(w * U, h * U, d * U);
    applyBoxUV(geo, limbUV(aw, ah, u, v, w, h, d));

    const mesh = new THREE.Mesh(geo, mat);
    /* `origine` est le coin, BoxGeometry est centree : sans le demi-pave,
       chaque partie se decale de sa propre moitie et la creature se
       disloque — d'autant plus que les boites n'ont pas la meme taille. */
    mesh.position.set((ox + w / 2) * U, (oy + h / 2) * U, (oz + d / 2) * U);
    groupe.add(mesh);
  }

  groupe.scale.setScalar(COMPAGNON_ECHELLE);

  /* Les parametres d'orbite voyagent avec le groupe : idle() ne doit pas
     avoir a retrouver le modele, et deux compagnons successifs n'ont pas
     forcement la meme orbite. */
  const a = modele.animation || {};
  groupe.userData.orbite = {
    rayon: (Number.isFinite(a.rayon) ? a.rayon : 0.85) * BLOC,
    vitesse: (Number.isFinite(a.vitesse) ? a.vitesse : 0.16) * EMISSIONS_PAR_SECONDE,
    oscillation: (Number.isFinite(a.oscillation) ? a.oscillation : 0.12) * BLOC,
    /* Hauteur de l'orbite, mesuree depuis les pieds comme en jeu. */
    hauteur: character.legR.group.position.y - 6 * U + 1.25 * BLOC,
  };

  /* Le personnage retient son compagnon pour l'animer — voir idle(). Sans
     cette reference, la creature reste figee a l'angle zero : posee a cote
     du joueur, elle ressemble a une statuette et pas a un compagnon. */
  character.compagnon = groupe;

  character.root.add(groupe);
  return groupe;
}

/* =========================================================================
   Preparation d'un skin : ancien format 64x32, et modele slim
   ========================================================================= */

/**
 * Recopies que fait Minecraft pour convertir un skin 64x32 en 64x64.
 *
 * L'ancien format n'a qu'un bras et qu'une jambe : le jeu fabrique les
 * membres gauches en recopiant, face par face et EN MIROIR horizontal, ceux
 * de droite. Sans cette conversion, le viewer lisait le bras et la jambe
 * gauches sous la ligne 32 — hors de l'image : des membres vides.
 *
 * Chaque entree : [x source, y source, largeur, hauteur, x cible, y cible],
 * en pixels d'un skin 64 de large. Valeurs reprises de la conversion du jeu.
 */
const ZONES_ANCIEN_FORMAT = [
  // Jambe : dessus, dessous, puis droite/avant/gauche/arriere.
  [4, 16, 4, 4, 20, 48], [8, 16, 4, 4, 24, 48],
  [0, 20, 4, 12, 24, 52], [4, 20, 4, 12, 20, 52],
  [8, 20, 4, 12, 16, 52], [12, 20, 4, 12, 28, 52],
  // Bras : memes six faces.
  [44, 16, 4, 4, 36, 48], [48, 16, 4, 4, 40, 48],
  [40, 20, 4, 12, 40, 52], [44, 20, 4, 12, 36, 52],
  [48, 20, 4, 12, 32, 52], [52, 20, 4, 12, 44, 52],
];

/**
 * Le skin est-il au format slim (bras de 3 pixels) ?
 *
 * `px` : pixels RGBA d'un skin 64x64 (ou d'un multiple), `largeur` : sa
 * largeur en pixels. Un skin slim laisse vides deux bandes que le bras
 * classic occupe : (50,16) 2x4, au bout du dessous, et (54,20) 2x12, au
 * bout de la face arriere.
 *
 * Ces bandes vides ne suffisent pas : certains skins classic ont l'arriere
 * du bras entierement transparent sur la couche de base (c'est le cas du
 * skin du proprietaire). On exige donc AUSSI que les colonnes 52-53 de la
 * bande laterale portent de la matiere : chez un slim, elles sont dans la
 * face arriere (51 a 53) ; chez un classic, elles sont aussi dans la face
 * arriere (52 a 55) — vide, si le dos du bras est transparent. La colonne
 * 51, elle, appartient au flanc du bras classic : elle ne distingue rien.
 */
function skinEstSlim(px, largeur) {
  const s = largeur / 64;
  const alpha = (x, y) => px[((Math.floor(y * s) * largeur) + Math.floor(x * s)) * 4 + 3];
  const vide = (x0, y0, w, h) => {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) if (alpha(x, y) !== 0) return false;
    }
    return true;
  };
  if (!vide(50, 16, 2, 4) || !vide(54, 20, 2, 12)) return false;
  return !vide(52, 20, 2, 12);
}

/**
 * Prepare une texture de skin pour le viewer.
 *
 * - Ancien format (deux fois plus large que haut) : converti en 64x64,
 *   membres gauches recopies en miroir comme le fait le jeu. La texture
 *   d'origine est alors liberee et remplacee.
 * - Modele : `modele` ("slim" ou "classic", donne par le profil Mojang) a
 *   priorite ; a defaut, il est deduit des pixels. Un skin 64x32 est
 *   toujours classic : le format slim n'existait pas.
 *
 * Toute impossibilite de lire les pixels (image d'une autre origine sans
 * CORS, pas de DOM) laisse la texture intacte, au format classic.
 *
 * @returns {{texture: THREE.Texture, slim: boolean}}
 */
export function preparerSkin(texture, modele) {
  const impose = modele === "slim" ? true : modele === "classic" ? false : null;
  const img = texture && texture.image;
  const w = img && (img.naturalWidth || img.width);
  const h = img && (img.naturalHeight || img.height);
  if (!w || !h || typeof document === "undefined") {
    return { texture, slim: impose === true };
  }

  const ancien = w === h * 2;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = ancien ? w : h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0);

    if (ancien) {
      const s = w / 64;
      for (const [sx, sy, zw, zh, dx, dy] of ZONES_ANCIEN_FORMAT) {
        ctx.save();
        ctx.translate((dx + zw) * s, dy * s);
        ctx.scale(-1, 1);   // le miroir horizontal du jeu
        ctx.drawImage(img, sx * s, sy * s, zw * s, zh * s, 0, 0, zw * s, zh * s);
        ctx.restore();
      }
      const neuve = new THREE.CanvasTexture(canvas);
      neuve.magFilter = texture.magFilter;
      neuve.minFilter = texture.minFilter;
      neuve.colorSpace = texture.colorSpace;
      texture.dispose();
      return { texture: neuve, slim: impose === true };
    }

    if (impose !== null) return { texture, slim: impose };
    const px = ctx.getImageData(0, 0, w, h).data;
    return { texture, slim: skinEstSlim(px, w) };
  } catch {
    /* Canvas « teinte » par une image sans CORS : pixels illisibles. */
    return { texture, slim: impose === true };
  }
}

/**
 * Construit une scene minimale prete a rendre dans un canvas donne.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {THREE.Texture} texture  skin deja prepare (voir preparerSkin)
 * @param {boolean} [slim]         bras de 3 pixels
 * @returns {{scene, camera, renderer, character, dispose}}
 */
export function createViewer(canvas, texture, slim = false) {
  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 0, 4.2);

  /* Hauteur du personnage, en unites de scene. Sert au cadrage : une
     distance figee ne peut pas convenir a la fois a un panneau large et a
     une colonne etroite. */
  const HAUTEUR_MODELE = 2.0;

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const key = new THREE.DirectionalLight(0xffffff, 1.0);
  key.position.set(2, 3, 4);
  scene.add(key);

  /* Un contre-jour, parce que le dos est justement ce qu'on vient regarder.
   *
   * La scene n'avait qu'une lumiere, placee DEVANT le personnage. Tourner le
   * modele pour voir sa cape le faisait donc passer dans l'ombre : il ne
   * restait que l'ambiante, et la cape apparaissait comme un aplat sombre
   * sans relief. « Y a rien », et c'etait vrai — l'eclairage etait braque
   * exactement du cote qu'on ne regardait pas.
   *
   * Moins intense que la principale : le but est de detacher la silhouette
   * du fond, pas d'aplatir le modele en l'eclairant de partout. */
  const contre = new THREE.DirectionalLight(0xdfe7ef, 0.55);
  contre.position.set(-2, 2, -4);
  scene.add(contre);

  scene.add(new THREE.AmbientLight(0xffffff, 0.55));

  const character = new MinecraftCharacter(texture, 64, 64, slim);
  scene.add(character.root);

  /**
   * Cadre le personnage entier, quelle que soit la forme du panneau.
   *
   * La camera etait posee a une distance FIXE. Elle convenait au panneau
   * dans lequel elle avait ete reglee, et rognait partout ailleurs : dans
   * une colonne etroite, c'est la largeur qui limite, et la tete sortait du
   * cadre par le haut.
   *
   * On calcule donc la distance qu'il faut pour que le modele tienne — en
   * hauteur ET en largeur — avec une marge. Le rapport d'aspect entre dans
   * le calcul : c'est precisement ce qui manquait.
   */
  function resize(w, h) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;

    const MARGE = 1.18;                       // un peu d'air autour du modele
    const demiChamp = (camera.fov * Math.PI / 180) / 2;

    /* Distance imposee par la hauteur, puis par la largeur. La plus grande
       des deux gagne : c'est elle qui garantit que rien ne depasse. */
    const parHauteur = (HAUTEUR_MODELE / 2) / Math.tan(demiChamp);
    const parLargeur = parHauteur / Math.max(camera.aspect, 0.0001);

    camera.position.z = Math.max(parHauteur, parLargeur) * MARGE;
    camera.updateProjectionMatrix();
  }

  function dispose() {
    renderer.dispose();
  }

  return { scene, camera, renderer, character, resize, dispose };
}
