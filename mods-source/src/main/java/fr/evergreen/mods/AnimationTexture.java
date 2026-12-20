package fr.evergreen.mods;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.util.Identifier;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * Une texture qui bouge : une cape animee.
 *
 * ------------------------------------------------------------------------
 * Le format
 * ------------------------------------------------------------------------
 *
 * Le launcher pose, a cote de l'image, une fiche du meme nom :
 *
 *     cape.png    les images empilees de haut en bas, chacune de la meme hauteur
 *     cape.json   { "frames": 16, "ms": 90 }
 *
 * Chaque image est publiee au jeu comme une texture ORDINAIRE, sous son
 * propre identifiant. Le rendu n'a donc rien a savoir : il demande « la
 * texture de la cape » comme avant, et recoit celle de l'instant. C'est ce
 * qui permet de ne pas toucher au mixin de cape.
 *
 * Une planche sans fiche, ou dont la fiche ment (hauteur qui ne se divise
 * pas, images en nombre absurde), n'est PAS affichee : elle serait lue comme
 * une cape de seize fois la hauteur, ce qui est pire qu'une cape absente.
 */
public final class AnimationTexture {

    /** Au dela, la fiche est consideree comme fausse : une planche reelle en a douze a seize. */
    private static final int IMAGES_MAX = 64;
    private static final int MS_MIN = 30;
    private static final int MS_MAX = 2000;

    private final Identifier[] cadres;
    private final int ms;

    private AnimationTexture(Identifier[] cadres, int ms) {
        this.cadres = cadres;
        this.ms = ms;
    }

    /** Y a-t-il une fiche a cote de cette image ? */
    public static boolean aUneFiche(Path png) {
        return png != null && Files.isReadable(fiche(png));
    }

    private static Path fiche(Path png) {
        String nom = png.getFileName().toString();
        String json = (nom.endsWith(".png") ? nom.substring(0, nom.length() - 4) : nom) + ".json";
        return png.resolveSibling(json);
    }

    /**
     * Charge la planche et la decoupe.
     *
     * @param prefixe chemin sans extension sous lequel publier les images :
     *                « textures/cape » donne « textures/cape_0.png », etc.
     * @return l'animation, ou null si la fiche ou l'image sont inutilisables
     */
    /** Ce qui se prepare hors du fil de rendu : planche decodee et decoupee, sans aucun appel OpenGL. */
    public static final class Prep {
        final BufferedImage[] cadres;
        final int ms;
        Identifier[] ids;
        int fait = 0;
        Prep(BufferedImage[] cadres, int ms) { this.cadres = cadres; this.ms = ms; }
    }

    /** Lit la fiche et decode/decoupe la planche. Peut tourner sur n'importe quel fil. Null si illisible. */
    public static Prep preparer(Path png) {
        InputStream in = null;
        try {
            String brut = new String(Files.readAllBytes(fiche(png)), StandardCharsets.UTF_8);
            JsonObject o = new JsonParser().parse(brut).getAsJsonObject();
            int n = Integer.parseInt(o.get("frames").getAsString());
            int ms = Integer.parseInt(o.get("ms").getAsString());
            if (n < 2 || n > IMAGES_MAX) return null;
            if (ms < MS_MIN) ms = MS_MIN;
            if (ms > MS_MAX) ms = MS_MAX;
            in = Files.newInputStream(png);
            BufferedImage planche = ImageIO.read(in);
            if (planche == null) return null;
            int l = planche.getWidth();
            int h = planche.getHeight() / n;
            if (l <= 0 || h <= 0 || h * n != planche.getHeight()) return null;
            BufferedImage[] cadres = new BufferedImage[n];
            for (int i = 0; i < n; i++) {
                BufferedImage cadre = new BufferedImage(l, h, BufferedImage.TYPE_INT_ARGB);
                cadre.setRGB(0, 0, l, h, planche.getRGB(0, i * h, l, h, null, 0, l), 0, l);
                cadres[i] = cadre;
            }
            return new Prep(cadres, ms);
        } catch (Exception e) {
            return null;
        } finally {
            if (in != null) {
                try { in.close(); } catch (Exception ignored) { }
            }
        }
    }

    /**
     * Envoie au plus `max` cadres a la carte graphique (fil de rendu UNIQUEMENT). Rend la texture
     * animee quand tous les cadres sont envoyes, sinon null : l'appelant revient a l'image suivante.
     * Repartir l'envoi evite le gel qu'un seul envoi de soixante cadres provoquait.
     */
    public static AnimationTexture assembler(Prep p, String prefixe, int max) {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.getTextureManager() == null) return null;
        if (p.ids == null) p.ids = new Identifier[p.cadres.length];
        int envoyes = 0;
        while (p.fait < p.cadres.length && envoyes < max) {
            Identifier id = new Identifier("evergreen", prefixe + "_" + p.fait + ".png");
            client.getTextureManager().loadTexture(id, new NativeImageBackedTexture(p.cadres[p.fait]));
            p.ids[p.fait] = id;
            p.cadres[p.fait] = null;
            p.fait++;
            envoyes++;
        }
        return p.fait >= p.ids.length ? new AnimationTexture(p.ids, p.ms) : null;
    }

    public static AnimationTexture charger(Path png, String prefixe) {
        InputStream in = null;
        try {
            String brut = new String(Files.readAllBytes(fiche(png)), StandardCharsets.UTF_8);
            JsonObject o = new JsonParser().parse(brut).getAsJsonObject();
            int n = Integer.parseInt(o.get("frames").getAsString());
            int ms = Integer.parseInt(o.get("ms").getAsString());
            if (n < 2 || n > IMAGES_MAX) return null;
            if (ms < MS_MIN) ms = MS_MIN;
            if (ms > MS_MAX) ms = MS_MAX;

            in = Files.newInputStream(png);
            BufferedImage planche = ImageIO.read(in);
            if (planche == null) return null;
            int l = planche.getWidth();
            int h = planche.getHeight() / n;
            if (l <= 0 || h <= 0 || h * n != planche.getHeight()) return null;

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.getTextureManager() == null) return null;

            Identifier[] ids = new Identifier[n];
            for (int i = 0; i < n; i++) {
                BufferedImage cadre = new BufferedImage(l, h, BufferedImage.TYPE_INT_ARGB);
                cadre.setRGB(0, 0, l, h, planche.getRGB(0, i * h, l, h, null, 0, l), 0, l);
                Identifier id = new Identifier("evergreen", prefixe + "_" + i + ".png");
                client.getTextureManager().loadTexture(id, new NativeImageBackedTexture(cadre));
                ids[i] = id;
            }
            return new AnimationTexture(ids, ms);

        } catch (Exception e) {
            EverGreenModsEntrypoint.LOGGER.warn("Cape animee illisible — elle ne s'affichera pas.");
            return null;

        } finally {
            if (in != null) {
                try { in.close(); } catch (Exception ignored) { }
            }
        }
    }

    /** L'image de cet instant. */
    public Identifier courant() {
        long t = System.currentTimeMillis() / ms;
        return cadres[(int) (t % cadres.length)];
    }

    /** Rend les images au gestionnaire de textures. */
    public void fermer() {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.getTextureManager() == null) return;
        for (Identifier id : cadres) {
            try {
                client.getTextureManager().close(id);
            } catch (Exception ignored) {
                // Un nettoyage, pas une obligation.
            }
        }
    }
}
