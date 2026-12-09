package fr.evergreen.mods.screen;

import fr.evergreen.mods.compat.DrawContext;

import fr.evergreen.mods.StatutServeurs;

import java.util.List;

/**
 * Systeme de design Oryven pour les ecrans en jeu.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier
 * ------------------------------------------------------------------------
 *
 * Chaque ecran redessinait ses propres boutons, ses propres cartes, sa
 * propre barre du haut — avec ses propres ecarts. Les deux versions du jeu
 * divergeaient a chaque correction faite d'un seul cote.
 *
 * Ce fichier est IDENTIQUE dans les deux arbres, a la ligne d'import pres
 * (tests/ui-deux-arbres.test.js le verifie) : un composant corrige l'est
 * pour 1.8.9 et 1.21 en meme temps.
 *
 * Il ne connait que `Draw`, dont l'API est la meme des deux cotes. Aucun
 * etat : chaque appel dessine, et ajoute sa zone cliquable a la liste que
 * l'ecran lui passe.
 *
 * ------------------------------------------------------------------------
 * Le style
 * ------------------------------------------------------------------------
 *
 * Celui du menu facon client moderne : aplats sombres translucides poses
 * sur la video de fond, coins a peine adoucis, un seul accent (l'or de la
 * Boutique), et la police lisse de Police pour tout le texte.
 */
public final class Ui {

    private Ui() {
    }

    public static final String MENTION = "Not affiliated with Mojang AB or Microsoft";

    /* ------------------------------------------------------------------ */
    /* Zones cliquables                                                    */
    /* ------------------------------------------------------------------ */

    /** Une zone cliquable posee par un composant. Java 8 : pas de record. */
    public static final class Zone {
        public final int x, y, w, h;
        public final Runnable action;
        public final String label;

        public Zone(int x, int y, int w, int h, Runnable action, String label) {
            this.x = x; this.y = y; this.w = w; this.h = h;
            this.action = action; this.label = label;
        }

        public boolean contient(double mx, double my) {
            return Draw.hover(mx, my, x, y, w, h);
        }
    }

    /* ------------------------------------------------------------------ */
    /* Texte                                                               */
    /* ------------------------------------------------------------------ */

    /** Coupe `s` pour qu'il tienne dans `max` pixels, avec une ellipse. */
    private static String couper(String s, int max) {
        if (s == null) return "";
        if (Draw.width(s) <= max) return s;
        String fin = "...";
        int n = s.length();
        while (n > 0 && Draw.width(s.substring(0, n) + fin) > max) n--;
        return s.substring(0, n) + fin;
    }

    /* Icones 8 x 8, en pixels, une chaine par rangee. */
    private static final String[][] ICONES = {
        { "accueil",    "00011000", "00111100", "01111110", "11111111", "01100110", "01100110", "01111110", "00000000" },
        { "multi",      "00111100", "01011010", "11111111", "10011001", "11111111", "01011010", "00111100", "00000000" },
        { "mods",       "11101110", "11101110", "11101110", "00000000", "11101110", "11101110", "11101110", "00000000" },
        { "shaders",    "00010000", "10010010", "01111100", "11111111", "01111100", "10010010", "00010000", "00000000" },
        { "cosmetiques","01100110", "11111111", "11111111", "01111110", "01111110", "01111110", "01111110", "00000000" },
        { "boutique",   "00111100", "00100100", "11111111", "10000001", "10000001", "10000001", "11111111", "00000000" },
        { "amis",       "01100110", "01100110", "00000000", "11111111", "11111111", "11111111", "00000000", "00000000" },
        { "captures",   "00111000", "11111111", "10011001", "10100101", "10100101", "10011001", "11111111", "00000000" },
        { "options",    "00011000", "01111110", "01100110", "11000011", "11000011", "01100110", "01111110", "00011000" },
        { "quitter",    "00011000", "01011010", "10011001", "10011001", "10000001", "01000010", "00111100", "00000000" },
        { "jouer",      "01000000", "01100000", "01110000", "01111000", "01110000", "01100000", "01000000", "00000000" },
        { "serveurs",   "11111111", "10000001", "11111111", "00000000", "11111111", "10000001", "11111111", "00000000" },
        { "hud",        "11100111", "10000001", "10000001", "00000000", "00000000", "10000001", "10000001", "11100111" },
    };

    /** Dessine l'icone `nom` (8 x 8) en (x, y). Nom inconnu : rien. */
    private static void icone(DrawContext ctx, String nom, int x, int y, int couleur) {
        final int k = 1;
        for (String[] ic : ICONES) {
            if (!ic[0].equals(nom)) continue;
            for (int r = 0; r < 8; r++) {
                String l = ic[r + 1];
                int c = 0;
                while (c < 8) {
                    if (l.charAt(c) != '1') { c++; continue; }
                    int d = c;
                    while (d < 8 && l.charAt(d) == '1') d++;
                    Draw.rect(ctx, x + c * k, y + r * k, (d - c) * k, k, couleur);
                    c = d;
                }
            }
            return;
        }
    }

