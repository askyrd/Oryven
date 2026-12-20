package fr.evergreen.mods.perf;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Combien de temps chaque mod prend, par image.
 *
 * Chaque mod a un compteur (nanosecondes cumulees). A la fin de chaque demi-seconde, FrameStats appelle
 * fenetre() : le cumul est divise par le nombre d'images de la fenetre — c'est le cout MOYEN PAR IMAGE,
 * celui qui se retranche vraiment du budget (3,3 ms a 300 FPS) — puis lisse. Un mod qui ne tourne que
 * rarement mais lourdement apparait donc a son vrai poids moyen, et un mod eteint a zero.
 *
 * Deux usages : le HUD « Performance Monitor » (classement + couleur) et le journal evergreen/perf.log.
 *
 * Aucune allocation par image : les compteurs sont crees une fois par mod.
 */
public final class ModProfiler {

    /** Seuils de couleur, en ms par image : sous VERT c'est negligeable, au-dessus de ROUGE c'est un probleme. */
    public static final float VERT = 0.30f;
    public static final float ROUGE = 1.00f;

    /** Fenetres consecutives au-dessus de ROUGE avant l'alerte (10 x 0,5 s = 5 s). */
    private static final int FENETRES_ALERTE = 10;

    public static final class Compteur {
        public final String id;
        long cumul;
        public volatile float ms;
        public volatile float pic;
        int tropLong;
        public volatile boolean alerte;
        Compteur(String id) { this.id = id; }
    }

    private static final Map<String, Compteur> TABLE = new HashMap<String, Compteur>();
    private static final List<Compteur> LISTE = new ArrayList<Compteur>();

    private ModProfiler() {
    }

    private static Compteur compteur(String id) {
        Compteur c = TABLE.get(id);
        if (c == null) {
            synchronized (TABLE) {
                c = TABLE.get(id);
                if (c == null) {
                    c = new Compteur(id);
                    TABLE.put(id, c);
                    LISTE.add(c);
                }
            }
        }
        return c;
    }

    /** Depart d'un chrono : a rendre a fin(). */
    public static long debut() {
        return System.nanoTime();
    }

    public static void fin(Compteur c, long debut) {
        c.cumul += System.nanoTime() - debut;
    }

    public static void fin(String id, long debut) {
        compteur(id).cumul += System.nanoTime() - debut;
    }

    /** Appelee par FrameStats a la fin de chaque demi-seconde. */
    static void fenetre(int images) {
        if (images <= 0) return;
        for (int i = 0; i < LISTE.size(); i++) {
            final Compteur c = LISTE.get(i);
            final float inst = (float) (c.cumul / 1e6 / images);
            c.cumul = 0;
            c.ms = c.ms == 0 ? inst : c.ms * 0.6f + inst * 0.4f;
            if (inst > c.pic) c.pic = inst;
            if (c.ms >= ROUGE) {
                if (++c.tropLong >= FENETRES_ALERTE) c.alerte = true;
            } else {
                c.tropLong = 0;
                c.alerte = false;
            }
        }
        PerfJournal.fenetre();
    }

    /** Les compteurs, tries du plus lourd au plus leger (copie ; pour l'affichage ou le journal). */
    public static List<Compteur> classement() {
        final List<Compteur> l;
        synchronized (TABLE) {
            l = new ArrayList<Compteur>(LISTE);
        }
        java.util.Collections.sort(l, new java.util.Comparator<Compteur>() {
            public int compare(Compteur a, Compteur b) {
                return Float.compare(b.ms, a.ms);
            }
        });
        return l;
    }

    /** 0 = vert, 1 = jaune, 2 = rouge. */
    public static int niveau(float ms) {
        return ms >= ROUGE ? 2 : ms >= VERT ? 1 : 0;
    }
}
