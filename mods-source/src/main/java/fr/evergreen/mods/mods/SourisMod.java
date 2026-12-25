package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import fr.evergreen.mods.perf.FrameStats;
import fr.evergreen.mods.souris.MesureSouris;
import fr.evergreen.mods.souris.SourisBrute;
import fr.evergreen.mods.souris.SuiviSouris;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.MouseInput;

import java.util.List;
import java.util.Locale;

/**
 * Souris : d'ou vient le mouvement qui tourne la vue, et de quoi le verifier.
 *
 *   Lunar-compatible   le capteur lui-meme (Raw Input), sans l'acceleration de Windows
 *   Vanilla Minecraft  le curseur de Windows, comme la 1.8.9 d'origine
 *
 * La formule du jeu n'est pas touchee : ni facteur, ni lissage, ni sensibilite changee. Seule change
 * la SOURCE des deux entiers que MouseInput.updateMouse() rend au jeu (voir SourisMixin).
 *
 * Mod eteint : exactement le comportement vanilla.
 */
public class SourisMod extends HudMod {

    private static final int VERT = 0x34C759, JAUNE = 0xFFD60A;

    /* Relus vingt fois par seconde, pas a chaque image (voir tick). */
    private static boolean lunar = false, calibre = false;

    private static final SuiviSouris suivi = new SuiviSouris();
    private static final MesureSouris mesure = new MesureSouris();
    /** Rien n'a ete lu depuis un moment : ce qui attend est a jeter, pas a jouer. */
    private static boolean aPurger = true;

    private final String[] etiq = new String[12];
    private final String[] vals = new String[12];
    private final int[] cols = new int[12];
    private int n = 0;
    private long derniereMaj = 0;

    public SourisMod() {
        this.x = 10;
        this.y = 120;
    }

    private boolean calibration() {
        return opt("calibration", false);
    }

    /* ------------------------------------------------------------------ */
    /* Appele par SourisMixin                                              */
    /* ------------------------------------------------------------------ */

    /** La vue vient d'etre reprise : le mouvement fait dans le menu est oublie. */
    public static void capture() {
        aPurger = true;
        suivi.raz();
    }

    /**
     * Le jeu vient de lire le curseur (LWJGL a donc bien vide sa propre file).
     * On remplace ses deux entiers par ceux du capteur, ou on les laisse.
     */
    public static void apresLecture(MouseInput souris) {
        if (!lunar && !calibre) {
            aPurger = true;
            return;
        }
        if (!SourisBrute.disponible()) SourisBrute.chercher();
        if (aPurger) {
            SourisBrute.vider();
            aPurger = false;
        } else {
            SourisBrute.lire(calibre);
        }
        final int cx = souris.x, cy = souris.y;
        final int bx = SourisBrute.x, by = SourisBrute.y;
        final long t = System.nanoTime();
        if (lunar) {
            /* Muette alors que le curseur bouge : rebranchee, sans doute. */
            if (suivi.image(SourisBrute.disponible(), bx, by, cx, cy, t)) SourisBrute.chercher();
            souris.x = suivi.x;
            souris.y = suivi.y;
        }
        if (calibre) {
            final MinecraftClient client = MinecraftClient.getInstance();
            if (client.player != null) {
                mesure.image(souris.x, souris.y, bx, by, cx, cy, client.player.yaw, t);
                mesure.cadence(SourisBrute.rapports, t);
            }
        }
    }

    /* ------------------------------------------------------------------ */
    /* Outil de calibration                                                */
    /* ------------------------------------------------------------------ */

    private void ligne(String e, String v, int c) {
        if (n >= etiq.length) return;
        etiq[n] = e;
        vals[n] = v;
        cols[n] = c;
        n++;
    }

    private static String f(String format, Object... valeurs) {
        return String.format(Locale.ROOT, format, valeurs);
    }

