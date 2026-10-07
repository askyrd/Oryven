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
        if (intensity < 0.02f) return;

        MinecraftClient client = MinecraftClient.getInstance();
        if (client.options.hudHidden) return;

        int w = context.getScaledWindowWidth();
        int h = context.getScaledWindowHeight();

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

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.curseur("force", "Intensite",
                "En pourcents. Au-dela de la moitie, le flou se remarque", 10, 100, 10, 100),
            Reglage.curseur("seuil", "Vitesse de declenchement",
                "En degres par battement. Plus bas, le flou vient plus tot", 4, 40, 2, 14));
    }

    @Override
    public String getModId() {
        return "motionblur";
    }
}
