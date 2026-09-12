#!/usr/bin/env python3
"""
Genere les 84 capes illustrees, a partir de la planche de reference.

------------------------------------------------------------------------
D'ou viennent ces capes
------------------------------------------------------------------------

`assets/cosmetics/sources/capes-illustrees.png` est une planche de 12 x 7
vignettes, une par cape. Elle est la SOURCE : ce fichier ne redessine rien,
il en extrait les pixels. Redessiner « de memoire » aurait donne des capes
ressemblantes, pas les capes demandees.

La planche est donc commitee avec le reste. Sans elle, ce generateur ne
serait pas reproductible — et un generateur qu'on ne peut pas relancer n'est
qu'un fichier mort a cote de ses sorties.

------------------------------------------------------------------------
Pourquoi 10 x 16, et ce que cela coute
------------------------------------------------------------------------

Le dos d'une cape Minecraft fait DIX pixels de large sur SEIZE de haut. Ce
n'est pas un choix : c'est la geometrie du jeu. Les vignettes de la planche
sont bien plus detaillees ; il faut donc les reduire, et la reduction perd
de l'information.

Elle se fait par couleur DOMINANTE de cellule, pas par moyenne : une moyenne
melange les teintes voisines et rend une bouillie terne, la dominante
conserve la palette du pixel art.

Ce qui survit mal : les motifs fins sur fond uni — les etoiles, la pluie,
l'eclair. Leur trait ne couvre qu'une fraction de cellule et le vote le
noie. Une regle de « preservation du trait » a ete essayee puis RETIREE :
mesuree, elle ne recuperait presque rien et introduisait une colonne
parasite au bord de plusieurs capes. Mieux vaut une reduction franche qu'une
heuristique qui abime ailleurs ce qu'elle repare ici.

------------------------------------------------------------------------
Sorties
------------------------------------------------------------------------

    assets/cosmetics/capes-art/<style>.png   texture Minecraft (64 x 32)
    core/cape-pack.js                        catalogue : prix, rarete,
                                             couleurs, et le dessin lui-meme

Un module JavaScript, pas un JSON : le relais importe deja
`core/CosmeticCatalog.js` de cette facon, et reutiliser un mecanisme
eprouve vaut mieux que d'en introduire un second qui ne se verifierait
qu'au deploiement.

Le dessin est stocke sous forme de palette + indices, ce qui permet a la
boutique d'afficher la VRAIE cape plutot qu'une silhouette generique.
"""

import collections
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from pixelart import Canvas, mix, darken  # noqa: E402
from pnglire import read_png  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = os.path.join(ROOT, "assets", "cosmetics", "sources", "capes-illustrees.png")
OUT_TEX = os.path.join(ROOT, "assets", "cosmetics", "capes-art")
OUT_PACK = os.path.join(ROOT, "core", "cape-pack.js")

# Decoupe de la planche, relevee sur l'image elle-meme (bandes de fond).
COLS = [(16, 104), (117, 205), (217, 305), (317, 405), (417, 502), (515, 601),
        (613, 700), (712, 798), (810, 898), (909, 998), (1009, 1098), (1110, 1197)]
LABELS = [(184, 195), (386, 398), (591, 603), (770, 782), (949, 960),
          (1101, 1113), (1256, 1268)]

W, H = 64, 32
BACK = (1, 1, 10, 16)
INSIDE = (12, 1, 10, 16)
TOP = (1, 0, 10, 1)
BOTTOM = (11, 0, 10, 1)
EDGE_R = (0, 1, 1, 16)
EDGE_L = (11, 1, 1, 16)

