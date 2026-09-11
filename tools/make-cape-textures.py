#!/usr/bin/env python3
"""
Genere les textures de cape, au format attendu par Minecraft — un motif
distinct par style.

------------------------------------------------------------------------
Pourquoi ce fichier existe
------------------------------------------------------------------------

Le catalogue croise 14 categories et 16 styles. Les icones de la boutique
sont des SVG plats : ils conviennent a une vignette, mais Minecraft ne sait
pas afficher une icone sur un joueur. Il lui faut une texture, decoupee
selon un patron precis. Sans ces textures, acheter une cape ne produit rien
en jeu : ce fichier est la piece manquante entre la boutique et le rendu.

------------------------------------------------------------------------
Un vrai style par cape
------------------------------------------------------------------------

Une premiere version peignait la meme chose sur les seize capes : un degrade
et un petit sapin. Deux couleurs pres, elles etaient identiques — payer
« Cape Dragon » ou « Cape Galaxie » donnait la meme etoffe. Ce fichier dessine
desormais un motif propre a chaque style : flammes qui montent pour Feu,
ecailles pour Dragon, champ d'etoiles pour Galaxie, houle pour Ocean, givre
pour Glace, petales pour Sakura, pistes de circuit pour Cyber, eclair pour
Foudre, bandes pour Arc-en-ciel, et ainsi de suite. La couleur vient toujours
du catalogue — la boutique reste la source de verite — mais la forme, elle,
distingue reellement une cape d'une autre.

------------------------------------------------------------------------
Aucune dependance
------------------------------------------------------------------------

L'ecriture du PNG se fait a la main (zlib + struct, tous deux dans la
bibliotheque standard). La version precedente exigeait Pillow, absent de la
CI comme de bien des postes : la generation ne pouvait alors tourner nulle
part sauf a l'installer. Un encodeur PNG tient en trente lignes pour une
image RGBA sans entrelacement ; le cout est modeste et la contrepartie est
que `python3 tools/make-cape-textures.py` fonctionne partout, sans rien
installer.

------------------------------------------------------------------------
Le patron d'une cape
------------------------------------------------------------------------

Une cape est un pave de 10 x 16 x 1 pixels, dont les six faces sont
decoupees dans une image de 64 x 32 :

    (1,1)  10x16   dos       — la face visible de l'exterieur
    (12,1) 10x16   interieur — visible quand la cape se souleve
    (1,0)  10x1    dessus
    (11,0) 10x1    dessous
    (0,1)  1x16    bord droit
    (11,1) 1x16    bord gauche

Le reste de l'image sert a l'elytre, qui reutilise la meme texture. On le
laisse transparent : une elytre equipee affichera son apparence par defaut
plutot qu'une zone noire.

Se tromper d'un pixel ici ne produit pas d'erreur : la cape s'affiche, avec
une bande decalee ou une couleur au mauvais endroit. C'est pour cela que la
verification est faite par programme et non a l'oeil.
"""

import json
import os
import struct
import subprocess
import sys
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "cosmetics", "capes")

W, H = 64, 32

# Regions du patron : (x, y, largeur, hauteur)
BACK   = (1, 1, 10, 16)
INSIDE = (12, 1, 10, 16)
TOP    = (1, 0, 10, 1)
BOTTOM = (11, 0, 10, 1)
EDGE_R = (0, 1, 1, 16)
EDGE_L = (11, 1, 1, 16)


# --------------------------------------------------------------------------
# Couleurs
# --------------------------------------------------------------------------

def hex_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def mix(a, b, t):
    t = 0.0 if t < 0 else 1.0 if t > 1 else t
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def darken(c, f):
    return tuple(max(0, min(255, int(round(v * f)))) for v in c)


def lighten(c, t):
    return mix(c, (255, 255, 255), t)


def relative_luminance(rgb):
    def lin(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = rgb
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)


def contrast(a, b):
    la, lb = sorted([relative_luminance(a), relative_luminance(b)], reverse=True)
    return (la + 0.05) / (lb + 0.05)


