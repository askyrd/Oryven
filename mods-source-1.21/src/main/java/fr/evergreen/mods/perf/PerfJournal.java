package fr.evergreen.mods.perf;

import net.minecraft.client.MinecraftClient;

import java.io.File;
import java.io.FileWriter;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadFactory;

/**
 * Une ligne par minute dans evergreen/perf.log : FPS, creux, pics, ramasse-miettes, RAM et les mods les
 * plus lourds. C'est ce qui rend la fluidite MESURABLE apres coup, sans rester devant l'ecran.
 *
 * L'ecriture se fait sur un fil a part (daemon) : le fil de rendu ne fait que fabriquer la ligne, une
 * fois par minute. Le fichier est tronque s'il depasse 256 Ko.
 */
public final class PerfJournal {

    private static long dernier = 0;
    private static int picsMinute = 0;
    private static float pireMinute = 0;
    private static File fichier = null;
    private static boolean impossible = false;

    private static final ExecutorService FIL = Executors.newSingleThreadExecutor(new ThreadFactory() {
        public Thread newThread(Runnable r) {
            Thread t = new Thread(r, "Oryven-PerfJournal");
            t.setDaemon(true);
            t.setPriority(Thread.MIN_PRIORITY);
            return t;
        }
    });

    private PerfJournal() {
    }

    static void fenetre() {
        if (impossible) return;
        final long now = System.currentTimeMillis();
        picsMinute += FrameStats.pics() > 0 ? 1 : 0;
        if (FrameStats.pireMs() > pireMinute) pireMinute = FrameStats.pireMs();
        if (dernier == 0) { dernier = now; return; }
        if (now - dernier < 60_000L) return;
        dernier = now;
        if (FrameStats.fps() <= 0) return;

        final StringBuilder sb = new StringBuilder(256);
        sb.append(new java.text.SimpleDateFormat("HH:mm:ss").format(new java.util.Date(now)));
        sb.append(String.format(java.util.Locale.ROOT,
            " fps %.0f | 1%% %.0f | 0.1%% %.0f | image %.2f ms | pire %.1f ms | fenetres-a-pics %d | gc %.0f ms/s | ram %d/%d Mo (pic %d)",
            FrameStats.fps(), FrameStats.bas1(), FrameStats.bas01(), FrameStats.imageMs(), pireMinute, picsMinute,
            FrameStats.gcMsParSeconde(), FrameStats.ramUtilisee() >> 20, FrameStats.ramMax() >> 20, FrameStats.ramPic() >> 20));
        sb.append(" | mods:");
        final List<ModProfiler.Compteur> top = ModProfiler.classement();
        for (int i = 0; i < top.size() && i < 6; i++) {
            final ModProfiler.Compteur c = top.get(i);
            if (c.ms < 0.005f) break;
            sb.append(String.format(java.util.Locale.ROOT, " %s %.2f", c.id, c.ms));
            if (c.alerte) sb.append("!");
        }
        picsMinute = 0;
        pireMinute = 0;
        final String ligne = sb.append('\n').toString();
        FIL.execute(new Runnable() {
            public void run() {
                ecrire(ligne);
            }
        });
    }

    private static void ecrire(String ligne) {
        try {
            if (fichier == null) {
                final MinecraftClient c = MinecraftClient.getInstance();
                if (c == null || c.runDirectory == null) return;
                final File dir = new File(c.runDirectory, "evergreen");
                dir.mkdirs();
                fichier = new File(dir, "perf.log");
            }
            final boolean trop = fichier.length() > 256 * 1024;
            final FileWriter w = new FileWriter(fichier, !trop);
            try {
                w.write(ligne);
            } finally {
                w.close();
            }
        } catch (Throwable t) {
            impossible = true;
        }
    }
}