# Identifiants, dans l'ordre de lecture de la planche.
#
# « foliage » porte un nom different de la planche, ou deux vignettes sont
# toutes deux etiquetees BAMBOO : l'une montre des tiges, l'autre un
# feuillage. Deux pieces ne peuvent pas partager un identifiant, et deux
# entrees nommees pareil dans la boutique seraient indiscernables.
NOMS = [
    ["evergreen", "void", "nether", "end", "sky", "sunset",
     "sunrise", "night", "ocean", "volcano", "snow", "ice"],
    ["forest", "jungle", "desert", "savanna", "mountain", "cave",
     "lava", "rainbow", "pride", "pastel", "galaxy", "stars"],
    ["clouds", "thunder", "rain", "bamboo", "blossom", "rose",
     "lotus", "foliage", "leaf", "flower", "wind", "spiral"],
    ["chain", "diamond", "emerald", "gold", "iron", "coal",
     "redstone", "lapis", "amethyst", "quartz", "obsidian", "ancient"],
    ["blaze", "wither", "ender", "creeper", "skeleton", "zombie",
     "spider", "wolf", "fox", "panda", "cat", "rabbit"],
    ["tnt", "explosion", "fire", "water", "earth", "nature",
     "tech", "neon", "cyber", "stealth", "gamer", "levelup"],
    ["pirate", "knight", "dragon", "phoenix", "angel", "demon",
     "rune", "moon", "sun", "comet", "crystal", "treeoflife"],
]

LIBELLES = {
    "evergreen": "EverGreen", "void": "Néant", "nether": "Nether", "end": "End",
    "sky": "Ciel", "sunset": "Crépuscule", "sunrise": "Aurore", "night": "Nuit",
    "ocean": "Océan", "volcano": "Volcan", "snow": "Neige", "ice": "Glace",
    "forest": "Forêt", "jungle": "Jungle", "desert": "Désert", "savanna": "Savane",
    "mountain": "Montagne", "cave": "Caverne", "lava": "Lave",
    "rainbow": "Arc-en-ciel", "pride": "Fierté", "pastel": "Pastel",
    "galaxy": "Galaxie", "stars": "Étoiles",
    "clouds": "Nuages", "thunder": "Foudre", "rain": "Pluie", "bamboo": "Bambou",
    "blossom": "Cerisier", "rose": "Roses", "lotus": "Lotus",
    "foliage": "Feuillage", "leaf": "Feuille", "flower": "Fleurs",
    "wind": "Vent", "spiral": "Spirale",
    "chain": "Chaînes", "diamond": "Diamant", "emerald": "Émeraude", "gold": "Or",
    "iron": "Fer", "coal": "Charbon", "redstone": "Redstone", "lapis": "Lapis",
    "amethyst": "Améthyste", "quartz": "Quartz", "obsidian": "Obsidienne",
    "ancient": "Antique",
    "blaze": "Blaze", "wither": "Wither", "ender": "Enderman", "creeper": "Creeper",
    "skeleton": "Squelette", "zombie": "Zombie", "spider": "Araignée",
    "wolf": "Loup", "fox": "Renard", "panda": "Panda", "cat": "Chat",
    "rabbit": "Lapin",
    "tnt": "TNT", "explosion": "Explosion", "fire": "Feu", "water": "Eau",
    "earth": "Terre", "nature": "Nature", "tech": "Tech", "neon": "Néon",
    "cyber": "Cyber", "stealth": "Furtive", "gamer": "Gamer", "levelup": "Level Up",
    "pirate": "Pirate", "knight": "Chevalier", "dragon": "Dragon",
    "phoenix": "Phénix", "angel": "Ange", "demon": "Démon", "rune": "Rune",
    "moon": "Lune", "sun": "Soleil", "comet": "Comète", "crystal": "Cristal",
    "treeoflife": "Arbre de Vie",
}

