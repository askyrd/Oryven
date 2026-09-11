package fr.evergreen.mods;

import net.minecraft.util.Identifier;

/**
 * Texture de cape EverGreen.
 *
 * Le chargement lui-meme vit dans CosmeticTexture : la cape et les ailes le
 * font a l'identique, et l'ecrire deux fois garantissait qu'une correction
 * n'en atteigne qu'une.
 *
 * Cette classe ne fait pas non plus le rendu. Appliquer la texture au joueur
 * demande d'intervenir dans le rendu de l'entite, ce que fait
 * `PlayerCapeMixin`. La separation compte : ici tout est verifiable (lecture
 * de fichier, decodage PNG), le mixin ne l'est pas ; les garder distincts
 * limite la part non verifiable au strict minimum.
 */
public final class CapeTexture {

    private static final CosmeticTexture TEXTURE =
        new CosmeticTexture("capes", "textures/cape.png");

    private CapeTexture() {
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
