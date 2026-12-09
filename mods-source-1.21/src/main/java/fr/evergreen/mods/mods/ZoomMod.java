package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import net.fabricmc.fabric.api.client.keybinding.v1.KeyBindingHelper;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.option.KeyBinding;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.client.util.InputUtil;
import net.minecraft.util.math.MathHelper;
import org.lwjgl.glfw.GLFW;

/**
 * Grossissement optique, maintenu par une touche.
 *
 * Touche maintenue plutot que bascule : on zoome pour lire une pancarte ou
 * reperer un joueur au loin, puis on relache. Une bascule oblige a une
 * seconde pression, souvent oubliee en pleine action, et l'on se retrouve a
 * combattre au telescope.
 *
 * La molette ajuste le facteur pendant le zoom.
 */
public class ZoomMod extends HudMod {

    public static ZoomMod instance;

    private static final double MIN_FACTOR = 1.5;
    private static final double MAX_FACTOR = 10.0;

    private KeyBinding key;
    private double factor = 4.0;
    private double smoothed = 1.0;
    /* Valeur du battement precedent : le rendu interpole entre les deux.
       Sans elle, le champ avancait par paliers de vingt par seconde, visibles
       a 144 images par seconde. */
    private double precedent = 1.0;

    public ZoomMod() {
        instance = this;
        this.x = 10;
        this.y = 265;
        this.color = 0xB4D4A8;
    }

    /** A appeler pendant l'initialisation du client, comme tout raccourci. */
    @Override
    public void registerKeys() {
        key = KeyBindingHelper.registerKeyBinding(new KeyBinding(
            "key.evergreen.zoom",
            InputUtil.Type.KEYSYM,
            GLFW.GLFW_KEY_C,
            fr.evergreen.mods.EverGreenKeys.CATEGORIE
        ));
    }

    public boolean isZooming() {
        return key != null && key.isPressed();
    }

    /**
     * Facteur reellement applique, lisse.
     *
     * Sans lissage, l'entree et la sortie de zoom sont instantanees et
     * desorientent : l'oeil perd le point qu'il suivait.
     */
    public double getFactor(float tickDelta) {
        if (tickDelta < 0f) tickDelta = 0f;
        if (tickDelta > 1f) tickDelta = 1f;
        return precedent + (smoothed - precedent) * tickDelta;
    }

    /**
     * La molette pendant le zoom. Rend vrai si elle a ete consommee — le
     * mixin annule alors le defilement, qui sinon changeait AUSSI
     * l'emplacement de la barre d'objets.
     *
     * Par CRANS d'un demi : une molette fine ou un pave tactile envoient
     * des valeurs fractionnaires ou multiples, et le facteur derivait au
     * lieu de sauter de 4,0 a 4,5.
     */
    public boolean handleScroll(double scroll) {
        if (!isEnabled() || !isZooming() || scroll == 0) return false;
        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.currentScreen != null) return false;
        factor = MathHelper.clamp(factor + Math.signum(scroll) * 0.5, MIN_FACTOR, MAX_FACTOR);
        return true;
    }

    @Override
    public void tick() {
        precedent = smoothed;
        double target = isZooming() ? factor : 1.0;
        /* Sans adoucissement, le champ de vision saute d'un coup : c'est
           plus reactif, et beaucoup moins confortable sur une longue
           session. Les deux ont leurs partisans, d'ou le reglage plutot
           qu'un choix impose. */
        if (!opt("doux", true)) {
            smoothed = target;
            precedent = target;
            return;
        }
        smoothed += (target - smoothed) * 0.5;
        if (Math.abs(target - smoothed) < 0.01) smoothed = target;
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        if (!isZooming()) return;
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.options.hudHidden) return;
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
