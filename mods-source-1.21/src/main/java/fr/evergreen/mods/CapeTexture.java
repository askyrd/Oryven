package fr.evergreen.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.texture.NativeImage;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.util.Identifier;

import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * Charge la texture de cape ecrite par le launcher.
 *
 * ------------------------------------------------------------------------
 * Pourquoi la texture vient du disque
 * ------------------------------------------------------------------------
 *
 * Elle pourrait etre embarquee dans le jar du mod. Elle ne l'est pas, et
 * c'est deliberate : ajouter une cape a la boutique demanderait alors de
 * reconstruire et redistribuer le mod. En la lisant sur le disque, le
 * launcher peut enrichir la boutique sans qu'un seul octet du mod change.
 *
 * Le nom du fichier est fixe — `capes/active.png` — pour la meme raison :
 * le mod n'a pas a connaitre la liste des styles.
 *
 * ------------------------------------------------------------------------
 * Ce que ce fichier ne fait pas
 * ------------------------------------------------------------------------
 *
 * Il prepare la texture et la publie sous un identifiant. Il ne l'applique
 * pas au joueur : cela demande d'intervenir dans le rendu de l'entite, ce
 * que fait `PlayerCapeMixin`.
 *
 * La separation compte : ce fichier-ci est verifiable (lecture de fichier,
 * gestion d'erreur), le mixin ne l'est pas. Les garder distincts limite la
 * part non verifiable au strict minimum.
 */
public final class CapeTexture {

    /** Identifiant sous lequel la texture est publiee au jeu. */
    private static Identifier id = null;

    private static boolean attempted = false;

    private CapeTexture() {
    }

    /**
     * Prepare la texture. Renvoie son identifiant, ou null s'il n'y en a pas.
     *
     * Le resultat est memorise : cette methode est appelee a chaque image de
     * rendu du joueur, et relire un fichier soixante fois par seconde
     * saturerait le disque pour rien.
     */
    public static Identifier get() {
        if (attempted) return id;
        attempted = true;

        Path path = CosmeticState.capeTexturePath();
        if (path == null || !Files.isReadable(path)) return null;

        try (InputStream in = Files.newInputStream(path)) {
            NativeImage image = NativeImage.read(in);
            if (image == null) return null;

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.getTextureManager() == null) return null;

            Identifier newId = Identifier.of("evergreen", "textures/cape.png");
            client.getTextureManager().registerTexture(
                newId, new NativeImageBackedTexture(
                    /* Le constructeur prend desormais un fournisseur de NOM, en
                       plus de l'image. Le nom sert aux messages de diagnostic du
                       gestionnaire de textures : une texture anonyme qui echoue ne
                       dit pas laquelle elle etait. */
                    () -> "evergreen:cape", image));

            id = newId;
            EverGreenModsEntrypoint.LOGGER.info("Cape EverGreen chargee.");
            return id;

        } catch (Exception e) {
            // Une texture illisible ne doit pas empecher de jouer : on
            // affiche la cape par defaut du compte, ou aucune.
            EverGreenModsEntrypoint.LOGGER.warn(
                "Texture de cape illisible — cape ignoree.", e);
            return null;
        }
    }

    /**
     * Oublie la texture chargee.
     *
     * A appeler si le fichier change en cours de partie. Sans cela, la
     * memorisation ci-dessus empecherait tout changement de prendre effet
     * avant le redemarrage du jeu.
     */
    public static void invalidate() {
        MinecraftClient client = MinecraftClient.getInstance();
        if (id != null && client != null && client.getTextureManager() != null) {
            try {
                client.getTextureManager().destroyTexture(id);
            } catch (Exception ignored) {
                // La destruction est un nettoyage, pas une obligation.
            }
        }
        id = null;
        attempted = false;
    }

    public static boolean isActive() {
        return get() != null;
    }
}
