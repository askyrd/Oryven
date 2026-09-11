package fr.evergreen.mods;

import net.minecraft.util.Identifier;

/**
 * Texture des ailes EverGreen.
 *
 * L'image contient les DEUX ailes, l'une en miroir de l'autre, sur 64 x 32 :
 * l'aile gauche occupe la moitie gauche, la droite la moitie droite. Un seul
 * fichier et deux quadrilateres valent mieux que deux fichiers a tenir
 * synchronises (voir tools/make-wing-textures.py).
 *
 * Le rendu est fait par WingsRenderer, appele depuis
 * LivingEntityRendererWingsMixin.
 */
public final class WingTexture {

    private static final CosmeticTexture TEXTURE =
        new CosmeticTexture("wings", "textures/wings.png");

    private WingTexture() {
    }

    public static Identifier get() {
        return TEXTURE.get();
    }

    public static void invalidate() {
        TEXTURE.invalidate();
    }

    public static boolean isActive() {
        return TEXTURE.isActive();
    }
}
