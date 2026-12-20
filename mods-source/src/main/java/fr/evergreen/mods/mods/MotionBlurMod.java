package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import net.minecraft.util.math.MathHelper;

/**
 * Vignette dynamique liee a la vitesse de rotation du regard (voir la note
 * de la version 1.21 : ce n'est pas un vrai flou de mouvement, qui
 * demanderait un shader de post-traitement).
 */
public class MotionBlurMod extends HudMod {

    public static MotionBlurMod instance;

    private static final float FULL_TILT = 14.0f;
    private static final float MAX_ALPHA = 0.34f;

    private float lastYaw = Float.NaN;
    private float lastPitch = 0;
    private float intensity = 0;

    public MotionBlurMod() {
        instance = this;
    }

    @Override
    public void tick() {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.player == null) {
            intensity = 0;
            lastYaw = Float.NaN;
            return;
        }

        float yaw = client.player.yaw;
        float pitch = client.player.pitch;

        if (Float.isNaN(lastYaw)) {
            lastYaw = yaw;
            lastPitch = pitch;
            return;
        }

        float dYaw = MathHelper.wrapDegrees(yaw - lastYaw);
        float dPitch = pitch - lastPitch;
        float speed = (float) Math.sqrt(dYaw * dYaw + dPitch * dPitch);

        lastYaw = yaw;
        lastPitch = pitch;

        /* Le seuil et l'intensite etaient fixes. Le meme flou qui donne
           du poids a un demi-tour rend un combat illisible : les deux
           usages n'ont pas le meme reglage. */
        float target = MathHelper.clamp(speed / opt("seuil", (int) FULL_TILT), 0f, 1f);
        intensity += (target - intensity) * (target > intensity ? 0.55f : 0.12f);
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        /* « flou » seul : pas de vignette, le vrai flou est dessine par
           FlouMouvement (apres le monde, avant l'interface). */
        if ("flou".equals(opt("mode", "flou"))) return;
        if (intensity < 0.02f) return;

        MinecraftClient client = MinecraftClient.getInstance();
        if (client.options.hudHidden) return;

        int w = largeurVue(context);
        int h = hauteurVue(context);

        int bands = 22;
        float depth = 0.16f;

        for (int i = 0; i < bands; i++) {
            float t = (float) i / bands;
            int alpha = (int) (255 * MAX_ALPHA * (opt("force", 100) / 100f)
                          * intensity * (1 - t) * (1 - t));
            if (alpha <= 0) continue;
            int colour = (alpha << 24);

            int bw = Math.max(1, (int) (w * depth / bands));
            int bh = Math.max(1, (int) (h * depth / bands));

            context.fill(i * bw, 0, (i + 1) * bw, h, colour);
            context.fill(w - (i + 1) * bw, 0, w - i * bw, h, colour);
            context.fill(0, i * bh, w, (i + 1) * bh, colour);
            context.fill(0, h - (i + 1) * bh, w, h - i * bh, colour);
        }
    }

    /**
     * Force du VRAI flou de mouvement, 0 a 0,9 : 0 quand le mod est eteint ou
     * en mode « vignette ». Lue a chaque image par FlouMouvement.
     */
    public static float forceFlou() {
        if (!fr.evergreen.mods.ModManager.isModEnabled("motionblur")) return 0f;
        if ("vignette".equals(fr.evergreen.mods.ModManager.option("motionblur", "mode", "flou"))) return 0f;
        int pct;
        try {
            pct = Integer.parseInt(fr.evergreen.mods.ModManager.option("motionblur", "flou", "50"));
        } catch (NumberFormatException e) {
            pct = 50;
        }
        float base = Math.max(0, Math.min(100, pct)) / 100f * 0.9f;
        boolean tournant = "1".equals(fr.evergreen.mods.ModManager.option("motionblur", "tournant", "0"));
        if (tournant) {
            float i = instance == null ? 0f : instance.intensity;
            base *= Math.min(1f, i * 1.5f);
        }
        return base;
    }

    /** Le traitement s'arrete tout seul quand rien ne bouge. */
    public static boolean adaptatif() {
        return fr.evergreen.mods.ModManager.isModEnabled("motionblur")
            && !"false".equals(fr.evergreen.mods.ModManager.option("motionblur", "adaptatif", "true"));
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.choix("mode", "Effet",
                "Vrai flou de mouvement, vignette de vitesse, ou les deux",
                new String[] { "flou", "vignette", "les deux" },
                new String[] { "Flou de mouvement", "Vignette", "Les deux" }, "flou"),
            Reglage.curseur("flou", "Intensite du flou",
                "En pourcents. Plus haut, la trainee dure plus longtemps", 5, 100, 5, 50),
            Reglage.bascule("adaptatif", "Economie quand la camera est immobile",
                "Ne fait aucun traitement quand ni la vue ni le joueur ne bougent (gain de FPS, sans difference visible)", true),
            Reglage.bascule("tournant", "Seulement en tournant",
                "Le flou n'apparait que pendant les mouvements de camera rapides", false),
            Reglage.curseur("force", "Intensite de la vignette",
                "En pourcents. Au-dela de la moitie, la vignette se remarque", 10, 100, 10, 100),
            Reglage.curseur("seuil", "Vitesse de declenchement",
                "En degres par battement. Plus bas, le flou vient plus tot", 4, 40, 2, 14));
    }

    @Override
    public String getModId() {
        return "motionblur";
    }
}
