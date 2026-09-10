package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import org.lwjgl.input.Keyboard;

/**
 * Regard libre : bascule en vue exterieure tant que la touche est maintenue.
 *
 * Touche interrogee directement (voir ZoomMod pour la raison : pas de
 * KeyBindingHelper utilisable). options.perspective est un entier ici, pas
 * une enum Perspective — 0 premiere personne, 1 troisieme personne derriere.
 */
public class FreelookMod extends HudMod {

    public static FreelookMod instance;

    private static final int THIRD_PERSON_BACK = 1;

    private boolean active = false;
    private int saved = -1;

    public FreelookMod() {
        instance = this;
        this.x = 10;
        this.y = 250;
        this.color = 0xB4D4A8;
    }

    @Override
    public void tick() {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.options == null) return;

        boolean down = Keyboard.isKeyDown(Keyboard.KEY_LMENU);

        if (down && !active) {
            saved = client.options.perspective;
            client.options.perspective = THIRD_PERSON_BACK;
            active = true;
        } else if (!down && active) {
            if (saved != -1) client.options.perspective = saved;
            saved = -1;
            active = false;
        }
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        if (!active) return;
        /* Pastille toujours active quand elle s'affiche : ce mod ne dessine
           que pendant que la touche est tenue, donc l'etat est implicite —
           mais la teinte verte le confirme sans lire. */
        StyleHud.pastille(context, this.x, this.y, "Regard libre", true);
    }

    @Override
    public String getModId() {
        return "freelook";
    }
}
