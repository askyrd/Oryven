package fr.evergreen.mods;

import net.minecraft.util.Identifier;

/**
 * Texture du chapeau EverGreen.
 *
 * L'image de 64 x 64 porte DEUX patrons de boite : la calotte a l'origine
 * (0, 0) et le bord a (0, 16). Voir tools/make-hat-textures.py, qui les
 * genere et verifie qu'aucun pixel n'y manque — un patron troue devient un
 * trou dans le chapeau, sans erreur nulle part.
 *
 * Le rendu est fait par HatRenderer, appele depuis
 * LivingEntityRendererWingsMixin.
 */
public final class HatTexture {

    private static final CosmeticTexture TEXTURE =
        new CosmeticTexture("hats", "textures/hat.png");

    private HatTexture() {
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
