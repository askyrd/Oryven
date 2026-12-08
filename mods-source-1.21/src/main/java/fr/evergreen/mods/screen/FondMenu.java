package fr.evergreen.mods.screen;

import com.mojang.blaze3d.systems.RenderSystem;
import com.mojang.blaze3d.textures.FilterMode;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.texture.NativeImage;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.util.Identifier;

import java.io.File;

/**
 * Le fond de tous les menus Oryven (1.21) : la video de fond, image par
 * image (voir FluxVideo), recadree pour couvrir l'ecran sans deformation.
 *
 * Si le fichier manque, on peint le paysage dessine (FondEverGreen) : un
 * menu a toujours un fond.
 */
public final class FondMenu {

    private static final Identifier ID = Identifier.of("evergreen", "fond/menu");

    private static FluxVideo flux;
    private static NativeImageBackedTexture texture;
    private static boolean aUneImage;

    private FondMenu() { }

    /** Texture a filtrage lineaire : l'image est agrandie a l'ecran. */
    private static final class TextureLisse extends NativeImageBackedTexture {
        TextureLisse(int w, int h) {
            super(() -> "evergreen:fond/menu", w, h, false);
            try { this.sampler = RenderSystem.getSamplerCache().get(FilterMode.LINEAR); } catch (Throwable ignored) { }
        }
    }

    private static FluxVideo flux() {
        if (flux == null) {
            MinecraftClient c = MinecraftClient.getInstance();
            File f = (c == null || c.runDirectory == null) ? null
                : new File(new File(new File(c.runDirectory, "evergreen"), "fond"), "menu.pack");
            flux = new FluxVideo(f);
        }
        return flux;
    }

    public static void dessiner(DrawContext ctx, int w, int h, int voile) {
        if (!video(ctx, w, h)) {
            FondEverGreen.peindre((x, y, lw, lh, argb) -> Draw.rect(ctx, x, y, lw, lh, argb),
                                  w, h, System.currentTimeMillis());
        }
        if (voile > 0) Draw.rect(ctx, 0, 0, w, h, Draw.alpha(0xFF000000, voile));
    }

    private static boolean video(DrawContext ctx, int w, int h) {
        try {
            FluxVideo f = flux();
            int[] px = f.prendre();
            MinecraftClient c = MinecraftClient.getInstance();
            if (px != null) {
                if (texture == null) {
                    texture = new TextureLisse(f.largeur(), f.hauteur());
                    c.getTextureManager().registerTexture(ID, texture);
                }
                NativeImage img = texture.getImage();
                if (img != null && img.getWidth() * img.getHeight() == px.length) {
                    int lw = img.getWidth();
                    for (int i = 0; i < px.length; i++) img.setColorArgb(i % lw, i / lw, px[i] | 0xFF000000);
                    texture.upload();
                    aUneImage = true;
                }
            }
            if (!aUneImage || texture == null) return false;

            float ri = f.largeur() / (float) f.hauteur(), re = w / (float) h;
            float u0 = 0, v0 = 0, u1 = 1, v1 = 1;
            if (re > ri) { float k = ri / re; v0 = (1 - k) / 2; v1 = 1 - v0; }
            else { float k = re / ri; u0 = (1 - k) / 2; u1 = 1 - u0; }
            ctx.drawTexturedQuad(ID, 0, 0, w, h, u0, v0, u1, v1);
            return true;
        } catch (Throwable e) {
            return false;
        }
    }
}
