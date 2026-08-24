#!/usr/bin/env python3
"""
Genere un skin Minecraft par defaut, au format 64x64 standard (post-1.8,
avec la double couche bras/jambes de la variante "slim" en reserve).

------------------------------------------------------------------------
Pourquoi un skin genere plutot que le skin Steve officiel
------------------------------------------------------------------------

Le skin Steve appartient a Mojang. Le reproduire pixel pour pixel poserait
la meme question de propriete intellectuelle qu'utiliser une texture de jeu
sous licence — la encoche autour est nette : Mojang publie ses regles
d'usage de marque, et une redistribution embarquee dans un launcher tiers
ne les respecte pas forcement.

Un skin original, dans la charte visuelle EverGreen (bark/lichen/frost),
sert le meme role technique — une figure a afficher dans le Locker quand
aucun skin de compte n'est disponible — sans cette question.

------------------------------------------------------------------------
Le format, pour que le mapping UV soit correct
------------------------------------------------------------------------

Une skin 64x64 est une feuille de sprites : chaque partie du corps a deux
regions, une couche de base et une "overlay" (le chapeau par-dessus la
tete, la veste par-dessus le torse, etc). Le rendu 3D construit un cube
texture pour chaque partie en decoupant cette feuille aux coordonnees
exactes du format ; se tromper de pixel decale une texture sur la mauvaise
face du cube, ce qui est le bug le plus commun et le plus difficile a
reperer sur ce genre de rendu.

Les regions ci-dessous suivent le format documente par le wiki Minecraft
pour les skins 64x64 (format utilise depuis 1.8).
"""

from PIL import Image, ImageDraw
import os

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                   "assets", "skins")

W, H = 64, 64

# Palette EverGreen
BARK    = (16, 22, 20)
NEEDLE  = (24, 33, 30)
LICHEN  = (180, 212, 168)
LICHEN_D= (120, 148, 110)
FROST   = (233, 240, 235)
EMBER   = (232, 154, 94)
SKIN_TONE = (208, 172, 138)


def region(x, y, w, h, colour, im):
    d = ImageDraw.Draw(im)
    d.rectangle([x, y, x + w - 1, y + h - 1], fill=colour)


