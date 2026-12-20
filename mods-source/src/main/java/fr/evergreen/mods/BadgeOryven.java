package fr.evergreen.mods;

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
 * Le badge Oryven en 1.8.9 : la marque du launcher (Saturne), dessinee a
 * gauche du pseudo dans la liste TAB.
 *
 * La 1.8.9 n'a pas de polices a images ni de chargeur de ressources pour les
 * mods : l'image est lue dans le jar (comme le logo du menu) et dessinee a la
 * main. Le TAB reserve la place avec MARQUE suivie de deux espaces (voir
 * PlayerListHudMixin) ; MARQUE n'est faite que de codes de couleur, donc sans
 * largeur, et le dessin la reconnait pour poser l'icone a sa place.
 */
public final class BadgeOryven {

    /** Debut de chaine qui annonce « dessiner le badge ici » : trois « reset ». */
    public static final String MARQUE = "\u00a7r\u00a7r\u00a7r";

    private static final String FICHIER = "/assets/evergreen/textures/font/oryven.png";
    private static final Identifier ID = new Identifier("evergreen", "badge/oryven");
    private static NativeImageBackedTexture texture;
    private static boolean tente;

    private BadgeOryven() { }

    /** Dessine l'icone dans un carre de `cote` unites dont le coin haut-gauche est (x, y). */
    public static boolean dessiner(int x, int y, int cote) {
        try {
            MinecraftClient c = MinecraftClient.getInstance();
            if (texture == null) {
                if (tente) return false;
                tente = true;
                InputStream in = BadgeOryven.class.getResourceAsStream(FICHIER);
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
