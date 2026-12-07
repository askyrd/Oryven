package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.util.math.MathHelper;

/**
 * Assombrissement des bords lie a la vitesse de rotation du regard.
 *
 * Ce n'est PAS du flou de mouvement au sens strict. Un vrai flou accumule
 * plusieurs images dans un tampon et les melange : cela demande un shader de
 * post-traitement et un acces au tampon de rendu, hors de portee d'une
 * surcouche HUD. Le nom du mod est conserve parce qu'il figure deja dans le
 * launcher, mais l'effet reel est une vignette dynamique — celle que les jeux
 * de course emploient pour suggerer la vitesse.
 *
 * L'intensite suit la vitesse angulaire de la camera, mesuree entre deux
 * battements. Une rotation vive assombrit la peripherie, un regard immobile
 * ne produit rien.
 */
public class MotionBlurMod extends HudMod {

    public static MotionBlurMod instance;

    /** Vitesse, en degres par battement, au-dela de laquelle l'effet est plein. */
    private static final float FULL_TILT = 14.0f;

    /** Opacite maximale, volontairement basse : au-dela on ne voit plus jouer. */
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

        float yaw = client.player.getYaw();
        float pitch = client.player.getPitch();

        if (Float.isNaN(lastYaw)) {
            lastYaw = yaw;
            lastPitch = pitch;
            return;
        }

        // wrapDegrees ramene l'ecart dans [-180, 180]. Sans cela, passer de
        // 359 a 1 degre serait lu comme une rotation de 358 degres et
        // declencherait l'effet a fond sur un mouvement minuscule.
        float dYaw = MathHelper.wrapDegrees(yaw - lastYaw);
        float dPitch = pitch - lastPitch;
        float speed = (float) Math.sqrt(dYaw * dYaw + dPitch * dPitch);

        lastYaw = yaw;
        lastPitch = pitch;

        /* Le seuil et l'intensite etaient fixes. Le meme flou qui
           donne du poids a un demi-tour rend un combat illisible :
           les deux usages n'ont pas le meme reglage. */
        float target = MathHelper.clamp(speed / opt("seuil", (int) FULL_TILT), 0f, 1f);

        // Montee rapide, descente lente : l'effet doit suivre le geste sans
        // clignoter a chaque micro-correction de visee.
        intensity += (target - intensity) * (target > intensity ? 0.55f : 0.12f);
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        if (intensity < 0.02f) return;

        MinecraftClient client = MinecraftClient.getInstance();
        if (client.options.hudHidden) return;

        /* L'ecran ENTIER dans le repere du HUD, reduit par son echelle :
           sans la division, le voile ne couvrait que 70 % de l'ecran. */
        final float f = fr.evergreen.mods.ModManager.facteurEchelle();
        int w = Math.round(context.getScaledWindowWidth() / f);
        int h = Math.round(context.getScaledWindowHeight() / f);

        int bands = 22;
        float depth = 0.16f;               // part de l'ecran couverte de chaque cote

        for (int i = 0; i < bands; i++) {
            float t = (float) i / bands;
            int alpha = (int) (255 * MAX_ALPHA * (opt("force", 100) / 100f)
                          * intensity * (1 - t) * (1 - t));
            if (alpha <= 0) continue;
            int colour = (alpha << 24);    // noir, alpha variable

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
