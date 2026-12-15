package fr.evergreen.mods.mods;

import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.Touches;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.input.KeyInput;
import net.minecraft.client.option.KeyBinding;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.client.util.InputUtil;
import net.minecraft.text.Text;

import java.util.ArrayList;

/**
 * Macros texte : une touche envoie un message tout pret dans le chat.
 *
 * Pense pour le jeu en equipe, ou l'on repete sans cesse les memes phrases
 * ("gg", "je prends a gauche", "/spawn"). Le message part par le meme canal
 * que le chat normal : il ne contourne aucune verification du serveur, et un
 * delai minimal, reglable, separe deux envois pour ne pas etre expulse pour
 * spam.
 *
 * ------------------------------------------------------------------------
 * Une touche LIBRE par macro (1.27)
 * ------------------------------------------------------------------------
 *
 * La 1.21 passait par huit KeyBinding a regler dans Options > Commandes,
 * loin du texte de la macro, et sans rien qui signale un doublon. Chaque macro porte desormais son
 * reglage TOUCHE (« touche_N »), capture dans l'ecran des mods : la
 * prochaine touche enfoncee, Alt compris. La valeur est un NOM commun aux
 * deux versions (voir Touches), parce que config.json est partage et que
 * LWJGL 2 et GLFW ne numerotent pas les touches pareil.
 *
 * Les conflits sont DITS, pas interdits : deux macros sur la meme touche,
 * ou une macro sur une touche du jeu (avancer, inventaire...). L'ecran les
 * montre en ambre a la place de l'aide ; refuser la touche empecherait un
 * choix delibere, comme Alt sur un serveur ou Alt ne sert a rien.
 */
public class AutoTextMod extends HudMod {

    public static AutoTextMod instance;

    /** Delai minimal entre deux envois, en millisecondes. */
    private static final long COOLDOWN_MS = 900;

    /** Longueur maximale acceptee par le protocole pour un message de chat. */
    private static final int MAX_CHAT_LENGTH = 256;

    private static final int SLOTS = 8;

    private static final String[] DEFAUTS = {
        "gg",
        "bien joue",
        "je prends a gauche",
        "je prends a droite",
        "attention derriere",
        "j'ai besoin d'aide",
        "/spawn",
        "",
    };

    /* Les touches par defaut : le pave numerique, comme avant en 1.8.9. Un
       joueur qui n'a jamais touche aux macros garde exactement ses touches. */
    private static final String[] TOUCHES_DEFAUT = {
        "KP_1", "KP_2", "KP_3", "KP_4", "KP_5", "KP_6", "KP_7", "KP_8",
    };

    private final boolean[] enfoncee = new boolean[SLOTS];
    private long lastSend = 0;
    private String feedback = null;
    private long feedbackUntil = 0;

    public AutoTextMod() {
        instance = this;
        this.x = 10;
        this.y = 430;
        this.color = 0xB4D4A8;
    }

    private String texteDe(int i) {
        return opt("macro_" + (i + 1), DEFAUTS[i]);
    }

    /** Le nom commun de la touche de la macro i (0..7), ou "" si aucune. */
    private String nomTouche(int i) {
        return Touches.nomDe(opt("touche_" + (i + 1), TOUCHES_DEFAUT[i]));
    }

    /** Le code natif de la touche de la macro i, ou -1 si aucune. */
    private int codeTouche(int i) {
        return Touches.code(nomTouche(i));
    }

    @Override
    public void tick() {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.player == null || client.getNetworkHandler() == null) {
            java.util.Arrays.fill(enfoncee, false);
            return;
        }
        /* Pas pendant qu'un ecran est ouvert : taper « 1 » dans le chat ne
           doit pas envoyer la macro 1. Et l'etat est oublie, pour qu'une
           touche encore tenue a la fermeture ne parte pas a la reouverture. */
        if (client.currentScreen != null) {
            java.util.Arrays.fill(enfoncee, false);
            return;
        }

