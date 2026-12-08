package fr.evergreen.mods.screen;

import com.mojang.blaze3d.platform.GlStateManager;
import fr.evergreen.mods.compat.DrawContext;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.render.BufferBuilder;
import net.minecraft.client.render.Tessellator;
import net.minecraft.client.render.VertexFormats;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.util.Identifier;

import java.io.File;

/**
 * Le fond de tous les menus Oryven (1.8.9) : la video de fond, image par
 * image (voir FluxVideo), recadree pour couvrir l'ecran sans deformation.
 *
 * Si le fichier manque — launcher ancien, disque plein — on peint le
 * paysage dessine (FondEverGreen) : un menu a toujours un fond.
 */
public final class FondMenu {

    private static final Identifier ID = new Identifier("evergreen", "fond/menu");

    private static FluxVideo flux;
    private static NativeImageBackedTexture texture;
    private static boolean aUneImage;

    private FondMenu() { }

    private static FluxVideo flux() {
        if (flux == null) {
            MinecraftClient c = MinecraftClient.getInstance();
            File f = (c == null || c.runDirectory == null) ? null
                : new File(new File(new File(c.runDirectory, "evergreen"), "fond"), "menu.pack");
            flux = new FluxVideo(f);
        }
        return flux;
    }

    /**
     * Couvre (0, 0, w, h) du repere courant. `voile` : opacite (0-255) du
     * noir pose par-dessus, pour que le contenu reste lisible.
     */
    public static void dessiner(DrawContext ctx, int w, int h, int voile) {
        if (!video(w, h)) {
            final DrawContext c = ctx;
            FondEverGreen.peindre(new Peintre() {
                public void rect(int x, int y, int lw, int lh, int argb) { Draw.rect(c, x, y, lw, lh, argb); }
            }, w, h, System.currentTimeMillis());
        }
        if (voile > 0) Draw.rect(ctx, 0, 0, w, h, Draw.alpha(0xFF000000, voile));
    }

    private static boolean video(int w, int h) {
        try {
            FluxVideo f = flux();
            int[] px = f.prendre();
            MinecraftClient c = MinecraftClient.getInstance();
            if (px != null) {
                if (texture == null) {
                    texture = new NativeImageBackedTexture(f.largeur(), f.hauteur());
                    c.getTextureManager().loadTexture(ID, texture);
                }
                int[] dest = texture.getPixels();
                if (dest.length == px.length) {
                    System.arraycopy(px, 0, dest, 0, px.length);
                    texture.upload();
                    aUneImage = true;
                }
            }
            if (!aUneImage || texture == null) return false;

            /* Recadrage « couvrir » : on garde le centre de l'image. */
            float ri = f.largeur() / (float) f.hauteur(), re = w / (float) h;
            float u0 = 0, v0 = 0, u1 = 1, v1 = 1;
            if (re > ri) { float k = ri / re; v0 = (1 - k) / 2; v1 = 1 - v0; }
            else { float k = re / ri; u0 = (1 - k) / 2; u1 = 1 - u0; }

            GlStateManager.enableTexture();
            GlStateManager.disableBlend();
            GlStateManager.color(1f, 1f, 1f, 1f);
            c.getTextureManager().bindTexture(ID);
            texture.setFilter(true, false);
            Tessellator t = Tessellator.getInstance();
            BufferBuilder b = t.getBuffer();
            b.begin(7, VertexFormats.POSITION_TEXTURE);
            b.vertex(0, h, 0).texture(u0, v1).next();
            b.vertex(w, h, 0).texture(u1, v1).next();
            b.vertex(w, 0, 0).texture(u1, v0).next();
            b.vertex(0, 0, 0).texture(u0, v0).next();
            t.draw();
            GlStateManager.enableBlend();
            return true;
        } catch (Throwable e) {
            return false;
        }
    }
}