    /* ------------------------------------------------------------------ */
    /* Menu principal : colonne centrale, carres d'icones, bande serveurs  */
    /* ------------------------------------------------------------------ */

    /** Or sombre de la Boutique : la couleur des Ory Coins, en aplat. */
    public static final int OR_FONCE = 0xFFB8832E;

    /** Bouton de la colonne : aplat sombre, icone puis libelle, centres. */
    public static void boutonMenu(DrawContext ctx, List<Zone> zones, int x, int y, int w, int h,
                                     String icone, String label, int mx, int my, Runnable action) {
        boolean survol = Draw.hover(mx, my, x, y, w, h);
        Draw.roundRect(ctx, x, y, w, h, 3, survol ? Draw.alpha(0xFF2A2A30, 235) : Draw.alpha(0xFF141417, 215));
        if (survol) Draw.outline(ctx, x, y, w, h, Draw.alpha(0xFFFFFFFF, 40));
        int tw = Draw.width(label) + (icone != null ? 13 : 0);
        int tx = x + (w - tw) / 2;
        int ty = y + (h - 8) / 2;
        if (icone != null) {
            icone(ctx, icone, tx, ty, survol ? Draw.TEXT : Draw.alpha(Draw.TEXT2, 220));
            tx += 13;
        }
        Draw.text(ctx, label, tx, ty, survol ? Draw.TEXT : Draw.TEXT2);
        if (action != null) zones.add(new Zone(x, y, w, h, action, label));
    }

    /** Le bouton accent de la colonne (Boutique) : aplat or, libelle clair. */
    public static void boutonAccent(DrawContext ctx, List<Zone> zones, int x, int y, int w, int h,
                                       String icone, String label, int mx, int my, Runnable action) {
        boolean survol = Draw.hover(mx, my, x, y, w, h);
        /* Au survol, une lueur doree deborde du bouton : la seule action
           accentuee de l'ecran se signale sans clignoter. */
        if (survol) Draw.glow(ctx, x, y, w, h, Draw.alpha(OR_FONCE, 70), 4);
        Draw.roundRect(ctx, x, y, w, h, 3, survol ? 0xFFD39A3C : OR_FONCE);
        Draw.rect(ctx, x + 3, y + h - 1, w - 6, 1, Draw.alpha(0xFF000000, 60));
        int tw = Draw.width(label) + (icone != null ? 13 : 0);
        int tx = x + (w - tw) / 2;
        int ty = y + (h - 8) / 2;
        if (icone != null) {
            icone(ctx, icone, tx, ty, 0xFFFFFFFF);
            tx += 13;
        }
        Draw.text(ctx, label, tx, ty, 0xFFFFFFFF);
        if (action != null) zones.add(new Zone(x, y, w, h, action, label));
    }

    /** Texte cliquable rouge (Quitter le jeu), souligne au survol. */
    public static void lienDanger(DrawContext ctx, List<Zone> zones, int cx, int y, String label,
                                     int mx, int my, Runnable action) {
        int w = Draw.width(label) + 16;
        int x = cx - w / 2;
        boolean survol = Draw.hover(mx, my, x, y - 4, w, 16);
        Draw.roundRect(ctx, x, y - 5, w, 18, 3, survol ? Draw.alpha(0xFF3A1416, 230) : Draw.alpha(0xFF141417, 190));
        Draw.centered(ctx, label, cx, y, survol ? 0xFFFF9A9A : 0xFFFF7070);
        if (action != null) zones.add(new Zone(x, y - 4, w, 16, action, label));
    }

    /** Carre d'icone (barre du haut). Le libelle s'affiche dessous au survol. */
    public static void carre(DrawContext ctx, List<Zone> zones, int x, int y, int t,
                                String icone, String label, int mx, int my, Runnable action) {
        boolean survol = Draw.hover(mx, my, x, y, t, t);
        Draw.roundRect(ctx, x, y, t, t, 3, survol ? Draw.alpha(0xFF2A2A30, 235) : Draw.alpha(0xFF141417, 215));
        if (survol) Draw.outline(ctx, x, y, t, t, Draw.alpha(0xFFFFFFFF, 40));
        icone(ctx, icone, x + (t - 8) / 2, y + (t - 8) / 2, survol ? Draw.TEXT : Draw.alpha(Draw.TEXT2, 220));
        if (survol && label != null) {
            int lw = Draw.width(label) + 10;
            int lx = Math.min(x + t / 2 - lw / 2, x + t - lw);
            Draw.roundRect(ctx, lx, y + t + 4, lw, 14, 2, Draw.alpha(0xFF000000, 200));
            Draw.textNoShadow(ctx, label, lx + 5, y + t + 7, Draw.TEXT);
        }
        if (action != null) zones.add(new Zone(x, y, t, t, action, label));
    }

