package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import net.minecraft.util.math.MathHelper;
import org.lwjgl.input.Keyboard;
import org.lwjgl.input.Mouse;

/**
 * Grossissement optique, maintenu par une touche.
 *
 * Ni la touche ni la molette ne passent par une API d'enregistrement : les
 * deux modules qui la fourniraient normalement (fabric-key-binding-api-v1,
 * pour une vraie KeyBinding visible dans les options) referencent un
 * intermediary perime sur le miroir LegacyFabric et ne compilent pas contre
 * cette version (voir build.gradle). Keyboard.isKeyDown et Mouse.getDWheel,
 * interroges directement, evitent le probleme et n'ont besoin d'aucune
 * inscription prealable.
 */
public class ZoomMod extends HudMod {

    public static ZoomMod instance;

    private static final double MIN_FACTOR = 1.5;
    private static final double MAX_FACTOR = 10.0;

    private double factor = 4.0;
    private double smoothed = 1.0;

    public ZoomMod() {
        instance = this;
        this.x = 10;
        this.y = 265;
        this.color = 0xB4D4A8;
    }

    public boolean isZooming() {
        return Keyboard.isKeyDown(Keyboard.KEY_C);
    }

    public double getFactor() {
        return smoothed;
    }

    private void pollScroll() {
        if (!isZooming()) return;
        int wheel = Mouse.getDWheel();
        if (wheel == 0) return;
        factor = MathHelper.clamp((float) (factor + Math.signum(wheel) * 0.5),
                                   (float) MIN_FACTOR, (float) MAX_FACTOR);
    }

    @Override
    public void tick() {
        double target = isZooming() ? factor : 1.0;
        /* Sans adoucissement, le champ de vision saute d'un coup : c'est
           plus reactif, et beaucoup moins confortable sur une longue
           session. Les deux ont leurs partisans, d'ou le reglage plutot
           qu'un choix impose. */
        if (!opt("doux", true)) {
            smoothed = target;
            return;
        }
        smoothed += (target - smoothed) * 0.35;
        if (Math.abs(target - smoothed) < 0.01) smoothed = target;
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        pollScroll();
        if (!isZooming()) return;
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.options.hudHidden) return;
        /* Le facteur reste affiche — il change, donc il informe. Mais il
           passe par la paire : le mot « Zoom » n'a pas a etre aussi vif que
           la valeur qu'on surveille en tournant la molette. */
        drawPair(context, "Zoom", String.format("%.1fx", factor));
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.bascule("doux", "Transition douce",
                "Sans elle, le champ de vision saute d'un coup", true));
    }

    @Override
    public String getModId() {
        return "zoom";
    }
}
