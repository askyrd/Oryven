package fr.evergreen.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.texture.NativeImage;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.util.Identifier;

import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * Une texture de cosmetique posee sur le disque par le launcher.
 *
 * ------------------------------------------------------------------------
 * Ou vivent ces fichiers, et pourquoi le nom est FIXE
 * ------------------------------------------------------------------------
 *
 * Le launcher ecrit, dans le dossier de jeu :
 *
 *     evergreen/capes/active.png
 *     evergreen/wings/active.png
 *     evergreen/hats/active.png
 *
 * Toujours `active.png`, quel que soit le style equipe. C'est deliberé : le
 * mod n'a pas a connaitre le catalogue. Ajouter une cape « Aurore » au
 * launcher ne demande donc AUCUN changement ici — le launcher copie le bon
 * fichier sous le nom attendu, et le jeu le trouve.
 *
 * ------------------------------------------------------------------------
 * Une seule tentative
 * ------------------------------------------------------------------------
 *
 * Le chargement est tente UNE fois. Le fichier est ecrit juste avant le
 * lancement et ne change plus de la partie ; reessayer a chaque image
 * couterait une lecture disque par joueur visible et par image, pour un
 * fichier qu'on sait absent.
 *
 * Un echec se retient donc aussi : `null` veut dire « pas de cosmetique »,
 * ce qui est le cas normal pour un joueur qui n'en porte pas.
 */
public final class CosmeticTexture {

    private final String dossier;
    private final String cheminPublie;

    private boolean tente = false;
    private Identifier id = null;

    /**
     * @param dossier       sous-dossier de `evergreen/` : "capes", "wings", "hats"
     * @param cheminPublie  chemin sous lequel le jeu connaitra la texture
     */
    public CosmeticTexture(String dossier, String cheminPublie) {
        this.dossier = dossier;
        this.cheminPublie = cheminPublie;
    }

    /** L'identifiant de la texture, ou null s'il n'y en a pas. */
    public Identifier get() {
        if (tente) return id;
        tente = true;

        try {
            Path base = CosmeticState.baseDir();
            if (base == null) return null;

            Path fichier = base.resolve(dossier).resolve("active.png");
            if (!Files.isReadable(fichier)) return null;

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.getTextureManager() == null) return null;

            try (InputStream in = Files.newInputStream(fichier)) {
                NativeImage image = NativeImage.read(in);
                if (image == null) return null;

                Identifier nouvel = Identifier.of("evergreen", cheminPublie);
                client.getTextureManager().registerTexture(
                    nouvel,
                    /* Le constructeur prend un fournisseur de NOM en plus de
                       l'image : il sert aux messages du gestionnaire de
                       textures, et une texture anonyme qui echoue ne dit pas
                       laquelle elle etait. */
                    new NativeImageBackedTexture(() -> "evergreen:" + dossier, image));

                id = nouvel;
                EverGreenModsEntrypoint.LOGGER.info(
                    "Cosmetique charge : {} ({})", dossier, fichier);
            }
        } catch (Throwable t) {
            /* Une texture illisible ne doit pas empecher de jouer : le
               cosmetique manque, la partie continue. */
            EverGreenModsEntrypoint.LOGGER.warn(
                "Cosmetique « {} » illisible — il ne s'affichera pas.", dossier);
            id = null;
        }
        return id;
    }
}
