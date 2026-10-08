package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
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
    private static final int THIRD_PERSON_FRONT = 2;

    private boolean active = false;
    private int saved = -1;

    /* L'etat precedent de la touche, pour le mode BASCULE : sans lui, tenir
       la touche basculerait a chaque battement. Inutile en mode maintenu,
       mais tenu a jour dans les deux cas — un drapeau qui ne se met a jour
       que dans une branche est faux des qu'on change de branche. */
    private boolean enfoncee = false;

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

        final boolean down = Keyboard.isKeyDown(Keyboard.KEY_LMENU);
        final int vue = "devant".equals(opt("vue", "derriere"))
                      ? THIRD_PERSON_FRONT : THIRD_PERSON_BACK;

        if (opt("maintenir", true)) {
            /* Maintenue : on entre en la tenant, on sort en la lachant. */
            if (down && !active) {
                saved = client.options.perspective;
                client.options.perspective = vue;
                active = true;
            } else if (!down && active) {
                if (saved != -1) client.options.perspective = saved;
                saved = -1;
                active = false;
            }
            enfoncee = down;
            return;
        }

        /* Bascule : un APPUI change d'etat, et le relachement ne fait rien.
         *
         * On declenche sur le front montant. Lire la touche enfoncee sans
         * memoriser l'etat precedent basculerait vingt fois par seconde tant
         * qu'on la tient, et la vue clignoterait. */
        if (down && !enfoncee) {
            if (!active) {
                saved = client.options.perspective;
                client.options.perspective = vue;
                active = true;
            } else {
                if (saved != -1) client.options.perspective = saved;
                saved = -1;
                active = false;
            }
        }
        enfoncee = down;
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        if (!active) return;
        if (!opt("pastille", true)) return;
        /* Pastille toujours active quand elle s'affiche : ce mod ne dessine
           que pendant que la touche est tenue, donc l'etat est implicite —
           mais la teinte verte le confirme sans lire. */
        StyleHud.pastille(context, this.x, this.y, "Regard libre", true);
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.bascule("maintenir", "Touche maintenue",
                "Sinon elle bascule : un appui entre, un autre sort", true),
            Reglage.choix("vue", "Vue",
                "Derriere l'epaule, ou face au personnage",
                new String[] { "derriere", "devant" },
                new String[] { "Derriere", "Devant" },
                "derriere"),
            Reglage.bascule("pastille", "Afficher la pastille",
                "La vue change deja : la pastille le confirme", true));
    }

    @Override
    public String getModId() {
        return "freelook";
    }
}
