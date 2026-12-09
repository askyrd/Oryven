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
            float d = densiteVoulue();
            texte = lire(d, cotePour(d));
            titre = lire(8f, 2048);
            if (texte == null || titre == null) return;
            c.getTextureManager().loadTexture(ID_TEXTE, new NativeImageBackedTexture(texte.image));
            PLANCHES.put(texte.densite, texte);
            IDS.put(texte.densite, ID_TEXTE);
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
        if (taille <= 1.5f) reconstruireSiBesoin();
        return taille > 1.5f ? titre : texte;
    }

    /* Une planche par densite rencontree (quatre au plus) : le HUD et les
       menus n'ont pas la meme echelle, et reconstruire a chaque changement
       ferait une planche par image. */
    private static final java.util.Map<Float, PoliceAtlas> PLANCHES = new java.util.HashMap<Float, PoliceAtlas>();
    private static final java.util.Map<Float, Identifier> IDS = new java.util.HashMap<Float, Identifier>();
    private static Identifier idTexte = ID_TEXTE;

    private static void reconstruireSiBesoin() {
        float d = densiteVoulue();
        if (texte == null || Math.abs(texte.densite - d) < 0.01f) return;
        PoliceAtlas a = PLANCHES.get(d);
        if (a == null) {
            if (PLANCHES.size() >= 4) return;     // on garde la planche en cours
            try {
                a = lire(d, cotePour(d));
                if (a == null) return;
                Identifier id = new Identifier("evergreen", "police/texte_" + Math.round(d * 4));
                MinecraftClient.getInstance().getTextureManager().loadTexture(id, new NativeImageBackedTexture(a.image));
                PLANCHES.put(d, a);
                IDS.put(d, id);
            } catch (Throwable t) {
                return;   // l'ancienne planche reste : moins net, jamais absent
            }
        }
        texte = a;
        idTexte = IDS.get(d);
    }

    private static float echelleJeu() {
        try {
            return (float) new net.minecraft.client.util.Window(MinecraftClient.getInstance()).getScaleFactor();
        } catch (Throwable t) {
            return 0f;
        }
    }

    /* ------------------------------------------------------------------ */
    /* Nettete                                                             */
    /* ------------------------------------------------------------------ */

    /*
     * La planche du texte courant etait rasterisee a 3 pixels par unite, quel
     * que soit l'ecran. Une unite d'interface vaut pourtant 1,7 pixel reel sur
     * un ecran 1080p et plus de 3 en 4K : la planche etait reduite ou etiree
     * par filtrage, et chaque lettre tombait a cheval sur deux pixels. D'ou
     * un texte flou, surtout visible de pres.
     *
     * On rasterise donc a la densite REELLE de l'ecran (echelle du jeu fois
     * celle des menus), et l'on pose chaque ligne sur un pixel entier : une
     * lettre de la planche = un pixel de l'ecran. La planche se reconstruit
     * quand la densite change (fenetre redimensionnee, echelle modifiee).
     */
    private static float densiteVoulue() {
        float ppu = echelleJeu() * Echelle.actuel();
        if (!(ppu > 0f)) ppu = 3f;
        ppu = Math.round(ppu * 4f) / 4f;
        return Math.max(1.5f, Math.min(8f, ppu));
    }

    private static int cotePour(float densite) {
        int besoin = (int) Math.ceil(512f * densite / 3f);
        int cote = 256;
        while (cote < besoin) cote <<= 1;
        return cote;
    }

    /** Aligne une coordonnee d'interface sur le pixel reel le plus proche. */
    private static float aligner(float v) {
        float ppu = echelleJeu() * Echelle.actuel();
        if (!(ppu > 0f)) return v;
        return Math.round(v * ppu) / ppu;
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
        c.getTextureManager().bindTexture(p == titre ? ID_TITRE : idTexte);
        try {
            ((net.minecraft.client.texture.AbstractTexture) c.getTextureManager()
                .getTexture(p == titre ? ID_TITRE : idTexte)).setFilter(true, false);
        } catch (Throwable ignored) { }

        Tessellator t = Tessellator.getInstance();
        BufferBuilder buf = t.getBuffer();
        buf.begin(7, VertexFormats.POSITION_TEXTURE);
        float base = aligner(y + PoliceAtlas.BASE * taille);
        float k = taille / p.densite;
        float stylo = aligner(x);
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
                float qx = aligner(stylo + p.dx(ch) * taille);
                float qy = aligner(base + p.dy(ch) * taille);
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
