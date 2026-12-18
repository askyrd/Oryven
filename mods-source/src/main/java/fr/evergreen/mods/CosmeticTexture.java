package fr.evergreen.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.util.Identifier;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * Charge une texture de cosmetique ecrite par le launcher.
 *
 * ------------------------------------------------------------------------
 * Pourquoi les textures viennent du disque
 * ------------------------------------------------------------------------
 *
 * Elles pourraient etre embarquees dans le jar du mod. Elles ne le sont pas,
 * et c'est delibere : ajouter une cape ou une paire d'ailes a la boutique
 * demanderait alors de reconstruire et redistribuer le mod. En les lisant
 * sur le disque, le launcher peut enrichir la boutique sans qu'un seul octet
 * du mod change.
 *
 * Le nom du fichier est fixe — `<dossier>/active.png` — pour la meme raison :
 * le mod n'a pas a connaitre la liste des styles.
 *
 * ------------------------------------------------------------------------
 * Une classe, deux usages
 * ------------------------------------------------------------------------
 *
 * La cape et les ailes chargent leur texture exactement de la meme facon.
 * CapeTexture et WingTexture ne sont donc plus que des noms poses sur deux
 * instances de cette classe : le decodage PNG, la publication au gestionnaire
 * de textures et la memorisation ne sont ecrits qu'une fois.
 *
 * Le resultat est memorise : ces methodes sont appelees a chaque image de
 * rendu du joueur, et relire un fichier soixante fois par seconde saturerait
 * le disque pour rien.
 */
public final class CosmeticTexture {

    private final String dossier;
    private final String cheminPublie;

    private Identifier id = null;
    /* Une cape animee : sa fiche a cote de l'image (voir AnimationTexture). */
    private AnimationTexture anim = null;
    private boolean tente = false;

    /**
     * @param dossier      sous-dossier ecrit par le launcher, ex. « capes »
     * @param cheminPublie chemin sous lequel la texture est publiee au jeu
     */
    public CosmeticTexture(String dossier, String cheminPublie) {
        this.dossier = dossier;
        this.cheminPublie = cheminPublie;
    }

    /** Prepare la texture. Renvoie son identifiant, ou null s'il n'y en a pas. */
    public Identifier get() {
        if (tente) return anim != null ? anim.courant() : id;
        tente = true;

        Path base = CosmeticState.cosmeticDir();
        if (base == null) return null;

        Path path = base.resolve(dossier).resolve("active.png");
        if (!Files.isReadable(path)) return null;

        /* Une planche animee ne se lit pas comme une image : voir AnimationTexture. */
        if (AnimationTexture.aUneFiche(path)) {
            anim = AnimationTexture.charger(path, cheminPublie.replaceAll("\\.png$", ""));
            return anim != null ? anim.courant() : null;
        }

        InputStream in = null;
        try {
            in = Files.newInputStream(path);
            BufferedImage image = ImageIO.read(in);
            if (image == null) return null;

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.getTextureManager() == null) return null;

            Identifier nouvel = new Identifier("evergreen", cheminPublie);
            client.getTextureManager().loadTexture(nouvel, new NativeImageBackedTexture(image));

            id = nouvel;
            EverGreenModsEntrypoint.LOGGER.info("Texture Oryven chargee : " + dossier);
            return id;

        } catch (Exception e) {
            // Une texture illisible ne doit pas empecher de jouer : le
            // cosmetique est simplement absent.
            EverGreenModsEntrypoint.LOGGER.warn(
                "Texture illisible (" + dossier + ") — cosmetique ignore.");
            return null;

        } finally {
            if (in != null) {
                try { in.close(); } catch (Exception ignored) { }
            }
        }
    }

    /**
     * Oublie la texture chargee.
     *
     * A appeler si le fichier change en cours de partie. Sans cela, la
     * memorisation ci-dessus empecherait tout changement de prendre effet
     * avant le redemarrage du jeu.
     */
    public void invalidate() {
        if (anim != null) { anim.fermer(); anim = null; }
        MinecraftClient client = MinecraftClient.getInstance();
        if (id != null && client != null && client.getTextureManager() != null) {
            try {
                client.getTextureManager().close(id);
            } catch (Exception ignored) {
                // La destruction est un nettoyage, pas une obligation.
            }
        }
        id = null;
        tente = false;
    }

}
