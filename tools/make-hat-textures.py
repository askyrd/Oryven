#!/usr/bin/env python3
"""
Genere les textures de chapeaux, une par style.

------------------------------------------------------------------------
Ce que le jeu en fait
------------------------------------------------------------------------

Le chapeau est fait de DEUX boites, dessinees au-dessus de la tete par
HatRenderer :

    la calotte   9 x 6 x 9,  patron a l'origine (0, 0)
    le bord     13 x 1 x 13, patron a l'origine (0, 16)

Un patron de boite Minecraft se lit ainsi, pour une boite l x h x p :

        (p, 0)          dessus, l x p
        (p + l, 0)      dessous, l x p
        (0, p)          cote droit, p x h
        (p, p)          face avant, l x h
        (p + l, p)      cote gauche, p x h
        (p + l + p, p)  face arriere, l x h

Ce n'est pas une convention qu'on choisit : c'est celle que `ModelPart`
applique, et s'en ecarter d'un pixel fait apparaitre la texture d'une face
sur une autre — sans erreur, sans avertissement.

------------------------------------------------------------------------
Trois archetypes, pour que les styles ne se ressemblent pas
------------------------------------------------------------------------

Decliner une seule forme en seize couleurs est le defaut que les capes
avaient avant leur reprise. Les chapeaux partent donc de trois traitements :

    haut-de-forme  calotte haute, bord large, ruban contraste
    melon          calotte basse et bombee, bord etroit
    cone           calotte en pointe suggeree par un degrade, bord moyen

La forme reelle des boites ne change pas — c'est la 1.8.9, on ne construit
pas un modele par style — mais l'ombrage, le ruban et la largeur apparente
du bord, eux, changent. C'est ce qui se voit a distance de jeu.
"""

import json
import os
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from pixelart import Canvas, hex_rgb, mix, darken, lighten  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "cosmetics", "hats")

W, H = 64, 64

# Calotte et bord : dimensions en pixels de modele, et origine du patron.
CALOTTE = {"l": 9, "h": 6, "p": 9, "ox": 0, "oy": 0}
BORD = {"l": 13, "h": 1, "p": 13, "ox": 0, "oy": 16}

ARCHETYPES = {
    "shadow": "haut-de-forme", "mystic": "haut-de-forme",
    "dragon": "haut-de-forme", "galaxy": "haut-de-forme",
    "emerald": "melon", "forest": "melon", "nature": "melon",
    "ocean": "melon", "ice": "melon",
    "fire": "cone", "crystal": "cone", "rainbow": "cone",
    "lightning": "cone", "neon": "cone", "sakura": "cone", "cyber": "cone",
}


def zone(cv, x, y, w, h, haut, bas):
    """Degrade vertical opaque, borne a l'image."""
    for row in range(h):
        t = row / max(1, h - 1)
        c = mix(haut, bas, t)
        for col in range(w):
            cv.put(x + col, y + row, c)


def patron(cv, box, faces):
    """
    Peint les six faces d'une boite a leur place dans le patron.

    `faces` donne, par face, le couple (couleur du haut, couleur du bas) du
    degrade. Les noms suivent l'ordre que ModelPart attend.
    """
    l, h, p = box["l"], box["h"], box["p"]
    ox, oy = box["ox"], box["oy"]

    zone(cv, ox + p,         oy,     l, p, *faces["dessus"])
    zone(cv, ox + p + l,     oy,     l, p, *faces["dessous"])
    zone(cv, ox,             oy + p, p, h, *faces["droite"])
    zone(cv, ox + p,         oy + p, l, h, *faces["avant"])
    zone(cv, ox + p + l,     oy + p, p, h, *faces["gauche"])
    zone(cv, ox + p + l + p, oy + p, l, h, *faces["arriere"])


def ruban(cv, box, couleur, epaisseur, depuis_le_bas=1):
    """
    Trace un ruban horizontal sur les quatre faces LATERALES de la calotte.

    Le dessus et le dessous sont volontairement epargnes : un ruban qui fait
    le tour du chapeau ne passe pas sur sa calotte.
    """
    l, h, p = box["l"], box["h"], box["p"]
    ox, oy = box["ox"], box["oy"]
    bandes = [(ox, p), (ox + p, l), (ox + p + l, p), (ox + p + l + p, l)]

    for row in range(epaisseur):
        y = oy + p + h - depuis_le_bas - row
        if y < oy + p:
            continue
        for (x0, larg) in bandes:
            for col in range(larg):
                cv.put(x0 + col, y, couleur)


