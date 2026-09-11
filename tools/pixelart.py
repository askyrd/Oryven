#!/usr/bin/env python3
"""
Petit moteur d'image en pixels, sans dependance.

Partage par les generateurs de textures (capes, ailes). L'ecriture du PNG se
fait a la main avec zlib et struct, tous deux dans la bibliotheque standard :
Pillow n'est installe ni sur la CI ni sur bien des postes, et l'exiger rendait
la generation impossible a executer la ou on en a besoin.

Le format produit est volontairement le plus simple qui soit — RGBA 8 bits,
sans entrelacement, filtre None sur chaque ligne. Minecraft le lit sans
broncher, et un encodeur de trente lignes se relit entierement.
"""

import struct
import zlib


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
        """Degrade vertical opaque dans une region (x, y, largeur, hauteur)."""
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

    def save(self, path):
        with open(path, "wb") as f:
            f.write(self.png_bytes())


def polygon_points(points):
    """
    Points interieurs d'un polygone, par balayage de lignes.

    Renvoie un ensemble de (x, y). Le remplissage est laisse a l'appelant :
    une silhouette a souvent besoin d'un degrade ou d'un bord traite a part,
    et une fonction qui imposerait une couleur unique obligerait a repasser
    derriere elle.
    """
    if len(points) < 3:
        return set()

    ys = [p[1] for p in points]
    dedans = set()

    for y in range(int(min(ys)), int(max(ys)) + 1):
        croisements = []
        for i in range(len(points)):
            (x1, y1), (x2, y2) = points[i], points[(i + 1) % len(points)]
            if y1 == y2:
                continue
            # Bord demi-ouvert : un sommet n'est compte qu'une fois, sinon
            # les lignes passant par un sommet se remplissent a l'envers.
            if (y1 <= y < y2) or (y2 <= y < y1):
                t = (y - y1) / (y2 - y1)
                croisements.append(x1 + (x2 - x1) * t)

        croisements.sort()
        for i in range(0, len(croisements) - 1, 2):
            for x in range(int(round(croisements[i])), int(round(croisements[i + 1])) + 1):
                dedans.add((x, y))

    return dedans
