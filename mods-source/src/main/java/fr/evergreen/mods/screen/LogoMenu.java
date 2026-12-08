package fr.evergreen.mods.screen;

import com.mojang.blaze3d.platform.GlStateManager;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.render.BufferBuilder;
import net.minecraft.client.render.Tessellator;
import net.minecraft.client.render.VertexFormats;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.util.Identifier;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.InputStream;

/**
 * Le logo Oryven (la planete annelee du launcher), en image lisse (1.8.9).
 *
 * Lu dans le jar par getResourceAsStream : la 1.8.9 n'a pas de chargeur de
 * ressources pour les mods. Un echec rend faux, et le menu se passe du
 * logo plutot que de dessiner un carre vide.
 */
public final class LogoMenu {

    private static final String FICHIER = "/assets/evergreen/textures/gui/logo.png";
    private static final Identifier ID = new Identifier("evergreen", "gui/logo");
    private static NativeImageBackedTexture texture;
    private static boolean tente;

    private LogoMenu() { }

    /** Dessine le logo dans un carre de `cote` unites. */
    public static boolean dessiner(int x, int y, int cote) {
        try {
            MinecraftClient c = MinecraftClient.getInstance();
            if (texture == null) {
                if (tente) return false;
                tente = true;
                InputStream in = LogoMenu.class.getResourceAsStream(FICHIER);
                if (in == null) return false;
                BufferedImage img;
                try { img = ImageIO.read(in); } finally { in.close(); }
                if (img == null) return false;
                texture = new NativeImageBackedTexture(img);
                c.getTextureManager().loadTexture(ID, texture);
            }
            GlStateManager.enableBlend();
            GlStateManager.blendFuncSeparate(770, 771, 1, 0);
            GlStateManager.enableTexture();
            GlStateManager.color(1f, 1f, 1f, 1f);
            c.getTextureManager().bindTexture(ID);
            texture.setFilter(true, false);
            Tessellator t = Tessellator.getInstance();
            BufferBuilder b = t.getBuffer();
            b.begin(7, VertexFormats.POSITION_TEXTURE);
            b.vertex(x, y + cote, 0).texture(0, 1).next();
            b.vertex(x + cote, y + cote, 0).texture(1, 1).next();
            b.vertex(x + cote, y, 0).texture(1, 0).next();
            b.vertex(x, y, 0).texture(0, 0).next();
            t.draw();
            return true;
        } catch (Throwable e) {
            return false;
        }
    }
}
