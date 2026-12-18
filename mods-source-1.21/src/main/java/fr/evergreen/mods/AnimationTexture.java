package fr.evergreen.mods;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.texture.NativeImage;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.util.Identifier;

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
    public static AnimationTexture charger(Path png, String prefixe) {
        try {
            String brut = new String(Files.readAllBytes(fiche(png)), StandardCharsets.UTF_8);
            JsonObject o = JsonParser.parseString(brut).getAsJsonObject();
            int n = Integer.parseInt(o.get("frames").getAsString());
            int ms = Integer.parseInt(o.get("ms").getAsString());
            if (n < 2 || n > IMAGES_MAX) return null;
            if (ms < MS_MIN) ms = MS_MIN;
            if (ms > MS_MAX) ms = MS_MAX;

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.getTextureManager() == null) return null;

            try (InputStream in = Files.newInputStream(png)) {
                NativeImage planche = NativeImage.read(in);
                if (planche == null) return null;
                try {
                    int l = planche.getWidth();
                    int h = planche.getHeight() / n;
                    if (l <= 0 || h <= 0 || h * n != planche.getHeight()) return null;

                    Identifier[] ids = new Identifier[n];
                    for (int i = 0; i < n; i++) {
                        NativeImage cadre = new NativeImage(l, h, false);
                        for (int y = 0; y < h; y++) {
                            for (int x = 0; x < l; x++) {
                                cadre.setColorArgb(x, y, planche.getColorArgb(x, i * h + y));
                            }
                        }
                        final String nom = prefixe + "_" + i;
                        Identifier id = Identifier.of("evergreen", nom + ".png");
                        client.getTextureManager().registerTexture(id,
                            new NativeImageBackedTexture(() -> "evergreen:" + nom, cadre));
                        ids[i] = id;
                    }
                    return new AnimationTexture(ids, ms);
                } finally {
                    planche.close();
                }
            }
        } catch (Throwable t) {
            EverGreenModsEntrypoint.LOGGER.warn("Cape animee illisible — elle ne s'affichera pas.");
            return null;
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
                client.getTextureManager().destroyTexture(id);
            } catch (Exception ignored) {
                // Un nettoyage, pas une obligation.
            }
        }
    }
}
