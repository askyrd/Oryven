#!/usr/bin/env python3
"""
Genere les textures d'ailes, une par style.

------------------------------------------------------------------------
Ce que le jeu en fait
------------------------------------------------------------------------

La texture est plaquee sur un seul quadrilatere dresse derriere le joueur.
Elle contient donc les DEUX ailes, l'une en miroir de l'autre : un quad et
une texture valent mieux que deux quads a tenir synchronises, et la symetrie
est exacte par construction.

Tout ce qui n'est pas l'aile reste transparent. C'est la transparence qui
donne la silhouette — sans elle, le joueur porterait un panneau rectangulaire.

------------------------------------------------------------------------
Trois archetypes, pour que les styles ne se ressemblent pas
------------------------------------------------------------------------

Decliner une seule forme en seize couleurs est le defaut que les capes
avaient avant leur reprise. Les ailes partent donc de trois silhouettes
nettement differentes, reparties selon le caractere du style :

    plumes     — l'aile d'oiseau, un eventail de remiges
    membrane   — l'aile de dragon ou de chauve-souris, tendue entre des
                 doigts, a bord festonne
    cristal    — l'aile d'insecte, deux panneaux allonges nervures

La couleur vient du catalogue, comme pour les capes : la boutique reste la
source de verite.
"""

import json
import math
import os
import subprocess
import sys

# Le module d'aide vit a cote de ce fichier.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from pixelart import (Canvas, hex_rgb, mix, darken, lighten,  # noqa: E402
                      polygon_points)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "cosmetics", "wings")

W, H = 64, 32
HALF = 32          # largeur d'une aile
SHOULDER_V = 15    # hauteur de l'attache, en pixels depuis le haut


def place(cv, side, u, v, rgb):
    """
    Pose un pixel en coordonnees d'aile.

    u part de l'attache (au centre de l'image) et grandit vers l'exterieur ;
    v descend depuis le haut. `side` vaut +1 pour l'aile droite, -1 pour la
    gauche, qui est le miroir exact.
    """
    if u < 0 or u >= HALF or v < 0 or v >= H:
        return
    x = HALF + u if side > 0 else HALF - 1 - u
    cv.put(x, v, rgb)


def feather(cv, side, u0, v0, angle_deg, length, a, b, width_start=3.0):
    """Une remige : trait effile, du plus epais a l'attache au plus fin au bout."""
    rad = math.radians(angle_deg)
    du, dv = math.cos(rad), math.sin(rad)

    for step in range(length):
        t = step / max(1, length - 1)
        u = u0 + du * step
        v = v0 + dv * step

        # Couleur : sombre a la racine, claire au bout.
        col = mix(darken(a, 0.75), lighten(b, 0.35), t)

        demi = max(0, int(round((width_start * (1 - t * 0.82)) / 2)))
        for k in range(-demi, demi + 1):
            # Epaisseur prise perpendiculairement au trait.
            place(cv, side, int(round(u - dv * k)), int(round(v + du * k)), col)


def _segment(cv, side, p1, p2, rgb):
    """Trait droit entre deux points, en coordonnees d'aile."""
    (u1, v1), (u2, v2) = p1, p2
    n = int(max(abs(u2 - u1), abs(v2 - v1))) or 1
    for k in range(n + 1):
        t = k / n
        place(cv, side, int(round(u1 + (u2 - u1) * t)),
              int(round(v1 + (v2 - v1) * t)), rgb)


# Silhouette d'une aile d'oiseau, en coordonnees d'aile (u vers l'exterieur,
# v vers le bas). Le bord d'attaque file de l'epaule vers la pointe en
# montant ; le bord de fuite redescend vers l'epaule.
WING_OUTLINE = [
    (1, 13), (7, 7), (15, 3), (23, 2), (29, 4),     # bord d'attaque
    (31, 8),                                          # pointe
    (27, 12), (21, 15), (15, 18), (9, 20), (4, 19),  # bord de fuite
    (1, 17),                                          # retour a l'epaule
]


