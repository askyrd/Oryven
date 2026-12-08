package fr.evergreen.mods.screen;

import java.awt.Color;
import java.awt.Font;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.font.FontRenderContext;
import java.awt.font.GlyphVector;
import java.awt.geom.Rectangle2D;
import java.awt.image.BufferedImage;
import java.io.InputStream;

/**
 * Planche de glyphes d'une police TrueType, construite au demarrage.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ne pas se servir de la police du jeu
 * ------------------------------------------------------------------------
 *
 * La police de Minecraft est une police de pixels a corps unique. Elle
 * donne aux menus l'air d'un ecran de 2011, quel que soit leur dessin : la
 * refonte demandait une police lisse, comme celle des clients modernes.
 *
 * La 1.21 sait charger un TTF par ressource, la 1.8.9 non. Plutot que deux
 * chemins qui ne rendraient jamais pareil, les deux versions construisent
 * ICI la meme planche, avec java.awt, et la dessinent quad par quad. Les
 * metriques sont donc identiques au pixel pres d'une version a l'autre.
 *
 * ------------------------------------------------------------------------
 * Le repere
 * ------------------------------------------------------------------------
 *
 * Tout est exprime en UNITES d'interface (celles de Draw). La ligne de base
 * tombe a y + BASE, comme celle de la police du jeu (7) : les ecrans deja
 * ecrits, qui centrent un texte en retranchant 8 a une hauteur, restent
 * justes. La planche est rasterisee a `densite` pixels par unite, puis
 * reduite par filtrage lineaire a l'affichage — d'ou des bords nets a toutes
 * les tailles d'interface.
 *
 * Aucune dependance a Minecraft : la classe est identique dans les deux
 * arbres, et l'outil d'apercu la reutilise telle quelle.
 */
public final class PoliceAtlas {

    /** Ligne de base, en unites, sous le haut de la ligne. */
    public static final float BASE = 7f;
    /** Hauteur des capitales, en unites, au corps 1. */
    public static final float CAPITALES = 6.4f;

    /** Les caracteres hors ASCII qu'on tente d'inclure. */
    private static final String EXTRA = "—–’‘“”…•€œŒ→←·";

    public final BufferedImage image;
    public final int largeur, hauteur;
    /** Pixels de planche par unite d'interface. */
    public final float densite;

    /* Par caractere (indexe par code), en PIXELS de planche. */
    private final int[] gx = new int[0x2200], gy = new int[0x2200], gw = new int[0x2200], gh = new int[0x2200];
    private final float[] ox = new float[0x2200], oy = new float[0x2200], av = new float[0x2200];
    private final boolean[] present = new boolean[0x2200];

    private PoliceAtlas(BufferedImage image, float densite) {
        this.image = image;
        this.largeur = image.getWidth();
        this.hauteur = image.getHeight();
        this.densite = densite;
    }

    public boolean a(char c) { return c < present.length && present[c]; }
    public int u(char c) { return gx[c]; }
    public int v(char c) { return gy[c]; }
    public int lw(char c) { return gw[c]; }
    public int lh(char c) { return gh[c]; }
    /** Decalage du coin de la cellule par rapport a l'origine du glyphe, en unites. */
    public float dx(char c) { return ox[c]; }
    public float dy(char c) { return oy[c]; }
    /** Avance, en unites. */
    public float avance(char c) { return av[c]; }

    /** Largeur d'un texte au corps 1, en unites ; les caracteres absents valent `secours`. */
    public float largeur(String s, float secours) {
        float w = 0;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            w += a(c) ? av[c] : secours;
        }
        return w;
    }

    /**
     * Construit la planche. `densite` : pixels par unite. Rend null si la
     * police est illisible — l'appelant retombe alors sur celle du jeu.
     */
    public static PoliceAtlas construire(InputStream ttf, float densite, int cote) {
        try {
            Font base = Font.createFont(Font.TRUETYPE_FONT, ttf);
            FontRenderContext frc = new FontRenderContext(null, true, true);

            /* Corps choisi pour que les capitales fassent CAPITALES unites. */
            Font sonde = base.deriveFont(100f);
            Rectangle2D h = sonde.createGlyphVector(frc, "H").getVisualBounds();
            float corps = 100f * (CAPITALES * densite) / (float) h.getHeight();
            Font f = base.deriveFont(corps);

            BufferedImage img = new BufferedImage(cote, cote, BufferedImage.TYPE_INT_ARGB);
            Graphics2D g = img.createGraphics();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_FRACTIONALMETRICS, RenderingHints.VALUE_FRACTIONALMETRICS_ON);
            g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
            g.setColor(Color.WHITE);
            g.setFont(f);

            PoliceAtlas p = new PoliceAtlas(img, densite);
            int marge = 2;
            int x = marge, y = marge, ligne = 0;

            StringBuilder jeu = new StringBuilder();
            for (char c = 32; c < 127; c++) jeu.append(c);
            for (char c = 160; c < 256; c++) jeu.append(c);
            jeu.append(EXTRA);

            for (int i = 0; i < jeu.length(); i++) {
                char c = jeu.charAt(i);
                if (c >= p.present.length || !f.canDisplay(c)) continue;
                GlyphVector gv = f.createGlyphVector(frc, String.valueOf(c));
                float avance = (float) gv.getGlyphMetrics(0).getAdvanceX();
                Rectangle2D b = gv.getVisualBounds();
                int w = (int) Math.ceil(b.getWidth()) + 2 * marge;
                int hh = (int) Math.ceil(b.getHeight()) + 2 * marge;
                if (c == ' ' || b.getWidth() <= 0) { w = 1; hh = 1; }
                if (x + w > cote) { x = marge; y += ligne + marge; ligne = 0; }
                if (y + hh > cote) break;
                /* Origine du glyphe dans la cellule : on decale des bornes. */
                float origX = x + marge - (float) b.getX();
                float origY = y + marge - (float) b.getY();
                if (c != ' ') g.drawGlyphVector(gv, origX, origY);
                p.gx[c] = x; p.gy[c] = y; p.gw[c] = w; p.gh[c] = hh;
                p.ox[c] = (x - origX) / densite;
                p.oy[c] = (y - origY) / densite;
                p.av[c] = avance / densite;
                p.present[c] = true;
                x += w + marge;
                ligne = Math.max(ligne, hh);
            }
            g.dispose();
            return p;
        } catch (Throwable t) {
            return null;
        }
    }
}
