package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.perf.FrameStats;
import fr.evergreen.mods.perf.ModProfiler;

import java.util.List;
import java.util.Locale;

/**
 * Performance Monitor : FPS, creux (1 % / 0,1 %), temps d'image, ramasse-miettes, RAM, et surtout le
 * classement des mods par cout reel (ms par image).
 *
 * Les textes sont prepares deux fois par seconde (au rythme des mesures), pas a chaque image : le rendu
 * ne fait que relire des chaines deja pretes — « calcul, cache, rendu ».
 */
public class PerfMoniteurMod extends HudMod {

    private static final int VERT = 0x34C759, JAUNE = 0xFFD60A, ROUGE = 0xFF453A;

    private final String[] etiq = new String[24];
    private final String[] vals = new String[24];
    private final int[] cols = new int[24];
    private int n = 0;
    private long derniereMaj = 0;

    public PerfMoniteurMod() {
        this.x = 10;
        this.y = 110;
    }

    private void ligne(String e, String v, int c) {
        if (n >= etiq.length) return;
        etiq[n] = e;
        vals[n] = v;
        cols[n] = c;
        n++;
    }

    private void preparer() {
        n = 0;
        final float fps = FrameStats.fps();
        if (fps <= 0) {
            ligne("Mesure", "en cours...", this.color);
            return;
        }
        ligne("FPS", String.format(Locale.ROOT, "%.0f", fps), StyleHud.selonSeuil(fps, 120, 60));
        ligne("1% low", String.format(Locale.ROOT, "%.0f", FrameStats.bas1()), StyleHud.selonSeuil(FrameStats.bas1(), 90, 45));
        ligne("0.1% low", String.format(Locale.ROOT, "%.0f", FrameStats.bas01()), StyleHud.selonSeuil(FrameStats.bas01(), 60, 30));
        ligne("Image", String.format(Locale.ROOT, "%.1f ms (pire %.0f)", FrameStats.imageMs(), FrameStats.pireMs()),
            FrameStats.pireMs() > 50 ? ROUGE : FrameStats.pireMs() > 25 ? JAUNE : VERT);
        final float gc = FrameStats.gcMsParSeconde();
        ligne("GC", String.format(Locale.ROOT, "%.0f ms/s", gc), gc > 40 ? ROUGE : gc > 15 ? JAUNE : VERT);
        final long max = FrameStats.ramMax() >> 20, used = FrameStats.ramUtilisee() >> 20;
        ligne("RAM", String.format(Locale.ROOT, "%.1f / %.1f Go", used / 1024.0, max / 1024.0),
            max > 0 && used * 100 / max > 90 ? ROUGE : max > 0 && used * 100 / max > 75 ? JAUNE : VERT);
        if (opt("mods", true)) {
            final List<ModProfiler.Compteur> top = ModProfiler.classement();
            final int voulus = opt("nombre", 5);
            int vus = 0;
            for (int i = 0; i < top.size() && vus < voulus; i++) {
                final ModProfiler.Compteur c = top.get(i);
                if (c.ms < 0.005f) break;
                final int niv = ModProfiler.niveau(c.ms);
                ligne((c.alerte ? "\u26A0 " : "") + c.id, String.format(Locale.ROOT, "%.2f ms", c.ms),
                    niv == 2 ? ROUGE : niv == 1 ? JAUNE : VERT);
                vus++;
            }
        }
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        final long now = System.currentTimeMillis();
        if (now - derniereMaj >= 500 || n == 0) {
            derniereMaj = now;
            preparer();
        }
        int yy = this.y;
        for (int i = 0; i < n; i++) {
            yy = StyleHud.paire(context, this.x, yy, etiq[i], vals[i], cols[i]);
        }
    }

    @Override
    public int hauteur() {
        return Math.max(1, n) * StyleHud.hauteurLigne();
    }

    @Override
    public void tick() {}

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.bascule("mods", "Classement des mods",
                "Cout de chaque mod, en ms par image (vert / jaune / rouge)", true),
            Reglage.curseur("nombre", "Mods affiches",
                "Combien de mods dans le classement", 3, 10, 1, 5));
    }

    @Override
    public String getModId() {
        return "perfmonitor";
    }
}
