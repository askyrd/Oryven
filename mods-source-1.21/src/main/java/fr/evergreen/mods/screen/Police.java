package fr.evergreen.mods.screen;

import com.mojang.blaze3d.systems.RenderSystem;
import com.mojang.blaze3d.textures.FilterMode;
import fr.evergreen.mods.EverGreenModsEntrypoint;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gl.RenderPipelines;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.texture.NativeImage;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.util.Identifier;

import java.awt.image.BufferedImage;
import java.io.InputStream;

/**
 * La police lisse des menus (1.21) : la planche de PoliceAtlas, la meme que
 * celle de la 1.8.9, dessinee glyphe par glyphe.
 *
 * DrawContext ne place une texture qu'en coordonnees ENTIERES. On dessine
 * donc dans un repere reduit de `densite` : une unite de planche y vaut un
 * pixel de planche, et chaque glyphe tombe a sa place exacte au lieu d'etre
 * arrondi a l'unite — sans quoi les lettres danseraient d'un demi-point.
 *
 * Tout echec laisse `pret` a faux : Draw retombe sur la police du jeu.
 */
public final class Police {

    private static final String FICHIER = "/assets/evergreen/font/bai-jamjuree-semibold.ttf";
    private static final Identifier ID_TEXTE = Identifier.of("evergreen", "police/texte");
    private static final Identifier ID_TITRE = Identifier.of("evergreen", "police/titre");

    private static PoliceAtlas texte, titre;
    private static boolean tente, pret;

    private Police() { }

    /** Texture a filtrage LINEAIRE : la planche est reduite a l'affichage. */
    private static final class TextureLisse extends NativeImageBackedTexture {
        TextureLisse(String nom, NativeImage image) {
            super(() -> nom, image);
            try { this.sampler = RenderSystem.getSamplerCache().get(FilterMode.LINEAR); } catch (Throwable ignored) { }
        }
    }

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
            c.getTextureManager().registerTexture(ID_TEXTE, new TextureLisse("evergreen:police/texte", image(texte.image)));
            c.getTextureManager().registerTexture(ID_TITRE, new TextureLisse("evergreen:police/titre", image(titre.image)));
            pret = true;
        } catch (Throwable t) {
            EverGreenModsEntrypoint.LOGGER.warn("Police des menus indisponible — police du jeu.");
            pret = false;
        }
    }

    private static NativeImage image(BufferedImage b) {
        int w = b.getWidth(), h = b.getHeight();
        NativeImage n = new NativeImage(w, h, false);
        int[] px = b.getRGB(0, 0, w, h, null, 0, w);
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) n.setColorArgb(x, y, px[y * w + x]);
        }
        return n;
    }

    private static PoliceAtlas lire(float densite, int cote) {
        try (InputStream in = Police.class.getResourceAsStream(FICHIER)) {
            if (in == null) return null;
            return PoliceAtlas.construire(in, densite, cote);
        } catch (Exception e) {
            return null;
        }
    }

    public static float largeur(String s, float taille) {
        if (s == null || !prete()) return 0;
        return texte.largeur(s, 5f) * taille;
    }

    public static void dessiner(DrawContext ctx, String s, float x, float y, int couleur, float taille) {
        if (s == null || s.isEmpty() || !prete()) return;
        PoliceAtlas p = taille > 1.5f ? titre : texte;
        Identifier id = p == titre ? ID_TITRE : ID_TEXTE;
        MinecraftClient c = MinecraftClient.getInstance();
        if ((couleur >>> 24) == 0) couleur |= 0xFF000000;

        /* Repere : origine sur la ligne de base, une unite = un pixel de planche. */
        float d = p.densite / taille;
        ctx.getMatrices().pushMatrix();
        ctx.getMatrices().translate(x, y + PoliceAtlas.BASE * taille);
        ctx.getMatrices().scale(1f / d, 1f / d);
        float stylo = 0;
        try {
            for (int i = 0; i < s.length(); i++) {
                char ch = s.charAt(i);
                if (!p.a(ch)) {
                    if (c.textRenderer != null) {
                        ctx.getMatrices().pushMatrix();
                        ctx.getMatrices().translate(stylo, -PoliceAtlas.BASE * taille * d);
                        ctx.getMatrices().scale(p.densite, p.densite);
                        ctx.drawText(c.textRenderer, String.valueOf(ch), 0, 0, couleur, false);
                        ctx.getMatrices().popMatrix();
                    }
                    stylo += 5f * taille * d;
                    continue;
                }
                if (ch != ' ') {
                    int gx = Math.round(stylo + p.dx(ch) * p.densite);
                    int gy = Math.round(p.dy(ch) * p.densite);
                    ctx.drawTexture(RenderPipelines.GUI_TEXTURED, id, gx, gy,
                                    (float) p.u(ch), (float) p.v(ch), p.lw(ch), p.lh(ch),
                                    p.lw(ch), p.lh(ch), p.largeur, p.hauteur, couleur);
                }
                stylo += p.avance(ch) * p.densite;
            }
        } finally {
            ctx.getMatrices().popMatrix();
        }
    }
}
