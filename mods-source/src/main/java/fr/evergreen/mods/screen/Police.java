package fr.evergreen.mods.screen;

import com.mojang.blaze3d.platform.GlStateManager;
import fr.evergreen.mods.EverGreenModsEntrypoint;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.render.BufferBuilder;
import net.minecraft.client.render.Tessellator;
import net.minecraft.client.render.VertexFormats;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.util.Identifier;

import java.io.InputStream;

/**
 * La police lisse des menus (1.8.9) : la planche de PoliceAtlas, dessinee
 * en quads textures.
 *
 * Deux planches : une fine pour le texte courant, une grande pour les
 * titres, afin qu'un titre agrandi reste net au lieu d'etre une petite
 * planche etiree.
 *
 * Tout echec (police absente, contexte GL refuse) laisse `pret` a faux :
 * Draw retombe alors sur la police du jeu. Un menu en police de pixels vaut
 * mieux qu'un menu vide.
 */
public final class Police {

    private static final String FICHIER = "/assets/evergreen/font/bai-jamjuree-semibold.ttf";
    private static final Identifier ID_TEXTE = new Identifier("evergreen", "police/texte");
    private static final Identifier ID_TITRE = new Identifier("evergreen", "police/titre");

    private static PoliceAtlas texte, titre;
    private static boolean tente, pret;

    private Police() { }

    /** Vrai si la police lisse est disponible. Charge au premier appel. */
    public static boolean prete() {
        if (!tente) charger();
        return pret;
    }

    private static void charger() {
        tente = true;
        try {
            MinecraftClient c = MinecraftClient.getInstance();
            if (c == null || c.getTextureManager() == null) { tente = false; return; }
            texte = lire(3f, 512);
            titre = lire(8f, 2048);
            if (texte == null || titre == null) return;
            c.getTextureManager().loadTexture(ID_TEXTE, new NativeImageBackedTexture(texte.image));
            c.getTextureManager().loadTexture(ID_TITRE, new NativeImageBackedTexture(titre.image));
            pret = true;
        } catch (Throwable t) {
            EverGreenModsEntrypoint.LOGGER.warn("Police des menus indisponible — police du jeu.");
            pret = false;
        }
    }

    private static PoliceAtlas lire(float densite, int cote) {
        InputStream in = null;
        try {
            in = Police.class.getResourceAsStream(FICHIER);
            if (in == null) return null;
            return PoliceAtlas.construire(in, densite, cote);
        } finally {
            if (in != null) try { in.close(); } catch (Exception ignored) { }
        }
    }

    private static PoliceAtlas planche(float taille) {
        return taille > 1.5f ? titre : texte;
    }

    /** Largeur d'un texte, en unites, au corps `taille`. */
    public static float largeur(String s, float taille) {
        if (s == null || !prete()) return 0;
        return texte.largeur(s, 5f) * taille;
    }

    /**
     * Dessine `s` avec le haut de ligne en (x, y). Les caracteres absents de
     * la police passent par celle du jeu, au meme endroit.
     */
    public static void dessiner(String s, float x, float y, int couleur, float taille) {
        if (s == null || s.isEmpty() || !prete()) return;
        PoliceAtlas p = planche(taille);
        MinecraftClient c = MinecraftClient.getInstance();
        float a = ((couleur >>> 24) & 255) / 255f;
        if (a <= 0.01f) a = 1f;
        float r = ((couleur >> 16) & 255) / 255f, g = ((couleur >> 8) & 255) / 255f, b = (couleur & 255) / 255f;

        GlStateManager.enableBlend();
        GlStateManager.blendFuncSeparate(770, 771, 1, 0);
        GlStateManager.enableTexture();
        GlStateManager.color(r, g, b, a);
        c.getTextureManager().bindTexture(p == titre ? ID_TITRE : ID_TEXTE);
        try {
            ((net.minecraft.client.texture.AbstractTexture) c.getTextureManager()
                .getTexture(p == titre ? ID_TITRE : ID_TEXTE)).setFilter(true, false);
        } catch (Throwable ignored) { }

        Tessellator t = Tessellator.getInstance();
        BufferBuilder buf = t.getBuffer();
        buf.begin(7, VertexFormats.POSITION_TEXTURE);
        float base = y + PoliceAtlas.BASE * taille;
        float k = taille / p.densite;
        float stylo = x;
        StringBuilder absents = null;
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (!p.a(ch)) {
                if (absents == null) absents = new StringBuilder();
                absents.append(ch).append('\u0000').append((int) stylo).append('\u0000');
                stylo += 5f * taille;
                continue;
            }
            if (ch != ' ') {
                float qx = stylo + p.dx(ch) * taille;
                float qy = base + p.dy(ch) * taille;
                float qw = p.lw(ch) * k, qh = p.lh(ch) * k;
                float u0 = p.u(ch) / (float) p.largeur, v0 = p.v(ch) / (float) p.hauteur;
                float u1 = (p.u(ch) + p.lw(ch)) / (float) p.largeur, v1 = (p.v(ch) + p.lh(ch)) / (float) p.hauteur;
                buf.vertex(qx, qy + qh, 0).texture(u0, v1).next();
                buf.vertex(qx + qw, qy + qh, 0).texture(u1, v1).next();
                buf.vertex(qx + qw, qy, 0).texture(u1, v0).next();
                buf.vertex(qx, qy, 0).texture(u0, v0).next();
            }
            stylo += p.avance(ch) * taille;
        }
        t.draw();
        GlStateManager.color(1f, 1f, 1f, 1f);

        /* Les rares symboles absents (fleches pleines…) : police du jeu. */
        if (absents != null && c.textRenderer != null) {
            String[] parts = absents.toString().split("\u0000");
            for (int i = 0; i + 1 < parts.length; i += 2) {
                c.textRenderer.draw(parts[i], Integer.parseInt(parts[i + 1]), (int) y, couleur | 0xFF000000, false);
            }
        }
    }
}
