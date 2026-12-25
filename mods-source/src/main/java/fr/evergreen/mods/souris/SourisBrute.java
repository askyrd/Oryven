package fr.evergreen.mods.souris;

import fr.evergreen.mods.EverGreenModsEntrypoint;
import net.java.games.input.Component;
import net.java.games.input.Controller;
import net.java.games.input.Event;
import net.java.games.input.Mouse;
import net.java.games.input.RawInputEnvironmentPlugin;

import java.util.ArrayList;
import java.util.List;

/**
 * La souris telle que le capteur la decrit : Raw Input de Windows (WM_INPUT), par JInput, livre avec
 * Minecraft 1.8.9.
 *
 * ------------------------------------------------------------------------
 * Pourquoi
 * ------------------------------------------------------------------------
 *
 * En 1.8.9, LWJGL 2 ne lit pas la souris : il lit le CURSEUR et le ramene au centre. Le deplacement
 * qui arrive au jeu a donc deja subi la vitesse du pointeur et « Ameliorer la precision du pointeur » :
 * le meme geste tourne plus si on le fait vite. Lunar Client propose une option Raw Mouse Input qui
 * lit le capteur. Ici, un compte du capteur vaut toujours un compte, quels que soient les reglages
 * de Windows, qu'on ne modifie pas.
 *
 * ------------------------------------------------------------------------
 * Trois pieges de JInput
 * ------------------------------------------------------------------------
 *
 *   - sa file fait 32 rapports : a 1000 Hz, une image de plus de 32 ms perdait du mouvement ;
 *   - une souris rebranchee change d'identifiant et devient muette : il faut relancer la recherche ;
 *   - les rapports arrivent aussi dans les menus : il faut les jeter avant de reprendre la vue.
 *
 * Aucune exception ne sort d'ici : au pire, on rend la main au curseur, comme le jeu d'origine.
 */
public final class SourisBrute {

    /** Une seconde de mouvement a 8000 Hz. */
    private static final int FILE = 8192;
    private static final long ENTRE_RECHERCHES_NS = 3_000_000_000L;
    /** Chaque recherche laisse derriere elle un fil de JInput, qu'il ne sait pas arreter. */
    private static final int RECHERCHES_MAX = 20;

    private static final Mouse[] AUCUNE = new Mouse[0];

    private static volatile Mouse[] souris = AUCUNE;
    private static volatile boolean enRecherche = false;
    private static int recherches = 0;
    private static long derniereRecherche = 0;

    /** Les comptes de la derniere lecture ; y vers le haut, comme LWJGL. */
    public static int x, y;
    /** Les rapports recus pendant la derniere lecture (seulement si on les compte). */
    public static int rapports;

    private static final Event EVT = new Event();

    private SourisBrute() {
    }

    public static boolean disponible() {
        return souris.length > 0;
    }

    /** La premiere recherche, et elle seule. */
    public static void preparer() {
        if (recherches == 0) chercher();
    }

    /** Cherche les souris, hors du fil de rendu. Sans effet si une recherche est en cours ou trop recente. */
    public static void chercher() {
        final long t = System.nanoTime();
        if (enRecherche || recherches >= RECHERCHES_MAX) return;
        if (recherches > 0 && t - derniereRecherche < ENTRE_RECHERCHES_NS) return;
        enRecherche = true;
        derniereRecherche = t;
        recherches++;
        final Thread fil = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    final Mouse[] vues = enumerer();
                    souris = vues;
                    EverGreenModsEntrypoint.LOGGER.info("Souris brute : " + vues.length + " peripherique(s).");
                } catch (Throwable e) {
                    EverGreenModsEntrypoint.LOGGER.warn("Souris brute indisponible, curseur Windows garde : " + e);
                } finally {
                    enRecherche = false;
                }
            }
        }, "Oryven-Souris");
        fil.setDaemon(true);
        fil.start();
    }

    private static Mouse[] enumerer() {
        final String os = System.getProperty("os.name", "").toLowerCase(java.util.Locale.ROOT);
        if (!os.contains("win")) return AUCUNE;
        final List<Mouse> vues = new ArrayList<Mouse>();
        for (Controller c : new RawInputEnvironmentPlugin().getControllers()) {
            if (!(c instanceof Mouse)) continue;
            final Mouse m = (Mouse) c;
            if (m.getX() == null || m.getY() == null) continue;
            m.setEventQueueSize(FILE);
            vues.add(m);
        }
        return vues.toArray(AUCUNE);
    }

    /** Lit et consomme tout ce que les souris ont envoye depuis la lecture precedente. */
    public static void lire(boolean compter) {
        int sx = 0, sy = 0, n = 0;
        final Mouse[] s = souris;
        try {
            for (int i = 0; i < s.length; i++) {
                final Mouse m = s[i];
                m.poll();
                sx += Math.round(m.getX().getPollData());
                sy += Math.round(m.getY().getPollData());
                if (compter) n += compterRapports(m);
            }
        } catch (Throwable e) {
            souris = AUCUNE;
            EverGreenModsEntrypoint.LOGGER.warn("Lecture brute de la souris abandonnee : " + e);
        }
        x = sx;
        y = -sy;
        rapports = n;
    }

    /** JInput donne un evenement par axe, dans l'ordre x, y, reste : un axe qui revient ouvre un rapport. */
    private static int compterRapports(Mouse m) {
        int n = 0, dernier = 9;
        long quand = Long.MIN_VALUE;
        final Component ax = m.getX(), ay = m.getY();
        while (m.getEventQueue().getNextEvent(EVT)) {
            final Component c = EVT.getComponent();
            final int rang = c == ax ? 0 : c == ay ? 1 : 2;
            if (rang <= dernier || EVT.getNanos() != quand) n++;
            dernier = rang;
            quand = EVT.getNanos();
        }
        return n;
    }

    /** Jette ce qui attend : des mouvements faits dans un menu ne doivent pas tourner la vue. */
    public static void vider() {
        lire(true);
        x = 0;
        y = 0;
        rapports = 0;
    }
}