def shade(im, x, y, w, h, colour, darker, side="right"):
    """Assombrit un cote d'une region pour suggerer un volume simple."""
    region(x, y, w, h, colour, im)
    d = ImageDraw.Draw(im)
    if side == "right":
        d.rectangle([x + w - max(1, w // 4), y, x + w - 1, y + h - 1], fill=darker)
    elif side == "bottom":
        d.rectangle([x, y + h - max(1, h // 4), x + w - 1, y + h - 1], fill=darker)


def build_classic():
    """Skin au format bras larges (4px), le plus repandu."""
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))

    # --- Tete (8x8x8), couche de base ---
    # Layout : [gauche][avant][droite][arriere] sur la bande du haut,
    # [haut][bas] sur la bande du dessous.
    region(0, 8, 8, 8, SKIN_TONE, im)          # face gauche
    region(8, 8, 8, 8, SKIN_TONE, im)          # face avant
    region(16, 8, 8, 8, SKIN_TONE, im)         # face droite
    region(24, 8, 8, 8, SKIN_TONE, im)         # face arriere
    region(8, 0, 8, 8, SKIN_TONE, im)          # dessus
    region(16, 0, 8, 8, SKIN_TONE, im)         # dessous

    # Visage simplifie sur la face avant (8,8)
    d = ImageDraw.Draw(im)
    d.rectangle([10, 11, 11, 12], fill=BARK)    # oeil gauche
    d.rectangle([13, 11, 14, 12], fill=BARK)    # oeil droit
    d.rectangle([11, 14, 13, 14], fill=(150, 110, 90))  # bouche

    # --- Chapeau (overlay tete), motif lichen discret sur le dessus ---
    region(32, 8, 8, 8, BARK, im)
    region(40, 8, 8, 8, BARK, im)
    region(48, 8, 8, 8, BARK, im)
    region(56, 8, 8, 8, BARK, im)
    region(40, 0, 8, 8, BARK, im)
    region(48, 0, 8, 8, BARK, im)
    for (px, py) in [(42, 2), (45, 4), (43, 6)]:
        d.point((px, py), fill=LICHEN)

    # --- Torse (8x12x4), couche de base ---
    # Format 64x64 : avant en (20,20), arriere en (32,20), dessus en (20,16),
    # dessous en (28,16), flancs en (16,20) et (28,20).
    region(20, 20, 8, 12, NEEDLE, im)           # avant
    region(32, 20, 8, 12, NEEDLE, im)           # arriere
    region(20, 16, 8, 4, NEEDLE, im)            # dessus
    region(28, 16, 8, 4, BARK, im)               # dessous
    region(16, 20, 4, 12, NEEDLE, im)            # flanc gauche
    region(28, 20, 4, 12, NEEDLE, im)            # flanc droit
    shade(im, 16, 20, 4, 12, NEEDLE, BARK, "right")

    # Liseré lichen sur le torse avant, identite EverGreen
    d.rectangle([20, 20, 27, 20], fill=LICHEN)
    d.rectangle([20, 20, 20, 31], fill=LICHEN_D)

    # --- Bras droit (4x12x4), plage 40-56 / y 16-32 ---
    region(44, 20, 4, 12, SKIN_TONE, im)         # avant
    region(52, 20, 4, 12, SKIN_TONE, im)         # arriere
    region(40, 20, 4, 12, SKIN_TONE, im)         # flanc exterieur
    region(48, 20, 4, 12, SKIN_TONE, im)         # flanc interieur
    region(44, 16, 4, 4, SKIN_TONE, im)          # dessus
    region(48, 16, 4, 4, SKIN_TONE, im)          # dessous
    region(44, 20, 4, 3, EMBER, im)              # manche, overlay avant

    # --- Bras gauche (4x12x4), plage 32-48 / y 48-64 ---
    region(36, 52, 4, 12, SKIN_TONE, im)         # avant
    region(44, 52, 4, 12, SKIN_TONE, im)         # arriere
    region(32, 52, 4, 12, SKIN_TONE, im)         # flanc exterieur
    region(40, 52, 4, 12, SKIN_TONE, im)         # flanc interieur
    region(36, 48, 4, 4, SKIN_TONE, im)          # dessus
    region(40, 48, 4, 4, SKIN_TONE, im)          # dessous
    region(36, 52, 4, 3, EMBER, im)              # manche, overlay avant

    # --- Jambe droite (4x12x4), plage 0-16 / y 16-32 ---
    region(4, 20, 4, 12, BARK, im)                # avant
    region(12, 20, 4, 12, BARK, im)               # arriere
    region(0, 20, 4, 12, BARK, im)                # flanc exterieur
    region(8, 20, 4, 12, BARK, im)                # flanc interieur
    region(4, 16, 4, 4, BARK, im)                 # dessus
    region(8, 16, 4, 4, BARK, im)                 # dessous

    # --- Jambe gauche (4x12x4), plage 16-32 / y 48-64 ---
    region(20, 52, 4, 12, BARK, im)                # avant
    region(28, 52, 4, 12, BARK, im)                # arriere
    region(16, 52, 4, 12, BARK, im)                # flanc exterieur
    region(24, 52, 4, 12, BARK, im)                # flanc interieur
    region(20, 48, 4, 4, BARK, im)                 # dessus
    region(24, 48, 4, 4, BARK, im)                 # dessous

    return im


def main():
    os.makedirs(OUT, exist_ok=True)
    skin = build_classic()
    path = os.path.join(OUT, "default-classic.png")
    skin.save(path)
    print(f"skin par defaut ecrit : {path} ({skin.size[0]}x{skin.size[1]})")


if __name__ == "__main__":
    main()
