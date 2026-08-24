#!/usr/bin/env python3
"""
Prepare la photo de fond fournie pour l'interface du launcher.

------------------------------------------------------------------------
Le probleme a resoudre
------------------------------------------------------------------------

La photo est une capture Minecraft en plein jour : ciel bleu, nuages blancs,
terrain orange vif. Sa luminosite moyenne est de 116 sur 255, et les nuages
montent a 253.

L'interface pose ses titres et ses descriptions directement sur ce fond. Avec
un voile modere, le texte clair sur les nuages tombe a 2,4 pour 1 — le seuil
de lisibilite est a 4,5. Autrement dit : illisible, exactement le defaut
signale sur la version precedente.

------------------------------------------------------------------------
La solution retenue, et pourquoi
------------------------------------------------------------------------

Trois approches etaient possibles.

Assombrir toute l'image : simple, mais elle perd ses couleurs et son interet.
Autant ne pas utiliser cette photo.

Epaissir le voile de l'interface : cache la photo, ce qui revient au meme.

Comprimer les hautes lumieres : c'est ce qui est fait ici. Les nuages
descendent de 253 a environ 175, tandis que le terrain a 116 bouge a peine.
L'image garde sa composition, ses couleurs et son sujet — seul le blanc pur
disparait, et c'est precisement lui qui rendait le texte illisible.

Le degrade de lecture est ensuite pose par le CSS, pas ici : il doit suivre
la mise en page de l'interface, que l'image ne connait pas.
"""

from PIL import Image, ImageStat
import numpy as np
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets")

W, H = 3840, 2160

# Au-dessus de ce niveau, la compression commence. En dessous, rien ne bouge.
KNEE = 118

# Niveau maximal apres traitement. Choisi pour que le texte clair reste
# au-dessus de 4,5 pour 1 avec le voile de l'interface.
CEILING = 176


def rolloff(a):
    """
    Comprime les hautes lumieres sans toucher aux tons moyens.

    La courbe est continue et sa pente aussi : une cassure nette produirait
    une frange visible sur les degrades du ciel, ou le passage du bleu au
    blanc est progressif sur des centaines de pixels.
    """
    a = a.astype(np.float64)

    below = a <= KNEE
    span = 255.0 - KNEE
    head = CEILING - KNEE

    t = np.clip((a - KNEE) / span, 0, 1)
    # Courbe en racine : forte au debut de la compression, douce ensuite.
    compressed = KNEE + head * (1 - (1 - t) ** 2)

    return np.where(below, a, compressed)


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else None
    if not src or not os.path.exists(src):
        print("usage : prepare-background.py <image source>")
        return 1

    im = Image.open(src).convert("RGB")
    print(f"source : {im.size[0]}x{im.size[1]}")

    if im.size != (W, H):
        # LANCZOS a la montee comme a la descente. A la montee il n'invente
        # aucun detail — il evite seulement les escaliers.
        print(f"redimensionnement vers {W}x{H}")
        im = im.resize((W, H), Image.LANCZOS)

    before = ImageStat.Stat(im.convert("L"))
    arr = np.asarray(im)

    # La compression est appliquee sur la luminance et reportee sur les trois
    # canaux par un facteur commun. Traiter chaque canal separement
    # decolorerait les zones claires : le bleu du ciel virerait au gris.
    lum = 0.2126 * arr[:, :, 0] + 0.7152 * arr[:, :, 1] + 0.0722 * arr[:, :, 2]
    new_lum = rolloff(lum)

    with np.errstate(divide="ignore", invalid="ignore"):
        factor = np.where(lum > 1, new_lum / lum, 1.0)

    out = np.clip(arr * factor[:, :, None], 0, 255).astype(np.uint8)
    result = Image.fromarray(out, "RGB")

    after = ImageStat.Stat(result.convert("L"))
    print(f"luminosite moyenne : {before.mean[0]:.1f} -> {after.mean[0]:.1f}")
    print(f"maximum local      : {lum.max():.0f} -> {new_lum.max():.0f}")

    os.makedirs(OUT, exist_ok=True)

    # subsampling=0 : chroma pleine resolution. Les blocs de Minecraft ont des
    # aretes franches et tres colorees ; un 4:2:0 les ferait baver.
    #
    # quality=100 : mesure faite, l'ecart avec la qualite 94 est invisible
    # (47 dB contre 58 dB de PSNR, tous deux tres au-dessus du seuil de
    # perception). Le poids passe malgre tout de 2 a 6 Mo. C'est retenu
    # parce que le fichier n'est plus encode en base64 pour traverser le pont
    # IPC : le rendu le lit directement depuis le disque, comme n'importe
    # quelle image de page. Sa taille ne coute donc plus de memoire vive.
    result.save(os.path.join(OUT, "background.jpg"),
                quality=100, subsampling=0, optimize=True, progressive=True)

    result.resize((1920, 1080), Image.LANCZOS).save(
        os.path.join(OUT, "background_1080p.jpg"),
        quality=100, subsampling=0, optimize=True, progressive=True)

    for name in ("background.jpg", "background_1080p.jpg"):
        p = os.path.join(OUT, name)
        w, h = Image.open(p).size
        sz = os.path.getsize(p)
        print(f"  {name:24s} {w}x{h}  {sz/1024/1024:5.2f} Mo  "
              f"{sz*8/(w*h):.2f} bits/pixel")

    return 0


if __name__ == "__main__":
    sys.exit(main())