    /** Le compte, en pastille sombre arrondie : visage puis pseudo. Rend la largeur. */
    public static int compte(DrawContext ctx, int droite, int y, int h, String pseudo) {
        String p = couper(pseudo, 110);
        int w = Draw.largeurPastilleCompte(p, false);
        int x = droite - w;
        Draw.roundRect(ctx, x, y, w, h, 3, Draw.alpha(0xFF141417, 215));
        Draw.pastilleCompte(ctx, x, y, h, p, false);
        return w;
    }

    /** Une tuile de serveur de la bande gauche : son icone (sinon son initiale), et point d'etat si connu. */
    public static void tuileServeur(DrawContext ctx, List<Zone> zones, int x, int y, int t,
                                       String nom, String adresse, int etat, int mx, int my, Runnable action) {
        boolean survol = Draw.hover(mx, my, x, y, t, t);
        int teinte = 0xFF000000 | (nom.hashCode() & 0x3F3F3F) | 0x202020;
        Draw.roundRect(ctx, x, y, t, t, 3, survol ? Draw.alpha(0xFF2A2A30, 240) : Draw.alpha(0xFF141417, 225));
        if (!dessinerIcone(fr.evergreen.mods.IconesServeurs.texture(adresse), x + 2, y + 2, t - 4)) {
            Draw.roundRect(ctx, x + 3, y + 3, t - 6, t - 6, 2, teinte);
            String ini = nom.length() > 0 ? nom.substring(0, 1).toUpperCase() : "?";
            Draw.centered(ctx, ini, x + t / 2, y + (t - 8) / 2, Draw.TEXT);
        }
        if (etat != 0) {
            Draw.rect(ctx, x + t - 6, y + t - 6, 5, 5, 0xFF000000);
            Draw.rect(ctx, x + t - 5, y + t - 5, 3, 3, etat);
        }
        if (survol) {
            int lw = Draw.width(nom) + 10;
            Draw.roundRect(ctx, x + t + 6, y + (t - 14) / 2, lw, 14, 2, Draw.alpha(0xFF000000, 210));
            Draw.textNoShadow(ctx, nom, x + t + 11, y + (t - 14) / 2 + 3, Draw.TEXT);
        }
        if (action != null) zones.add(new Zone(x, y, t, t, action, nom));
    }

    /** L'icone du serveur, en carre de cote `c`. Faux s'il n'y en a pas : la tuile garde son initiale. */
    private static boolean dessinerIcone(net.minecraft.util.Identifier tex, int x, int y, int c) {
        if (tex == null) return false;
        try {
            com.mojang.blaze3d.platform.GlStateManager.color(1f, 1f, 1f, 1f);
            com.mojang.blaze3d.platform.GlStateManager.enableBlend();
            net.minecraft.client.MinecraftClient.getInstance().getTextureManager().bindTexture(tex);
            net.minecraft.client.gui.DrawableHelper.drawTexture(x, y, 0f, 0f, c, c, (float) c, (float) c);
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    /* ------------------------------------------------------------------ */
    /* Etat d'un serveur, mesure par le launcher (StatutServeurs)          */
    /* ------------------------------------------------------------------ */

    /** Couleur du point d'etat : vert, rouge, ou 0 si rien n'est mesure. */
    public static int couleurServeur(String adresse) {
        StatutServeurs.Etat e = StatutServeurs.etat(adresse);
        if (e == null) return 0;
        return e.enLigne ? Draw.VERT : 0xFFE06060;
    }

    /**
     * Ligne d'etat : « En ligne - 1 234 / 2 000 joueurs - 45 ms », « Hors
     * ligne », ou « Mesure en cours... ». Jamais de chiffre invente.
     */
    public static void ligneServeur(DrawContext ctx, int x, int y, int w, String adresse) {
        StatutServeurs.Etat e = StatutServeurs.etat(adresse);
        String t;
        int c;
        if (e == null) {
            t = StatutServeurs.enCours() ? "Mesure en cours..." : "Etat inconnu";
            c = Draw.MUTED;
        } else if (!e.enLigne) {
            t = "Hors ligne ou injoignable";
            c = 0xFFE06060;
        } else {
            StringBuilder b = new StringBuilder("En ligne");
            if (e.joueurs >= 0) b.append("  -  ").append(e.joueurs).append(e.max > 0 ? " / " + e.max : "").append(" joueurs");
            if (e.ping >= 0) b.append("  -  ").append(e.ping).append(" ms");
            t = b.toString();
            c = Draw.VERT;
        }
        Draw.rect(ctx, x, y + 1, 6, 6, c);
        Draw.textNoShadow(ctx, couper(t, w - 12), x + 11, y, c == Draw.MUTED ? Draw.MUTED : Draw.TEXT2);
        if (e != null && e.enLigne && e.motd != null && e.motd.length() > 0) {
            Draw.textNoShadow(ctx, couper(e.motd, w), x, y + 13, Draw.MUTED);
        }
    }
}
