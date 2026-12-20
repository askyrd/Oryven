package fr.evergreen.mods.perf;

import java.lang.management.GarbageCollectorMXBean;
import java.lang.management.ManagementFactory;
import java.util.Arrays;
import java.util.List;

/**
 * Temps de chaque image, et ce qu'on en tire : FPS, 1 % low, 0,1 % low, pics.
 *
 * Les FPS moyens mentent : 300 FPS avec des chutes a 80 sont pires que 250 FPS stables. On garde donc
 * le temps de CHAQUE image (anneau de 2048 mesures, sans allocation) et on en deduit les creux : le
 * « 1 % low » est la moyenne des 1 % d'images les plus lentes, le « 0,1 % low » celle des 0,1 % les plus
 * lentes. Le calcul (un tri de 2048 entiers) n'a lieu que deux fois par seconde.
 *
 * Appele une fois par image par HudRenderer.renderHud, depuis le fil principal de rendu : rien ici ne
 * bloque, n'alloue ni n'ecrit sur le disque (le journal passe par un fil a part).
 */
public final class FrameStats {

    private static final int N = 2048;
    private static final long[] anneau = new long[N];
    private static final long[] tri = new long[N];
    private static int tete = 0;
    private static int nombre = 0;
    private static long derniere = 0;

    private static long fenetreDebut = 0;
    private static int imagesFenetre = 0;
    private static final long FENETRE_NS = 500_000_000L;

    /** Image plus lente que ceci ET que trois fois la moyenne = « pic ». */
    private static final long PIC_NS = 25_000_000L;

    private static volatile float fps, bas1, bas01, imageMs, pireMs, gcMs, gcParSeconde;
    private static volatile int pics;
    private static volatile long ramUtilisee, ramMax, ramPic;

    private static final List<GarbageCollectorMXBean> GC = lireGc();
    private static long gcAvant = 0;
    private static long gcAvantT = 0;

    private FrameStats() {
    }

    private static List<GarbageCollectorMXBean> lireGc() {
        try {
            return ManagementFactory.getGarbageCollectorMXBeans();
        } catch (Throwable t) {
            return null;
        }
    }

    private static long numeroImage = 0;

    /** Numero de l'image en cours (pour repartir un travail lourd sur plusieurs images). */
    public static long numero() {
        return numeroImage;
    }

    public static void image() {
        numeroImage++;
        final long now = System.nanoTime();
        if (derniere != 0) {
            final long d = now - derniere;
            if (d > 0 && d < 5_000_000_000L) {
                anneau[tete] = d;
                tete = (tete + 1) & (N - 1);
                if (nombre < N) nombre++;
                imagesFenetre++;
            }
        }
        derniere = now;
        if (fenetreDebut == 0) fenetreDebut = now;
        if (now - fenetreDebut >= FENETRE_NS) {
            try {
                calculer(now);
            } catch (Throwable ignore) {
                /* Les mesures ne doivent jamais faire tomber une image. */
            }
            ModProfiler.fenetre(imagesFenetre);
            imagesFenetre = 0;
            fenetreDebut = now;
        }
    }

    private static void calculer(long now) {
        final int n = nombre;
        if (n < 20) return;
        System.arraycopy(anneau, 0, tri, 0, n);
        Arrays.sort(tri, 0, n);
        long somme = 0;
        for (int i = 0; i < n; i++) somme += tri[i];
        final double moy = (double) somme / n;
        final int k1 = Math.max(1, n / 100);
        final int k01 = Math.max(1, n / 1000);
        long s1 = 0, s01 = 0;
        for (int i = 0; i < k1; i++) s1 += tri[n - 1 - i];
        for (int i = 0; i < k01; i++) s01 += tri[n - 1 - i];
        fps = (float) (1e9 / moy);
        bas1 = (float) (1e9 / ((double) s1 / k1));
        bas01 = (float) (1e9 / ((double) s01 / k01));
        imageMs = (float) (moy / 1e6);
        pireMs = tri[n - 1] / 1e6f;

        /* Pics de la fenetre : images tres au-dessus de la moyenne. */
        int p = 0;
        final long seuil = Math.max(PIC_NS, (long) (moy * 3));
        for (int i = n - 1; i >= 0 && tri[i] > seuil; i--) p++;
        pics = p;

        final Runtime rt = Runtime.getRuntime();
        ramMax = rt.maxMemory();
        ramUtilisee = rt.totalMemory() - rt.freeMemory();
        if (ramUtilisee > ramPic) ramPic = ramUtilisee;

        if (GC != null) {
            long total = 0;
            for (int i = 0; i < GC.size(); i++) {
                final long t = GC.get(i).getCollectionTime();
                if (t > 0) total += t;
            }
            if (gcAvantT != 0 && now > gcAvantT) {
                final long delta = total - gcAvant;
                gcMs = delta;
                gcParSeconde = (float) (delta * 1e9 / (now - gcAvantT));
            }
            gcAvant = total;
            gcAvantT = now;
        }
    }

    public static float fps() { return fps; }
    public static float bas1() { return bas1; }
    public static float bas01() { return bas01; }
    public static float imageMs() { return imageMs; }
    public static float pireMs() { return pireMs; }
    public static int pics() { return pics; }
    /** Millisecondes de ramasse-miettes par seconde, sur la derniere demi-seconde. */
    public static float gcMsParSeconde() { return gcParSeconde; }
    public static long ramUtilisee() { return ramUtilisee; }
    public static long ramMax() { return ramMax; }
    public static long ramPic() { return ramPic; }
}