        for (int i = 0; i < SLOTS; i++) {
            final int code = codeTouche(i);
            final boolean down = code >= 0 && enfoncee(client, code);
            if (down && !enfoncee[i]) {
                fire(i);
            }
            enfoncee[i] = down;
        }
    }

    private static boolean enfoncee(MinecraftClient client, int code) {
        try {
            return InputUtil.isKeyPressed(client.getWindow(), code);
        } catch (Throwable t) {
            return false;
        }
    }

    private void fire(int emplacement) {
        long now = System.currentTimeMillis();
        final String brut = texteDe(emplacement);
        if (brut == null || brut.trim().isEmpty()) {
            /* Un emplacement vide est une valeur legitime. On le DIT quand
               meme : une touche qui ne fait rien se lit comme une panne. */
            notify("Macro vide");
            return;
        }
        if (now - lastSend < opt("delai", (int) COOLDOWN_MS)) {
            notify("Trop rapide");
            return;
        }

        String text = brut.trim();
        if (text.length() > MAX_CHAT_LENGTH) {
            text = text.substring(0, MAX_CHAT_LENGTH);
        }

        MinecraftClient client = MinecraftClient.getInstance();
        if (client.player == null || client.player.networkHandler == null) return;

        try {
            if (text.startsWith("/")) {
                client.player.networkHandler.sendChatCommand(text.substring(1));
            } else {
                client.player.networkHandler.sendChatMessage(text);
            }
            lastSend = now;
            notify("Envoye");
        } catch (Exception e) {
            EverGreenModsEntrypoint.LOGGER.warn("Macro non envoyee : " + e);
            notify("Echec");
        }
    }

    private void notify(String msg) {
        feedback = msg;
        feedbackUntil = System.currentTimeMillis() + 1200;
    }

    /* ------------------------------------------------------------------ */
    /* Conflits                                                            */
    /* ------------------------------------------------------------------ */

    /**
     * Le conflit de la touche « touche_N », ou null.
     *
     * D'abord les autres macros (la plus proche gagne : la premiere trouvee),
     * puis les touches du jeu. Une macro sans texte compte quand meme : sa
     * touche est prise, et l'oublier ferait croire la place libre.
     */
    @Override
    public String avertissement(String cle) {
        if (cle == null || !cle.startsWith("touche_")) return null;
        final int i;
        try {
            i = Integer.parseInt(cle.substring("touche_".length())) - 1;
        } catch (NumberFormatException e) {
            return null;
        }
        if (i < 0 || i >= SLOTS) return null;
        final String nom = nomTouche(i);
        if (nom.length() == 0 || !Touches.connue(nom)) return null;

        for (int j = 0; j < SLOTS; j++) {
            if (j != i && nom.equals(nomTouche(j))) {
                return "Conflit : meme touche que la macro " + (j + 1);
            }
        }

        final String jeu = toucheDuJeu(Touches.code(nom));
        return jeu == null ? null : "Conflit avec la touche du jeu « " + jeu + " »";
    }

    /** Le nom de l'action du jeu liee a ce code, ou null. */
    private static String toucheDuJeu(int code) {
        if (code < 0) return null;
        try {
            final MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.options == null || client.options.allKeys == null) {
                return null;
            }
            final KeyInput entree = new KeyInput(code, 0, 0);
            for (KeyBinding kb : client.options.allKeys) {
                if (kb != null && !kb.isUnbound() && kb.matchesKey(entree)) {
                    return Text.translatable(kb.getId()).getString();
                }
            }
        } catch (Throwable ignore) {
        }
        return null;
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        if (feedback == null) return;
        if (System.currentTimeMillis() > feedbackUntil) {
            feedback = null;
            return;
        }
        drawPair(context, "Macro", feedback);
    }

    @Override
    public java.util.List<Reglage> reglages() {
        final java.util.List<Reglage> out = new ArrayList<Reglage>();
        out.add(Reglage.curseur("delai", "Delai entre deux envois",
            "En millisecondes. Trop court, le serveur coupe pour spam",
            300, 5000, 100, 900));
        /* Chaque TEXTE est suivi de sa TOUCHE : l'ecran les dessine sur la
           meme ligne. Seize lignes separees ne tiendraient pas. */
        for (int i = 0; i < SLOTS; i++) {
            out.add(Reglage.texte("macro_" + (i + 1),
                "Macro " + (i + 1),
                "Clic sur la touche pour la changer",
                DEFAUTS[i], Reglage.TEXTE_MAX));
            out.add(Reglage.touche("touche_" + (i + 1),
                "Touche de la macro " + (i + 1),
                "La prochaine touche enfoncee, Alt compris",
                TOUCHES_DEFAUT[i]));
        }
        return out;
    }

    @Override
    public String getModId() {
        return "autotext";
    }
}