def readable(background):
    """Clair ou sombre, selon ce qui se detache le mieux du fond."""
    light = (240, 245, 242)
    dark = (14, 20, 18)
    return light if contrast(light, background) >= contrast(dark, background) else dark


# --------------------------------------------------------------------------
# Toile
# --------------------------------------------------------------------------

class Canvas:
    """Image RGBA en memoire, tout transparent au depart."""

    def __init__(self, w, h):
        self.w = w
        self.h = h
        self.px = [[(0, 0, 0, 0)] * w for _ in range(h)]

    def put(self, x, y, rgb, a=255):
        if 0 <= x < self.w and 0 <= y < self.h:
            self.px[y][x] = (rgb[0], rgb[1], rgb[2], a)

    def get(self, x, y):
        return self.px[y][x]

    def gradient(self, region, top, bottom):
        x, y, w, h = region
        for row in range(h):
            t = row / max(1, h - 1)
            c = mix(top, bottom, t)
            for col in range(w):
                self.put(x + col, y + row, c)

    def png_bytes(self):
        raw = bytearray()
        for row in self.px:
            raw.append(0)  # filtre None sur chaque ligne
            for (r, g, b, a) in row:
                raw += bytes((r, g, b, a))

        def chunk(tag, data):
            out = struct.pack(">I", len(data)) + tag + data
            crc = zlib.crc32(tag + data) & 0xFFFFFFFF
            return out + struct.pack(">I", crc)

        ihdr = struct.pack(">IIBBBBB", self.w, self.h, 8, 6, 0, 0, 0)
        return (b"\x89PNG\r\n\x1a\n"
                + chunk(b"IHDR", ihdr)
                + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
                + chunk(b"IEND", b""))


# --------------------------------------------------------------------------
# Motifs : un peintre par style
# --------------------------------------------------------------------------
#
# Chaque peintre recoit la toile, la region du dos (BACK) et les deux
# couleurs du style. Il travaille en coordonnees locales (0..9, 0..15) et ne
# peint QUE dans le dos, en pixels opaques : le fond y est deja plein, donc
# la region reste complete pour verify().

def _bg_middle(a, b):
    return mix(a, b, 0.55)


def paint_gem(cv, reg, a, b):
    """Emeraude / Cristal : facettes en losange."""
    x, y, w, h = reg
    edge = readable(_bg_middle(a, b))
    hi = lighten(a, 0.55)
    cx, cy = w // 2, h // 2
    for j in range(h):
        for i in range(w):
            d = abs(i - cx) + abs(j - cy)
            if d in (2, 5, 8):
                cv.put(x + i, y + j, edge)
            elif d in (1, 4):
                cv.put(x + i, y + j, hi)


def _conifer(cv, x, y, base_x, base_y, trunk, leaf, tiers):
    """Un sapin : tronc puis etages du plus large en bas au plus etroit."""
    cv.put(x + base_x, y + base_y, trunk)
    cv.put(x + base_x, y + base_y - 1, trunk)
    for k, half in enumerate(tiers):
        row = base_y - 2 - k * 2
        if row < 0:
            break
        for i in range(base_x - half, base_x + half + 1):
            cv.put(x + i, y + row, leaf)
        if half and row + 1 < base_y:
            for i in range(base_x - half + 1, base_x + half):
                cv.put(x + i, y + row + 1, leaf)


def paint_pine(cv, reg, a, b):
    """Foret : un grand sapin central, la marque EverGreen."""
    x, y, w, h = reg
    trunk = (96, 64, 40)
    leaf = darken(a, 0.6)
    hi = lighten(a, 0.35)
    cx = w // 2

    # Tronc, deux pixels de haut au pied.
    cv.put(x + cx, y + h - 1, trunk)
    cv.put(x + cx, y + h - 2, trunk)

    # Foliage : etages triangulaires du plus large en bas au sommet.
    tiers = [(h - 3, 4), (h - 5, 3), (h - 7, 3), (h - 9, 2), (h - 11, 1), (h - 12, 0)]
    for (row, half) in tiers:
        if row < 0:
            continue
        for i in range(cx - half, cx + half + 1):
            if 0 <= i < w:
                # Bord plus clair, coeur plus sombre : le sapin prend du relief.
                cv.put(x + i, y + row, hi if abs(i - cx) == half else leaf)