# Rarete, attribuee au sujet — pas au hasard ni a la couleur.
#
#   legendaire  ce qu'on ne croise pas : mythes, boss, cosmos, la marque
#   epique      puissance et matieres rares
#   rare        biomes marques, mineraux, animaux
#   commun      nature ordinaire et materiaux de base
#
# Les bandes de prix reprennent celles de CosmeticCatalog.js, pour que les
# deux moities de la boutique restent comparables.
RARETES = {
    "legendary": (1225, 1950, [
        "evergreen", "void", "end", "galaxy", "ancient", "wither", "ender",
        "dragon", "phoenix", "angel", "demon", "comet", "treeoflife"]),
    "epic": (575, 1150, [
        "nether", "volcano", "cave", "lava", "stars", "thunder", "spiral",
        "diamond", "amethyst", "obsidian", "blaze", "creeper", "skeleton",
        "spider", "explosion", "tech", "neon", "cyber", "stealth", "levelup",
        "pirate", "knight", "rune", "moon", "sun", "crystal"]),
    "rare": (210, 550, [
        "sky", "sunset", "sunrise", "night", "ocean", "snow", "ice", "jungle",
        "desert", "savanna", "mountain", "rainbow", "pride", "pastel",
        "blossom", "rose", "lotus", "flower", "wind", "chain", "emerald",
        "gold", "redstone", "lapis", "quartz", "zombie", "wolf", "fox",
        "panda", "cat", "rabbit", "tnt", "fire", "water", "gamer"]),
    "common": (70, 200, [
        "forest", "clouds", "rain", "bamboo", "foliage", "leaf", "iron",
        "coal", "earth", "nature"]),
}

ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"


# --------------------------------------------------------------------------

def fond_planche(px):
    return px[0][0][:3]


def est_fond(c, fond, t=18):
    return all(abs(c[i] - fond[i]) <= t for i in range(3))


def boite(px, fond, x0, x1, y0b, y1b):
    ys = [y for y in range(y0b, y1b + 1)
          if any(not est_fond(px[y][x], fond) for x in range(x0, x1 + 1))]
    xs = [x for x in range(x0, x1 + 1)
          if any(not est_fond(px[y][x], fond) for y in range(y0b, y1b + 1))]
    return (xs[0], xs[-1], ys[0], ys[-1]) if xs and ys else None


