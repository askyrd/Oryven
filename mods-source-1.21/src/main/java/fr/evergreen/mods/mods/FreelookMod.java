package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import net.fabricmc.fabric.api.client.keybinding.v1.KeyBindingHelper;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.option.KeyBinding;
import net.minecraft.client.option.Perspective;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.client.util.InputUtil;
import org.lwjgl.glfw.GLFW;

/**
 * Regard libre : bascule en vue exterieure tant que la touche est maintenue.
 *
 * Permet de surveiller ses arrieres sans cesser d'avancer dans la meme
 * direction. La perspective d'origine est restauree au relachement.
 *
 * L'ancienne version basculait un booleen des que la touche d'attaque etait
 * enfoncee, et ce test tournait a chaque image : maintenir le clic faisait
 * alterner l'etat vingt fois par seconde. On declenche desormais sur le front
 * montant, avec une touche dediee.
 */
public class FreelookMod extends HudMod {

    public static FreelookMod instance;

    private KeyBinding key;
    private boolean active = false;
    private Perspective saved = null;

    public FreelookMod() {
        instance = this;
        this.x = 10;
        this.y = 250;
        this.color = 0xB4D4A8;
    }

    @Override
    public void registerKeys() {
        key = KeyBindingHelper.registerKeyBinding(new KeyBinding(
            "key.evergreen.freelook",
            InputUtil.Type.KEYSYM,
            GLFW.GLFW_KEY_LEFT_ALT,
            fr.evergreen.mods.EverGreenKeys.CATEGORIE
        ));
    }

    @Override
    public void tick() {
        if (key == null) return;
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.options == null) return;

        boolean down = key.isPressed();

        if (down && !active) {
            // Memoriser la perspective avant de la changer : le joueur peut
            // deja etre en vue exterieure, et le relachement doit le ramener
            // a son reglage, pas a la premiere personne d'office.
            saved = client.options.getPerspective();
            client.options.setPerspective(Perspective.THIRD_PERSON_BACK);
            active = true;
        } else if (!down && active) {
            if (saved != null) client.options.setPerspective(saved);
            saved = null;
            active = false;
        }
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        if (!active) return;
        drawString(context, "Regard libre");
    }

    @Override
    public String getModId() {
        return "freelook";
    }
}