def paint_vine(cv, reg, a, b):
    """Nature : lianes ondulantes semees de feuilles."""
    import math
    x, y, w, h = reg
    stem = darken(a, 0.5)
    leaf = readable(_bg_middle(a, b))
    for j in range(h):
        i = 4 + int(round(math.sin(j * 0.7) * 3))
        if 0 <= i < w:
            cv.put(x + i, y + j, stem)
            if j % 3 == 0:
                side = 1 if (j // 3) % 2 == 0 else -1
                if 0 <= i + side < w:
                    cv.put(x + i + side, y + j, leaf)
                if 0 <= i + side * 2 < w:
                    cv.put(x + i + side * 2, y + j, leaf)


def paint_shards(cv, reg, a, b):
    """Cristal : prismes verticaux, aretes claires."""
    x, y, w, h = reg
    edge = lighten(b, 0.55)
    core = lighten(a, 0.2)
    for base_x in (1, 4, 7):
        top = 2 + (base_x % 3)
        for j in range(top, h):
            cv.put(x + base_x, y + j, edge)
            if base_x + 1 < w:
                cv.put(x + base_x + 1, y + j, core)
        # pointe du prisme
        cv.put(x + base_x, y + top - 1, (255, 255, 255))


def paint_flames(cv, reg, a, b):
    """Feu : langues de flamme qui montent du bas."""
    x, y, w, h = reg
    heights = [4, 7, 5, 9, 6, 10, 5, 8, 6, 4]
    for i in range(w):
        top = h - heights[i % len(heights)]
        for j in range(top, h):
            t = (j - top) / max(1, h - 1 - top)
            cv.put(x + i, y + j, mix(lighten(b, 0.3), a, 1 - t))


def paint_ice(cv, reg, a, b):
    """Glace : stalactites depuis le haut + eclat."""
    x, y, w, h = reg
    lengths = [3, 6, 2, 5, 3, 7, 2, 5, 3, 6]
    tip = lighten(b, 0.6)
    for i in range(w):
        for j in range(lengths[i % len(lengths)]):
            cv.put(x + i, y + j, mix(tip, a, j / max(1, h - 1)))
    for (sx, sy) in ((5, 9), (4, 10), (6, 10), (5, 11)):
        cv.put(x + sx, y + sy, (255, 255, 255))


def paint_scales(cv, reg, a, b):
    """Dragon : ecailles en quinconce."""
    x, y, w, h = reg
    edge = darken(a, 0.55)
    hi = lighten(b, 0.35)
    for j in range(h):
        off = 0 if (j // 2) % 2 == 0 else 2
        for i in range(w):
            if (i + off) % 4 == 0:
                cv.put(x + i, y + j, edge)
            elif (i + off) % 4 == 1 and j % 2 == 0:
                cv.put(x + i, y + j, hi)


def paint_stars(cv, reg, a, b):
    """Galaxie : champ d'etoiles et poussiere."""
    x, y, w, h = reg
    stars = [(1, 2), (4, 1), (7, 3), (2, 6), (8, 6), (5, 8),
             (3, 11), (9, 12), (6, 13), (1, 14), (7, 9)]
    for (sx, sy) in stars:
        cv.put(x + sx, y + sy, (255, 255, 255))
        for (dx, dy) in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            cv.put(x + sx + dx, y + sy + dy, lighten(b, 0.4))


def paint_smoke(cv, reg, a, b):
    """Ombre : volutes sombres qui montent."""
    x, y, w, h = reg
    wisp = lighten(a, 0.25)
    for j in range(h):
        off = int(round(1.5 * __import__("math").sin(j * 0.9)))
        for i in (2 + off, 6 - off):
            if 0 <= i < w:
                cv.put(x + i, y + j, wisp)


def paint_rainbow(cv, reg, a, b):
    """Arc-en-ciel : bandes horizontales, degrade complet."""
    x, y, w, h = reg
    bands = [(228, 73, 107), (243, 156, 74), (240, 214, 74),
             (79, 195, 122), (79, 168, 216), (120, 110, 220), (170, 100, 210)]
    for j in range(h):
        c = bands[int(j / h * len(bands)) % len(bands)]
        for i in range(w):
            cv.put(x + i, y + j, c)


def paint_bolt(cv, reg, a, b):
    """Foudre : eclair en zigzag."""
    x, y, w, h = reg
    path = [4, 5, 4, 3, 4, 5, 6, 5, 4, 5, 6, 5, 4, 3, 4, 5]
    core = lighten(b, 0.5)
    for j in range(h):
        i = path[j % len(path)]
        cv.put(x + i, y + j, core)
        cv.put(x + i - 1, y + j, a)


def paint_neon(cv, reg, a, b):
    """Neon : grille lumineuse."""
    x, y, w, h = reg
    glow = lighten(b, 0.35)
    for j in range(h):
        if j % 4 == 0:
            for i in range(w):
                cv.put(x + i, y + j, glow)
    for i in range(w):
        if i % 3 == 1:
            for j in range(h):
                cv.put(x + i, y + j, mix(a, glow, 0.5))


def paint_petals(cv, reg, a, b):
    """Sakura : petales qui tombent."""
    x, y, w, h = reg
    petals = [(2, 1), (6, 2), (8, 4), (3, 5), (5, 7), (1, 8),
              (7, 9), (4, 11), (8, 12), (2, 13), (6, 14)]
    petal = lighten(b, 0.35)
    for (px, py) in petals:
        cv.put(x + px, y + py, petal)
        cv.put(x + px + 1, y + py, petal)
        cv.put(x + px, y + py + 1, lighten(petal, 0.3))


def paint_runes(cv, reg, a, b):
    """Mystique : cercle arcane et signes."""
    import math
    x, y, w, h = reg
    ring = readable(_bg_middle(a, b))
    cx, cy, r = 4.5, 7.5, 4
    for deg in range(0, 360, 20):
        i = int(round(cx + math.cos(math.radians(deg)) * r))
        j = int(round(cy + math.sin(math.radians(deg)) * r))
        cv.put(x + i, y + j, ring)
    for (rx, ry) in ((4, 5), (5, 7), (4, 9), (3, 7)):
        cv.put(x + rx, y + ry, lighten(b, 0.4))


def paint_circuit(cv, reg, a, b):
    """Cyber : pistes de circuit a angle droit et noeuds."""
    x, y, w, h = reg
    trace = lighten(b, 0.3)
    node = (255, 255, 255)
    lines = [(0, 3, 6, 3), (6, 3, 6, 8), (6, 8, 2, 8),
             (2, 8, 2, 13), (3, 0, 3, 5), (7, 10, 9, 10), (9, 5, 9, 12)]
    for (x1, y1, x2, y2) in lines:
        if x1 == x2:
            for j in range(min(y1, y2), max(y1, y2) + 1):
                cv.put(x + x1, y + j, trace)
        else:
            for i in range(min(x1, x2), max(x1, x2) + 1):
                cv.put(x + i, y + y1, trace)
    for (nx, ny) in ((6, 3), (6, 8), (2, 8), (2, 13), (9, 10)):
        cv.put(x + nx, y + ny, node)


def paint_waves(cv, reg, a, b):
    """Ocean : houle en lignes ondulees."""
    import math
    x, y, w, h = reg
    crest = lighten(b, 0.4)
    for base in range(1, h, 3):
        for i in range(w):
            j = base + int(round(math.sin(i * 0.9) * 1.2))
            if 0 <= j < h:
                cv.put(x + i, y + j, crest)


PAINTERS = {
    "emerald":  paint_gem,
    "forest":   paint_pine,
    "fire":     paint_flames,
    "ice":      paint_ice,
    "dragon":   paint_scales,
    "galaxy":   paint_stars,
    "crystal":  paint_shards,
    "shadow":   paint_smoke,
    "rainbow":  paint_rainbow,
    "lightning":paint_bolt,
    "neon":     paint_neon,
    "nature":   paint_vine,
    "sakura":   paint_petals,
    "mystic":   paint_runes,
    "cyber":    paint_circuit,
    "ocean":    paint_waves,
}


# --------------------------------------------------------------------------
# Assemblage d'une cape
# --------------------------------------------------------------------------

def build_cape(style, colour_a, colour_b):
    cv = Canvas(W, H)
    a = hex_rgb(colour_a)
    b = hex_rgb(colour_b)

    # Dos : degrade de fond, puis motif propre au style par-dessus.
    cv.gradient(BACK, a, b)
    painter = PAINTERS.get(style, paint_pine)
    painter(cv, BACK, a, b)

    # Interieur : nettement plus sombre. Une cape dont l'interieur est aussi
    # clair que l'exterieur parait plate quand elle se souleve.
    cv.gradient(INSIDE, darken(a, 0.45), darken(b, 0.45))

    # Bords et tranches, sombres pour marquer l'epaisseur.
    cv.gradient(EDGE_R, darken(a, 0.6), darken(b, 0.6))
    cv.gradient(EDGE_L, darken(a, 0.6), darken(b, 0.6))
    cv.gradient(TOP, darken(a, 0.75), darken(a, 0.75))
    cv.gradient(BOTTOM, darken(b, 0.5), darken(b, 0.5))

    return cv


# --------------------------------------------------------------------------
# Verification du patron
# --------------------------------------------------------------------------

def verify(cv):
    problems = []
    regions = {
        "dos": BACK, "interieur": INSIDE, "dessus": TOP,
        "dessous": BOTTOM, "bord droit": EDGE_R, "bord gauche": EDGE_L,
    }
    for name, (x, y, w, h) in regions.items():
        opaque = sum(1 for j in range(h) for i in range(w)
                     if cv.get(x + i, y + j)[3] == 255)
        if opaque != w * h:
            problems.append(f"region '{name}' incomplete : {opaque}/{w * h} pixels")

    elytra_opaque = sum(1 for j in range(H) for i in range(22, W)
                        if cv.get(i, j)[3] != 0)
    if elytra_opaque:
        problems.append(f"zone elytre non transparente : {elytra_opaque} pixels")
    return problems


def main():
    # Le catalogue est la source de verite des couleurs : les redefinir ici
    # les ferait diverger de la boutique a la premiere retouche.
    listing = subprocess.run(
        ["node", "-e",
         "const {buildCatalog}=require('./core/CosmeticCatalog');"
         "console.log(JSON.stringify(buildCatalog()"
         ".filter(i=>i.category==='capes')"
         ".map(i=>({id:i.id,style:i.style,name:i.name,colors:i.colors}))))"],
        cwd=ROOT, capture_output=True, text=True)

    if listing.returncode != 0:
        print("Catalogue illisible :", listing.stderr.strip())
        return 1

    capes = json.loads(listing.stdout)
    os.makedirs(OUT, exist_ok=True)

    total_problems = 0
    index = []
    styles_connus = 0

    for cape in capes:
        cv = build_cape(cape["style"], cape["colors"][0], cape["colors"][1])

        if cape["style"] in PAINTERS:
            styles_connus += 1
        else:
            print(f"  {cape['id']} : style sans motif dedie — degrade seul.")

        problems = verify(cv)
        if problems:
            total_problems += len(problems)
            print(f"  {cape['id']} :")
            for p in problems:
                print("    x " + p)

        name = cape["style"] + ".png"
        with open(os.path.join(OUT, name), "wb") as f:
            f.write(cv.png_bytes())
        index.append({"id": cape["id"], "style": cape["style"],
                      "name": cape["name"], "file": "capes/" + name})

    with open(os.path.join(os.path.dirname(OUT), "index.json"), "w",
              encoding="utf-8") as f:
        json.dump({"capes": index}, f, indent=2, ensure_ascii=False)

    print(f"{len(capes)} textures de cape ecrites dans {OUT}")
    print(f"{styles_connus}/{len(capes)} styles ont un motif dedie.")
    if total_problems:
        print(f"{total_problems} probleme(s) de patron")
        return 1

    print("Patron verifie : toutes les regions sont completes.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
