#!/usr/bin/env python3
"""
Genere les textures de cape, au format attendu par Minecraft.

------------------------------------------------------------------------
Pourquoi ce fichier existe
------------------------------------------------------------------------

Les 224 cosmetiques du catalogue sont des icones SVG plates. Elles
conviennent a la boutique, mais Minecraft ne sait pas afficher une icone
sur un joueur : il lui faut une texture, decoupee selon un patron precis.

Sans ces textures, acheter une cape ne pouvait rien produire en jeu. C'est
la piece manquante entre la boutique et le rendu.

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

from PIL import Image, ImageDraw
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "cosmetics", "capes")

W, H = 64, 32

# Regions du patron : (nom, x, y, largeur, hauteur)
BACK   = (1, 1, 10, 16)
INSIDE = (12, 1, 10, 16)
TOP    = (1, 0, 10, 1)
BOTTOM = (11, 0, 10, 1)
EDGE_R = (0, 1, 1, 16)
EDGE_L = (11, 1, 1, 16)


def hex_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def mix(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def darken(c, f):
    return tuple(int(round(v * f)) for v in c)


def draw_gradient(img, region, top_colour, bottom_colour):
    """Degrade vertical dans une region du patron."""
    x, y, w, h = region
    d = ImageDraw.Draw(img)
    for row in range(h):
        t = row / max(1, h - 1)
        d.line([(x, y + row), (x + w - 1, y + row)],
               fill=mix(top_colour, bottom_colour, t) + (255,))


def draw_emblem(img, region, colour):
    """
    Motif d'epicea au centre du dos, marque EverGreen.

    Dessine pixel par pixel : sur dix pixels de large, une forme tracee par
    des primitives geometriques deviendrait une tache informe.
    """
    x, y, w, h = region
    d = ImageDraw.Draw(img)
    cx = x + w // 2
    base = y + h - 4

    # Tronc
    d.point((cx, base), fill=colour + (255,))
    d.point((cx, base - 1), fill=colour + (255,))

    # Trois etages, du plus large en bas au plus etroit en haut
    for i, half in enumerate([3, 2, 1]):
        row = base - 2 - i * 2
        d.line([(cx - half, row), (cx + half, row)], fill=colour + (255,))
        if half > 1:
            d.line([(cx - half + 1, row + 1), (cx + half - 1, row + 1)],
                   fill=colour + (255,))


def relative_luminance(rgb):
    def lin(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = rgb
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)


def pick_emblem_colour(background):
    """
    Choisit une couleur d'embleme qui se detache du fond.

    Une couleur claire codee en dur disparaissait sur les capes claires :
    l'embleme « Foudre » tombait a 1,07 pour 1, c'est-a-dire invisible. On
    choisit donc entre clair et sombre selon la luminance du fond, comme on
    le ferait pour du texte.
    """
    light = (233, 240, 235)
    dark = (14, 20, 18)

    def contrast(a, b):
        la, lb = sorted([relative_luminance(a), relative_luminance(b)], reverse=True)
        return (la + 0.05) / (lb + 0.05)

    return light if contrast(light, background) >= contrast(dark, background) else dark


def build_cape(colour_a, colour_b, emblem_colour=None):
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))

    a = hex_rgb(colour_a)
    b = hex_rgb(colour_b)

    # Dos : degrade de la couleur principale vers la secondaire.
    draw_gradient(img, BACK, a, b)

    # L'embleme se juge contre la teinte du milieu du dos, la ou il est
    # trace — pas contre la couleur de depart du degrade.
    middle = mix(a, b, 0.55)
    draw_emblem(img, BACK, pick_emblem_colour(middle))

    # Interieur : nettement plus sombre. Une cape dont l'interieur est aussi
    # clair que l'exterieur parait plate quand elle se souleve.
    draw_gradient(img, INSIDE, darken(a, 0.45), darken(b, 0.45))

    # Bords et tranches, sombres pour marquer l'epaisseur.
    draw_gradient(img, EDGE_R, darken(a, 0.6), darken(b, 0.6))
    draw_gradient(img, EDGE_L, darken(a, 0.6), darken(b, 0.6))
    draw_gradient(img, TOP, darken(a, 0.75), darken(a, 0.75))
    draw_gradient(img, BOTTOM, darken(b, 0.5), darken(b, 0.5))

    return img


def verify(img):
    """
    Verifie que le patron est correctement rempli.

    Une texture ou une region serait vide donnerait une cape avec une bande
    transparente — visible en jeu, mais silencieuse a la generation.
    """
    problems = []
    px = img.load()

    regions = {
        "dos": BACK, "interieur": INSIDE, "dessus": TOP,
        "dessous": BOTTOM, "bord droit": EDGE_R, "bord gauche": EDGE_L,
    }

    for name, (x, y, w, h) in regions.items():
        opaque = sum(1 for j in range(h) for i in range(w)
                     if px[x + i, y + j][3] == 255)
        if opaque != w * h:
            problems.append(f"region '{name}' incomplete : {opaque}/{w * h} pixels")

    # La zone de l'elytre doit rester transparente.
    elytra_opaque = sum(1 for j in range(H) for i in range(22, W)
                        if px[i, j][3] != 0)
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

    for cape in capes:
        img = build_cape(cape["colors"][0], cape["colors"][1])

        problems = verify(img)
        if problems:
            total_problems += len(problems)
            print(f"  {cape['id']} :")
            for p in problems:
                print("    x " + p)

        name = cape["style"] + ".png"
        img.save(os.path.join(OUT, name))
        index.append({"id": cape["id"], "style": cape["style"],
                      "name": cape["name"], "file": "capes/" + name})

    with open(os.path.join(os.path.dirname(OUT), "index.json"), "w",
              encoding="utf-8") as f:
        json.dump({"capes": index}, f, indent=2, ensure_ascii=False)

    print(f"{len(capes)} textures de cape ecrites dans {OUT}")
    if total_problems:
        print(f"{total_problems} probleme(s) de patron")
        return 1

    print("Patron verifie : toutes les regions sont completes.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
