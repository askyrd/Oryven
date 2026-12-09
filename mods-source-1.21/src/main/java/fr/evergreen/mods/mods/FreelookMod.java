package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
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

    /* L'etat precedent de la touche, pour le mode BASCULE : sans lui, tenir
       la touche basculerait a chaque battement. */
    private boolean enfoncee = false;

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

        /* Eteint EN vue libre, le mod ne battait plus : HudRenderer ne fait
           battre que les mods actifs. La perspective sauvegardee n'etait donc
           jamais rendue, et le joueur restait en vue exterieure sans touche
           pour en sortir. Ce battement-ci tourne meme mod eteint, et ne sert
           qu'a rendre la vue. */
        ClientTickEvents.END_CLIENT_TICK.register(client -> {
            if (active && !isEnabled()) relacher(client);
        });
    }

    /** Rend la perspective d'avant le regard libre. */
    private void relacher(MinecraftClient client) {
        if (client != null && client.options != null && saved != null) {
            client.options.setPerspective(saved);
        }
        saved = null;
        active = false;
        enfoncee = false;
    }

    @Override
    public void tick() {
        if (key == null) return;
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.options == null) return;

        final boolean down = key.isPressed();
        final Perspective vue = "devant".equals(opt("vue", "derriere"))
                              ? Perspective.THIRD_PERSON_FRONT
                              : Perspective.THIRD_PERSON_BACK;

        if (!opt("maintenir", true)) {
            /* Bascule : un APPUI change d'etat, et le relachement ne fait
               rien. On declenche sur le front montant. */
            if (down && !enfoncee) {
                if (!active) {
                    saved = client.options.getPerspective();
                    saisirRegard(client);
                    client.options.setPerspective(vue);
                    active = true;
                } else {
                    if (saved != null) client.options.setPerspective(saved);
                    saved = null;
                    active = false;
                }
            }
            enfoncee = down;
            return;
        }
        enfoncee = down;

        if (down && !active) {
            // Memoriser la perspective avant de la changer : le joueur peut
            // deja etre en vue exterieure, et le relachement doit le ramener
            // a son reglage, pas a la premiere personne d'office.
            saved = client.options.getPerspective();
                    saisirRegard(client);
            client.options.setPerspective(vue);
            active = true;
        } else if (!down && active) {
            if (saved != null) client.options.setPerspective(saved);
            saved = null;
            active = false;
        }
    }

    /* ------------------------------------------------------------------ */
    /* Le regard libre lui-meme                                            */
    /* ------------------------------------------------------------------ */
    /*
     * Changer de perspective ne suffisait pas : le catalogue promet
     * « regarder sans tourner », et la souris faisait toujours pivoter le
     * personnage. Pendant le regard libre, la souris deplace donc un angle a
     * part (camYaw, camPitch), que la camera lit a la place de celui du
     * joueur (voir RegardLibreCameraMixin) ; le joueur, lui, garde le cap
     * qu'il avait — on peut regarder derriere soi en courant droit devant.
     */
    private float camYaw, camPitch;

    private void saisirRegard(MinecraftClient client) {
        if (client.player == null) return;
        camYaw = client.player.getYaw();
        camPitch = client.player.getPitch();
    }

    /** Vrai tant que la camera suit le regard libre plutot que le joueur. */
    public static boolean regardLibre() {
        FreelookMod m = instance;
        return m != null && m.active && m.isEnabled();
    }

    public static float camYaw() { return instance == null ? 0f : instance.camYaw; }
    public static float camPitch() { return instance == null ? 0f : instance.camPitch; }

    /**
     * Prend un mouvement de souris, en degres. Rend faux si le regard libre
     * n'est pas actif : le mouvement revient alors au joueur.
     */
    public static boolean tourner(float dYaw, float dPitch) {
        if (!regardLibre()) return false;
        FreelookMod m = instance;
        m.camYaw += dYaw;
        m.camPitch = Math.max(-90f, Math.min(90f, m.camPitch + dPitch));
        return true;
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        if (!active) return;
        if (!opt("pastille", true)) return;

        /* La pastille du style commun, et non un `drawString` nu.
         *
         * Cet arbre ecrivait « Regard libre » en texte simple la ou l'arbre
         * 1.8.9 pose une pastille d'etat : le meme mod ne se presentait donc
         * pas de la meme facon d'une version a l'autre, ce qui oblige a
         * reapprendre le HUD en changeant de version. */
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
