package fr.evergreen.mods;

import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;

/**
 * Base commune des mods d'affichage.
 *
 * Un mod n'a que trois obligations : se dessiner, se mettre a jour, et dire
 * son identifiant. Tout le reste est optionnel.
 *
 * DrawContext et RenderTickCounter viennent ici de fr.evergreen.mods.compat
 * et non de net.minecraft : ce sont des API introduites bien apres la
 * 1.8.9, reconstituees au-dessus des primitives de cette version pour que
 * les mods eux-memes n'aient presque rien a changer.
 */
public abstract class HudMod {

    protected int x = 10;
    protected int y = 10;
    protected int color = 0xE9F0EB;

    public abstract void render(DrawContext context, RenderTickCounter tickCounter);

    public abstract void tick();

    public abstract String getModId();

    /**
     * Declare les raccourcis clavier du mod.
     *
     * Appele juste apres la construction, pendant l'initialisation du client.
     * Fabric n'accepte aucun enregistrement de touche au-dela de cette phase,
     * et l'echec est silencieux : la touche n'apparait simplement jamais dans
     * les options, sans le moindre message d'erreur.
     */
    public void registerKeys() {
    }

    public void register() {
        HudRenderer.registerMod(this);
    }

    public boolean isEnabled() {
        return ModManager.isModEnabled(getModId());
    }

    protected void drawText(DrawContext context, String text, int x, int y, int color) {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.textRenderer == null) return;
        // Ombre portee active : sur une scene claire — neige, desert, ciel —
        // un texte sans ombre disparait purement et simplement.
        context.drawText(client.textRenderer, text, x, y, color, true);
    }

    protected void drawString(DrawContext context, String text) {
        drawText(context, text, this.x, this.y, this.color);
    }
}