def draw_feathered(cv, side, a, b):
    """
    Aile d'oiseau : une silhouette pleine, nervuree de remiges.

    Deux essais ont precede celui-ci. Un eventail de sept traits se lisait
    comme une etoile de mer ; le meme eventail densifie donnait une masse
    arrondie. Aucun des deux n'avait la forme d'une aile, parce qu'un
    eventail rayonne autour d'un point alors qu'une aile est une surface
    allongee : un bord d'attaque qui file vers la pointe, un bord de fuite
    qui revient. On dessine donc la silhouette, puis les remiges DANS cette
    silhouette.
    """
    dedans = polygon_points(WING_OUTLINE)

    # Remplissage : sombre a la racine, clair vers la pointe.
    for (u, v) in dedans:
        t = min(1.0, u / 30.0)
        place(cv, side, u, v, mix(darken(a, 0.8), lighten(b, 0.25), t))

    # Contour : le balayage laisse la derniere ligne de chaque bord ouverte.
    # Le tracer ferme la forme et lui donne une arete nette.
    bord = darken(a, 0.55)
    for i in range(len(WING_OUTLINE)):
        _segment(cv, side, WING_OUTLINE[i],
                 WING_OUTLINE[(i + 1) % len(WING_OUTLINE)], bord)

    # Remiges : depuis l'epaule vers chaque point du bord de fuite.
    shaft = darken(a, 0.65)
    for cible in [(29, 5), (27, 12), (21, 15), (15, 18), (9, 20)]:
        _segment(cv, side, (3, 15), cible, shaft)

    # Couverture a l'epaule, qui masque la convergence des remiges.
    cov = darken(a, 0.5)
    for v in range(13, 18):
        for u in range(0, 4):
            place(cv, side, u, v, cov)


def draw_membrane(cv, side, a, b):
    """Aile de dragon : une voile tendue entre des doigts, bord festonne."""
    # Doigts : trois nervures qui partent de l'epaule.
    doigts = [(-40, 29), (-8, 30), (22, 26)]
    bord = darken(a, 0.45)
    voile = mix(a, b, 0.35)

    # Remplissage : pour chaque colonne, la voile occupe l'espace entre le
    # doigt du haut et celui du bas, avec un feston entre les doigts.
    pts = []
    for angle, length in doigts:
        rad = math.radians(angle)
        pts.append((1 + math.cos(rad) * length, SHOULDER_V + math.sin(rad) * length))

    for i in range(len(pts) - 1):
        (u1, v1), (u2, v2) = pts[i], pts[i + 1]
        for t in [k / 40 for k in range(41)]:
            # Bord exterieur creuse vers l'interieur : c'est le feston.
            creux = math.sin(t * math.pi) * 4
            ue = u1 + (u2 - u1) * t
            ve = v1 + (v2 - v1) * t
            du, dv = ue - 1, ve - SHOULDER_V
            dist = math.hypot(du, dv) or 1
            ue -= du / dist * creux
            ve -= dv / dist * creux
            # Trait plein de l'epaule jusqu'au bord.
            n = int(dist)
            for s in range(n):
                p = s / max(1, n - 1)
                place(cv, side,
                      int(round(1 + (ue - 1) * p)),
                      int(round(SHOULDER_V + (ve - SHOULDER_V) * p)),
                      mix(darken(voile, 0.8), voile, p))
            place(cv, side, int(round(ue)), int(round(ve)), bord)

    # Nervures par-dessus la voile.
    for angle, length in doigts:
        feather(cv, side, 1, SHOULDER_V, angle, length, darken(a, 0.5), a, width_start=2.0)


def draw_crystal(cv, side, a, b):
    """Aile d'insecte : deux panneaux allonges, bord clair et nervures."""
    bord = lighten(b, 0.5)
    interieur = mix(a, b, 0.5)
    nervure = lighten(b, 0.2)

    # (angle du grand axe, longueur, demi-hauteur)
    panneaux = [(-26, 29, 5), (16, 23, 4)]

    for angle, length, epais in panneaux:
        rad = math.radians(angle)
        du, dv = math.cos(rad), math.sin(rad)
        for step in range(length):
            t = step / max(1, length - 1)
            # Panneau en amande : large au milieu, pointu aux deux bouts.
            demi = max(0, int(round(epais * math.sin(t * math.pi) ** 0.6)))
            u = 1 + du * step
            v = SHOULDER_V + dv * step
            for k in range(-demi, demi + 1):
                col = bord if abs(k) == demi else interieur
                place(cv, side, int(round(u - dv * k)), int(round(v + du * k)), col)
            # Nervure centrale.
            place(cv, side, int(round(u)), int(round(v)), nervure)


