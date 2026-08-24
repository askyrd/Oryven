#!/usr/bin/env python3
"""
Verifie la feuille de sprites d'un skin Minecraft 64x64.

Ne verifie pas l'esthetique — seulement que chaque region du format est soit
entierement opaque, soit entierement transparente. Une region a moitie
remplie signale presque toujours une erreur de coordonnees dans le
generateur : un rectangle qui deborde sur son voisin, ou une region oubliee.
C'est le genre d'erreur qu'une inspection visuelle a l'echelle 1:1 (64
pixels) ne montre pas de maniere fiable.
"""

import sys
from PIL import Image

# (nom, x, y, largeur, hauteur, la region doit-elle etre remplie sur un skin minimal)
REGIONS_REQUISES = [
    ("tete avant",    8, 8, 8, 8, True),
    ("tete arriere", 24, 8, 8, 8, True),
    ("tete gauche",   0, 8, 8, 8, True),
    ("tete droite",  16, 8, 8, 8, True),
    ("tete dessus",   8, 0, 8, 8, True),
    ("tete dessous", 16, 0, 8, 8, True),
    ("torse avant",  20,20, 8,12, True),
    ("torse arriere",32,20, 8,12, True),
    ("bras droit avant", 44,20,4,12, True),
    ("bras gauche avant",36,52,4,12, True),
    ("jambe droite avant", 4,20,4,12, True),
    ("jambe gauche avant",20,52,4,12, True),
]


def check(path):
    im = Image.open(path).convert("RGBA")
    w, h = im.size
    problems = []

    if (w, h) != (64, 64):
        problems.append(f"dimensions {w}x{h}, attendu 64x64")
        return problems

    px = im.load()

    for name, x, y, rw, rh, must_fill in REGIONS_REQUISES:
        opaque = 0
        total = rw * rh
        for j in range(rh):
            for i in range(rw):
                if px[x + i, y + j][3] > 0:
                    opaque += 1

        if must_fill and opaque == 0:
            problems.append(f"region '{name}' entierement vide ({x},{y} {rw}x{rh})")
        elif must_fill and opaque < total:
            problems.append(
                f"region '{name}' partiellement vide : {opaque}/{total} pixels "
                f"opaques ({x},{y} {rw}x{rh}) — signale un rectangle mal cale")

    return problems


if __name__ == "__main__":
    path = sys.argv[1] if len(sys.argv) > 1 else \
        "/home/claude/eg/assets/skins/default-classic.png"

    problems = check(path)
    if problems:
        print(f"{len(problems)} probleme(s) dans {path} :")
        for p in problems:
            print("  x " + p)
        sys.exit(1)

    print(f"{path} : toutes les regions requises sont pleinement remplies.")
    sys.exit(0)