def build_hat(style, hex_a, hex_b):
    cv = Canvas(W, H)
    a, b = hex_rgb(hex_a), hex_rgb(hex_b)
    archetype = ARCHETYPES.get(style, "melon")

    """
    L'ombrage par face, et pourquoi il n'est pas decoratif.

    Minecraft 1.8.9 n'eclaire pas les faces d'un ModelPart differemment
    selon leur orientation — le modele recoit une seule luminosite. Sans
    ombrage PEINT, un chapeau apparait comme une masse plate dont on ne
    distingue ni le volume ni le sens. On peint donc le dessus plus clair et
    les cotes plus sombres, comme le fait le jeu lui-meme sur ses blocs.
    """
    dessus = (lighten(a, 0.22), lighten(a, 0.10))
    cote = (a, darken(a, 0.22))
    dessous = (darken(a, 0.45), darken(a, 0.45))

    if archetype == "cone":
        # Le degrade vertical prononce suggere une pointe : la calotte
        # s'eclaircit vers le haut bien plus que sur les autres formes.
        cote = (lighten(a, 0.30), darken(a, 0.30))

    patron(cv, CALOTTE, {
        "dessus": dessus, "dessous": dessous,
        "droite": cote, "avant": cote, "gauche": cote, "arriere": cote,
    })

    if archetype == "haut-de-forme":
        ruban(cv, CALOTTE, b, 2)
    elif archetype == "melon":
        ruban(cv, CALOTTE, mix(a, b, 0.5), 1)
    else:
        ruban(cv, CALOTTE, lighten(b, 0.15), 1, depuis_le_bas=2)

    # Le bord : plus sombre que la calotte, pour se detacher d'elle.
    bord_a = darken(a, 0.30)
    bord_dessus = (lighten(bord_a, 0.12), bord_a)
    patron(cv, BORD, {
        "dessus": bord_dessus, "dessous": (darken(bord_a, 0.35),) * 2,
        "droite": (bord_a,) * 2, "avant": (bord_a,) * 2,
        "gauche": (bord_a,) * 2, "arriere": (bord_a,) * 2,
    })

    return cv


def verify(cv, style):
    """Ce qu'une texture de chapeau ne doit jamais etre."""
    problemes = []

    def opaque(x, y, w, h):
        return sum(1 for j in range(h) for i in range(w)
                   if cv.get(x + i, y + j)[3] == 255)

    # Les deux patrons doivent etre entierement peints : un pixel transparent
    # dans un patron de boite devient un trou dans le chapeau.
    for nom, box in (("calotte", CALOTTE), ("bord", BORD)):
        l, h, p = box["l"], box["h"], box["p"]
        ox, oy = box["ox"], box["oy"]
        attendu = 2 * (l * p) + 2 * (p * h) + 2 * (l * h)
        vu = (opaque(ox + p, oy, l, p) + opaque(ox + p + l, oy, l, p)
              + opaque(ox, oy + p, p, h) + opaque(ox + p, oy + p, l, h)
              + opaque(ox + p + l, oy + p, p, h)
              + opaque(ox + p + l + p, oy + p, l, h))
        if vu != attendu:
            problemes.append(nom + " : " + str(attendu - vu) + " pixel(s) non peint(s)")

    # Les deux patrons ne doivent pas se chevaucher : le bord commence a
    # y = 16, la calotte finit a y = p + h = 15.
    if CALOTTE["oy"] + CALOTTE["p"] + CALOTTE["h"] > BORD["oy"]:
        problemes.append("les patrons se chevauchent")

    # Et tenir dans l'image.
    for nom, box in (("calotte", CALOTTE), ("bord", BORD)):
        if box["ox"] + 2 * (box["l"] + box["p"]) > W or box["oy"] + box["p"] + box["h"] > H:
            problemes.append(nom + " : patron hors de l'image")

    return problemes


def main():
    listing = subprocess.run(
        ["node", "-e",
         "const {buildCatalog}=require('./core/CosmeticCatalog');"
         "console.log(JSON.stringify(buildCatalog()"
         ".filter(i=>i.category==='hats')"
         ".map(i=>({id:i.id,style:i.style,name:i.name,colors:i.colors}))))"],
        cwd=ROOT, capture_output=True, text=True)

    if listing.returncode != 0:
        print("Catalogue illisible :", listing.stderr.strip())
        return 1

    hats = json.loads(listing.stdout)
    if not hats:
        print("Aucun chapeau au catalogue.")
        return 1

    os.makedirs(OUT, exist_ok=True)

    total = 0
    index = []
    for h in hats:
        cv = build_hat(h["style"], h["colors"][0], h["colors"][1])

        problemes = verify(cv, h["style"])
        if problemes:
            total += len(problemes)
            print(f"  {h['id']} :")
            for p in problemes:
                print("    x " + p)

        name = h["style"] + ".png"
        cv.save(os.path.join(OUT, name))
        index.append({"id": h["id"], "style": h["style"], "name": h["name"],
                      "file": "hats/" + name,
                      "archetype": ARCHETYPES.get(h["style"], "melon")})

    with open(os.path.join(OUT, "index.json"), "w", encoding="utf-8") as f:
        json.dump({"hats": index}, f, indent=2, ensure_ascii=False)

    par_type = {}
    for e in index:
        par_type[e["archetype"]] = par_type.get(e["archetype"], 0) + 1

    print(f"{len(hats)} textures de chapeaux ecrites dans {OUT}")
    print("Archetypes : " + ", ".join(f"{k} x{v}" for k, v in sorted(par_type.items())))
    if total:
        print(f"{total} probleme(s) de patron")
        return 1
    print("Patrons verifies : entierement peints, sans chevauchement, dans l'image.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