def reduire(px, bx, largeur=10, hauteur=16):
    """Reduit une vignette au dos d'une cape, par couleur dominante."""
    x0, x1, y0, y1 = bx
    lw = (x1 - x0 + 1) / largeur
    lh = (y1 - y0 + 1) / hauteur
    out = []

    for j in range(hauteur):
        ligne = []
        for i in range(largeur):
            cx0 = int(round(x0 + i * lw)); cx1 = max(cx0, int(round(x0 + (i + 1) * lw)) - 1)
            cy0 = int(round(y0 + j * lh)); cy1 = max(cy0, int(round(y0 + (j + 1) * lh)) - 1)

            # On rogne le pourtour de la cellule : les pixels de bordure sont
            # lisses par l'antialiasing et fausseraient le vote.
            mx = max(0, (cx1 - cx0) // 5)
            my = max(0, (cy1 - cy0) // 5)

            comptes = collections.Counter()
            for y in range(cy0 + my, cy1 - my + 1):
                for x in range(cx0 + mx, cx1 - mx + 1):
                    c = px[y][x]
                    comptes[(c[0] // 8 * 8, c[1] // 8 * 8, c[2] // 8 * 8)] += 1

            if not comptes:
                c = px[(cy0 + cy1) // 2][(cx0 + cx1) // 2]
                ligne.append((c[0], c[1], c[2]))
                continue

            gagnant = comptes.most_common(1)[0][0]

            # Moyenne A L'INTERIEUR du groupe gagnant : on retrouve la teinte
            # exacte sans melanger avec les groupes voisins.
            tot = [0, 0, 0]; n = 0
            for y in range(cy0 + my, cy1 - my + 1):
                for x in range(cx0 + mx, cx1 - mx + 1):
                    c = px[y][x]
                    if (c[0] // 8 * 8, c[1] // 8 * 8, c[2] // 8 * 8) == gagnant:
                        tot[0] += c[0]; tot[1] += c[1]; tot[2] += c[2]; n += 1
            ligne.append(tuple(v // n for v in tot))
        out.append(ligne)
    return out


def quantifier(art, maxi=32):
    """
    Ramene le dessin a une palette bornee.

    Deux raisons, dans cet ordre : le pixel art se lit mieux avec peu de
    teintes, et une palette permet de stocker le dessin en 160 caracteres au
    lieu de 160 couleurs. La fusion se fait par couleurs les plus proches,
    jusqu'a tenir dans la borne.
    """
    couleurs = list({c for ligne in art for c in ligne})

    def dist(a, b):
        return sum((a[i] - b[i]) ** 2 for i in range(3))

    while len(couleurs) > maxi:
        meilleur = None
        for i in range(len(couleurs)):
            for j in range(i + 1, len(couleurs)):
                d = dist(couleurs[i], couleurs[j])
                if meilleur is None or d < meilleur[0]:
                    meilleur = (d, i, j)
        _, i, j = meilleur
        a, b = couleurs[i], couleurs[j]
        fusion = tuple((a[k] + b[k]) // 2 for k in range(3))
        couleurs = [c for k, c in enumerate(couleurs) if k not in (i, j)] + [fusion]

    def proche(c):
        return min(couleurs, key=lambda p: dist(c, p))

    return [[proche(c) for c in ligne] for ligne in art], couleurs


def hexa(c):
    return "#%02X%02X%02X" % c


def construire_texture(art):
    """Assemble la texture 64 x 32 au patron Minecraft."""
    cv = Canvas(W, H)

    x0, y0, w, h = BACK
    for j in range(h):
        for i in range(w):
            cv.put(x0 + i, y0 + j, art[j][i])

    # Interieur et tranches : derives du dessin, pas d'une couleur fixe. Une
    # cape dont l'interieur jure avec l'exterieur se voit des qu'elle bouge.
    plat = [c for ligne in art for c in ligne]
    moyen = tuple(sum(c[k] for c in plat) // len(plat) for k in range(3))
    haut = tuple(sum(art[0][i][k] for i in range(10)) // 10 for k in range(3))
    bas = tuple(sum(art[15][i][k] for i in range(10)) // 10 for k in range(3))

    cv.gradient(INSIDE, darken(haut, 0.45), darken(bas, 0.45))
    cv.gradient(EDGE_R, darken(haut, 0.6), darken(bas, 0.6))
    cv.gradient(EDGE_L, darken(haut, 0.6), darken(bas, 0.6))
    cv.gradient(TOP, darken(haut, 0.75), darken(haut, 0.75))
    cv.gradient(BOTTOM, darken(bas, 0.5), darken(bas, 0.5))
    return cv, moyen


def verifier(cv):
    """Le patron doit etre plein partout, et l'elytre transparente."""
    soucis = []
    regions = {"dos": BACK, "interieur": INSIDE, "dessus": TOP,
               "dessous": BOTTOM, "bord droit": EDGE_R, "bord gauche": EDGE_L}
    for nom, (x, y, w, h) in regions.items():
        opaques = sum(1 for j in range(h) for i in range(w)
                      if cv.get(x + i, y + j)[3] == 255)
        if opaques != w * h:
            soucis.append(f"region '{nom}' incomplete : {opaques}/{w * h}")
    elytre = sum(1 for j in range(H) for i in range(22, W) if cv.get(i, j)[3] != 0)
    if elytre:
        soucis.append(f"zone elytre non transparente : {elytre} pixels")
    return soucis


def rarete_de(nom):
    for cle, (_, _, membres) in RARETES.items():
        if nom in membres:
            return cle
    raise SystemExit("cape sans rarete : " + nom)


def prix_de(nom):
    """
    Prix etale dans la bande de sa rarete.

    Etale plutot qu'identique : quatre-vingt-quatre capes au meme prix par
    rarete donneraient une grille sans relief. L'ordre au sein d'une bande
    est celui de la liste, donc stable d'une generation a l'autre.
    """
    cle = rarete_de(nom)
    lo, hi, membres = RARETES[cle]
    rang = membres.index(nom)
    n = max(1, len(membres) - 1)
    brut = lo + (hi - lo) * rang / n
    pas = 5 if brut < 100 else 10 if brut < 500 else 25 if brut < 1500 else 50
    return int(round(brut / pas) * pas)


def main():
    if not os.path.exists(SOURCE):
        print("Planche de reference absente :", SOURCE)
        return 1

    _, _, px = read_png(SOURCE)
    fond = fond_planche(px)

    bandes = []
    haut = 0
    for (ls, le) in LABELS:
        bandes.append((haut, ls - 1)); haut = le + 1

    os.makedirs(OUT_TEX, exist_ok=True)
    entrees = []
    soucis_total = 0

    for r, (y0b, y1b) in enumerate(bandes):
        for c, (x0, x1) in enumerate(COLS):
            nom = NOMS[r][c]
            bx = boite(px, fond, x0, x1, y0b, y1b)
            if bx is None:
                print("  vignette introuvable :", nom); soucis_total += 1; continue

            art, palette = quantifier(reduire(px, bx))
            cv, moyen = construire_texture(art)

            soucis = verifier(cv)
            for s in soucis:
                print(f"  {nom} : {s}")
            soucis_total += len(soucis)

            cv.save(os.path.join(OUT_TEX, nom + ".png"))

            index = {c2: k for k, c2 in enumerate(palette)}
            dessin = "".join(ALPHABET[index[c2]] for ligne in art for c2 in ligne)

            # Deux couleurs representatives, pour l'interface et le mod : la
            # plus sombre et la plus claire du dessin.
            tri = sorted(palette, key=lambda c2: 0.2126 * c2[0] + 0.7152 * c2[1] + 0.0722 * c2[2])
            entrees.append({
                "style": nom,
                "name": "Cape " + LIBELLES[nom],
                "rarity": rarete_de(nom),
                "price": prix_de(nom),
                "colors": [hexa(tri[0]), hexa(tri[-1])],
                "average": hexa(moyen),
                "palette": [hexa(c2) for c2 in palette],
                "pixels": dessin,
            })

    corps = json.dumps(entrees, ensure_ascii=False, indent=1)
    with open(OUT_PACK, "w", encoding="utf-8") as f:
        f.write('"use strict";\n\n'
                "/* GENERE PAR tools/make-cape-pack.py — NE PAS EDITER A LA MAIN.\n"
                " *\n"
                " * Les pixels viennent de assets/cosmetics/sources/capes-illustrees.png.\n"
                " * Pour changer une cape, change la planche et relance le generateur.\n"
                " *\n"
                " * `pixels` : 160 caracteres, un par pixel du dos (10 x 16, de gauche a\n"
                " * droite puis de haut en bas), chacun indexant `palette`. Cette forme\n"
                " * permet a la boutique d'afficher le VRAI dessin plutot qu'une\n"
                " * silhouette generique, sans embarquer 84 images dans le catalogue.\n"
                " */\n\n"
                "const ALPHABET = " + json.dumps(ALPHABET) + ";\n\n"
                "const CAPES = " + corps + ";\n\n"
                "module.exports = { CAPES, ALPHABET };\n")

    par_rarete = collections.Counter(e["rarity"] for e in entrees)
    print(f"{len(entrees)} capes ecrites dans {OUT_TEX}")
    print("  " + ", ".join(f"{k} x{v}" for k, v in sorted(par_rarete.items())))
    print(f"  valeur totale : {sum(e['price'] for e in entrees)} EC")
    print(f"  catalogue : {OUT_PACK} ({os.path.getsize(OUT_PACK)} octets)")

    if soucis_total:
        print(f"{soucis_total} probleme(s)")
        return 1
    print("Patron verifie : toutes les regions sont completes.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