ARCHETYPES = {
    # Plumes : les styles clairs, naturels ou celestes.
    "emerald": "plumes", "forest": "plumes", "nature": "plumes",
    "sakura": "plumes", "lightning": "plumes", "rainbow": "plumes",
    "galaxy": "plumes", "fire": "plumes",
    # Membrane : les styles sombres, anciens ou inquietants.
    "dragon": "membrane", "shadow": "membrane", "mystic": "membrane",
    "ocean": "membrane",
    # Cristal : les styles mineraux ou technologiques.
    "crystal": "cristal", "ice": "cristal", "cyber": "cristal",
    "neon": "cristal",
}

DESSIN = {
    "plumes": draw_feathered,
    "membrane": draw_membrane,
    "cristal": draw_crystal,
}


def build_wings(style, colour_a, colour_b):
    cv = Canvas(W, H)
    a = hex_rgb(colour_a)
    b = hex_rgb(colour_b)
    dessine = DESSIN[ARCHETYPES.get(style, "plumes")]
    for side in (1, -1):
        dessine(cv, side, a, b)
    return cv


def verify(cv, style):
    """
    Controles de forme.

    Une aile vide ou debordante ne leve aucune erreur a la generation : elle
    donne en jeu un panneau vide ou un rectangle opaque. On mesure donc
    directement ce qui a ete peint.
    """
    problems = []

    opaques = [(x, y) for y in range(H) for x in range(W) if cv.get(x, y)[3] == 255]
    if len(opaques) < 250:
        problems.append(f"aile trop maigre : {len(opaques)} pixels peints")

    couverture = len(opaques) / (W * H)
    if couverture > 0.75:
        problems.append(f"la silhouette remplit presque tout le cadre : {couverture:.0%}")

    # La symetrie est la garantie que les deux ailes sont bien en miroir.
    for (x, y) in opaques:
        if cv.get(x, y) != cv.get(W - 1 - x, y):
            problems.append("les deux ailes ne sont pas en miroir")
            break

    # Le centre doit rester libre : c'est la ou passe le corps du joueur.
    centre = sum(1 for y in range(H) for x in range(30, 34)
                 if cv.get(x, y)[3] == 255)
    if centre > 60:
        problems.append(f"le corps du joueur serait recouvert : {centre} pixels au centre")

    return problems


def main():
    listing = subprocess.run(
        ["node", "-e",
         "const {buildCatalog}=require('./core/CosmeticCatalog');"
         "console.log(JSON.stringify(buildCatalog()"
         ".filter(i=>i.category==='wings')"
         ".map(i=>({id:i.id,style:i.style,name:i.name,colors:i.colors}))))"],
        cwd=ROOT, capture_output=True, text=True)

    if listing.returncode != 0:
        print("Catalogue illisible :", listing.stderr.strip())
        return 1

    wings = json.loads(listing.stdout)
    os.makedirs(OUT, exist_ok=True)

    total = 0
    index = []
    for w in wings:
        cv = build_wings(w["style"], w["colors"][0], w["colors"][1])

        problems = verify(cv, w["style"])
        if problems:
            total += len(problems)
            print(f"  {w['id']} :")
            for p in problems:
                print("    x " + p)

        name = w["style"] + ".png"
        cv.save(os.path.join(OUT, name))
        index.append({"id": w["id"], "style": w["style"],
                      "name": w["name"], "file": "wings/" + name,
                      "archetype": ARCHETYPES.get(w["style"], "plumes")})

    with open(os.path.join(OUT, "index.json"), "w", encoding="utf-8") as f:
        json.dump({"wings": index}, f, indent=2, ensure_ascii=False)

    par_type = {}
    for e in index:
        par_type[e["archetype"]] = par_type.get(e["archetype"], 0) + 1

    print(f"{len(wings)} textures d'ailes ecrites dans {OUT}")
    print("Archetypes : " + ", ".join(f"{k} x{v}" for k, v in sorted(par_type.items())))
    if total:
        print(f"{total} probleme(s) de forme")
        return 1
    print("Silhouettes verifiees : symetriques, non vides, corps degage.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
