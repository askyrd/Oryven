package fr.evergreen.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.texture.NativeImage;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.util.Identifier;

import java.io.ByteArrayInputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * Les icones des serveurs (le « favicon » qu'un serveur Minecraft envoie avec
 * son statut), en textures pour la bande de gauche du menu.
 *
 * L'image vient d'un TIERS : on lit d'abord l'en-tete PNG et l'on refuse tout
 * ce qui n'est pas un PNG d'au plus 64x64 AVANT de le decoder — une image
 * annoncee en 30000x30000 ne doit pas reserver des gigaoctets. Une icone
 * refusee laisse la tuile a son initiale, comme avant.
 *
 * A appeler depuis le fil de rendu : c'est lui qui cree les textures.
 */
public final class IconesServeurs {

    private static final Map<String, Identifier> TEXTURES = new HashMap<String, Identifier>();
    private static final Map<String, String> SOURCES = new HashMap<String, String>();
    private static int suivant = 0;

    private IconesServeurs() { }

    /** La texture de l'icone de `adresse`, ou null s'il n'y en a pas (ou si elle est refusee). */
    public static Identifier texture(String adresse) {
        StatutServeurs.Etat e = StatutServeurs.etat(adresse);
        if (e == null || e.icone == null || e.icone.length() == 0) return null;
        if (e.icone.equals(SOURCES.get(adresse))) return TEXTURES.get(adresse);

        SOURCES.put(adresse, e.icone);
        TEXTURES.remove(adresse);
        try {
            byte[] png = java.util.Base64.getDecoder().decode(e.icone);
            if (!pngValide(png)) return null;
            NativeImage image = NativeImage.read(new ByteArrayInputStream(png));
            if (image == null) return null;
            /* Une icone entierement noire ou transparente ferait une tuile vide : l'initiale prend le relais. */
            int vus = 0, total = 0;
            for (int py = 0; py < image.getHeight(); py += 2) {
                for (int px = 0; px < image.getWidth(); px += 2) {
                    total++;
                    final int argb = image.getColorArgb(px, py);
                    final int a = argb >>> 24;
                    final int lum = ((argb >> 16 & 255) + (argb >> 8 & 255) + (argb & 255)) / 3;
                    if (a > 40 && lum > 24) vus++;
                }
            }
            if (total == 0 || vus * 20 < total) return null;
            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.getTextureManager() == null) return null;
            final String nom = "serveur/" + (suivant++);
            Identifier id = Identifier.of("evergreen", nom);
            client.getTextureManager().registerTexture(id, new NativeImageBackedTexture(() -> "evergreen:" + nom, image));
            TEXTURES.put(adresse, id);
            return id;
        } catch (Throwable t) {
            return null;
        }
    }

    /** Signature PNG, puis largeur et hauteur de l'en-tete IHDR : entre 1 et 64. */
    static boolean pngValide(byte[] b) {
        if (b == null || b.length < 24) return false;
        int[] sig = { 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A };
        for (int i = 0; i < 8; i++) if ((b[i] & 0xFF) != sig[i]) return false;
        if (b[12] != 'I' || b[13] != 'H' || b[14] != 'D' || b[15] != 'R') return false;
        long w = ((b[16] & 0xFFL) << 24) | ((b[17] & 0xFF) << 16) | ((b[18] & 0xFF) << 8) | (b[19] & 0xFF);
        long h = ((b[20] & 0xFFL) << 24) | ((b[21] & 0xFF) << 16) | ((b[22] & 0xFF) << 8) | (b[23] & 0xFF);
        return w >= 1 && w <= 64 && h >= 1 && h <= 64;
    }
}