    private void preparer(MinecraftClient client) {
        n = 0;
        final float s = client.options.sensitivity;
        ligne("Sensibilite", f("%d%% (%s)", (int) (s * 200.0F), Float.toString(s)), this.color);
        ligne("Rotation", f("%.4f deg par compte", MesureSouris.degresParCompte(s)), this.color);

        if (!lunar) ligne("Lecture", "curseur Windows (Vanilla)", JAUNE);
        else if (suivi.enRepli() || !SourisBrute.disponible()) ligne("Lecture", "curseur Windows (Raw Input muet)", JAUNE);
        else ligne("Lecture", "Raw Input", VERT);

        final double hz = mesure.hz();
        ligne("Polling", hz <= 0 ? "bouge la souris" : f("env. %.0f Hz", hz), this.color);

        final int cm = opt("distance", 10);
        final int dpi = SourisBrute.disponible() ? mesure.dpi(cm) : 0;
        ligne("DPI", dpi <= 0 ? "fais " + cm + " cm a l'horizontale" : f("env. %d (geste de %d cm)", dpi, cm), this.color);

        final double r = mesure.rapportCurseur();
        ligne("Curseur / capteur", r <= 0 ? "bouge la souris" : f("x%.2f", r),
            r > 0 && Math.abs(r - 1) > 0.05 ? JAUNE : this.color);

        ligne("FOV", f("%.0f, dynamique : %s", client.options.fov, fovDynamique(client)), this.color);
        final int max = client.options.maxFramerate;
        ligne("V-Sync", (client.options.vsync ? "oui" : "non") + ", FPS max " + (max >= 260 ? "illimite" : String.valueOf(max)),
            client.options.vsync ? JAUNE : this.color);
        ligne("FPS", f("%.0f, image %.1f ms (pire %.0f)", FrameStats.fps(), FrameStats.imageMs(), FrameStats.pireMs()), this.color);
        final int c = mesure.comptes();
        ligne("Geste", f("%d comptes, %.2f deg", c, mesure.angle()), VERT);
        ligne("Attendu", f("%.2f deg", c * MesureSouris.degresParCompte(s)), this.color);
    }

    /** OptiFine ajoute ce reglage a GameOptions ; sans lui, le FOV du jeu est toujours dynamique. */
    private static String fovDynamique(MinecraftClient client) {
        try {
            return client.options.getClass().getField("ofDynamicFov").getBoolean(client.options) ? "oui" : "non";
        } catch (Throwable absent) {
            return "oui";
        }
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        if (!calibration()) {
            n = 0;
            return;
        }
        final long now = System.currentTimeMillis();
        if (now - derniereMaj >= 200 || n == 0) {
            derniereMaj = now;
            preparer(MinecraftClient.getInstance());
        }
        int yy = this.y;
        for (int i = 0; i < n; i++) {
            yy = StyleHud.paire(context, this.x, yy, etiq[i], vals[i], cols[i]);
        }
    }

    /** Rien a placer ni a teinter tant que l'outil est ferme. */
    @Override
    public boolean dessine() {
        return calibration();
    }

    @Override
    public int hauteur() {
        return Math.max(1, n) * StyleHud.hauteurLigne();
    }

    @Override
    public int largeur() {
        return 190;
    }

    @Override
    public void tick() {
        lunar = "lunar".equals(opt("mode", "lunar"));
        calibre = calibration();
        /* Des le menu : charger JInput au premier coup de souris figerait une image. */
        if (lunar || calibre) SourisBrute.preparer();
    }

    @Override
    public void tickEteint() {
        lunar = false;
        calibre = false;
    }

    @Override
    public List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.choix("mode", "Sensibilite souris",
                "Lunar : lit le capteur (Raw Input), sans acceleration Windows. Tablette ou bureau a distance : Vanilla",
                new String[] { "lunar", "vanilla" },
                new String[] { "Lunar-compatible", "Vanilla Minecraft" }, "lunar"),
            Reglage.bascule("calibration", "Outil de calibration",
                "Affiche la lecture, le polling, le DPI, le FOV, les FPS et l'angle du dernier geste", false),
            Reglage.choix("distance", "Distance du test",
                "La distance que tu fais sur le tapis, pour deduire le DPI",
                new String[] { "1", "5", "10", "20" },
                new String[] { "1 cm", "5 cm", "10 cm", "20 cm" }, "10"));
    }

    @Override
    public String getModId() {
        return "souris";
    }
}
