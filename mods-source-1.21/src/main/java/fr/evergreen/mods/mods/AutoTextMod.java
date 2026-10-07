package fr.evergreen.mods.mods;

import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import net.fabricmc.fabric.api.client.keybinding.v1.KeyBindingHelper;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.option.KeyBinding;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.client.util.InputUtil;
import org.lwjgl.glfw.GLFW;

import java.util.ArrayList;
import java.util.List;

/**
 * Macros texte : une touche envoie un message tout pret dans le chat.
 *
 * Pense pour le jeu en equipe, ou l'on repete sans cesse les memes phrases
 * ("gg", "je prends a gauche", "/spawn"). Taper au clavier pendant un
 * affrontement fait perdre le controle du personnage ; une touche ne coute
 * rien.
 *
 * Deux precautions gouvernent tout le fichier :
 *
 * 1. Les serveurs expulsent pour spam. Un delai minimal separe deux envois,
 *    et une macro identique ne peut pas partir deux fois de suite trop vite.
 *
 * 2. Le message part par le meme canal que le chat normal. Il ne contourne
 *    donc aucune verification du serveur et ne constitue pas une triche :
 *    c'est de la frappe automatisee, rien de plus.
 */
public class AutoTextMod extends HudMod {

    public static AutoTextMod instance;

    /** Delai minimal entre deux envois, en millisecondes. */
    private static final long COOLDOWN_MS = 900;

    /** Longueur maximale acceptee par le protocole pour un message de chat. */
    private static final int MAX_CHAT_LENGTH = 256;

    /** Nombre de macros exposees. Au-dela, le pave numerique ne suit plus. */
    private static final int SLOTS = 8;

    private final List<Macro> macros = new ArrayList<>();
    private long lastSend = 0;
    private String feedback = null;
    private long feedbackUntil = 0;

    public AutoTextMod() {
        instance = this;
        this.x = 10;
        this.y = 430;
        this.color = 0xB4D4A8;
    }

    /* ------------------------------------------------------------------ */
    /* Declaration des macros                                              */
    /* ------------------------------------------------------------------ */

    /**
     * Une macro : une touche, un texte, et de quoi eviter les doublons.
     */
    public static class Macro {
        public final KeyBinding key;
        public String text;
        public boolean wasPressed = false;
        public long lastFired = 0;

        Macro(KeyBinding key, String text) {
            this.key = key;
            this.text = text;
        }
    }

    /**
     * Enregistre les raccourcis.
     *
     * A appeler pendant l'initialisation du client : Fabric refuse tout
     * enregistrement de touche apres la construction de l'ecran d'options,
     * et l'echec est silencieux si l'on s'y prend trop tard.
     */
    @Override
    public void registerKeys() {
        // Par defaut : aucune touche assignee (InputUtil.UNKNOWN_KEY).
        // Assigner d'office Numpad 1-8 entrerait en conflit avec les
        // raccourcis que le joueur a deja. C'est a lui de choisir, dans
        // Options > Commandes > EverGreen.
        String[] defaults = {
            "gg",
            "bien joue",
            "je prends a gauche",
            "je prends a droite",
            "attention derriere",
            "j'ai besoin d'aide",
            "/spawn",
            "",
        };

        for (int i = 0; i < SLOTS; i++) {
            KeyBinding kb = KeyBindingHelper.registerKeyBinding(new KeyBinding(
                "key.evergreen.autotext." + (i + 1),
                InputUtil.Type.KEYSYM,
                GLFW.GLFW_KEY_UNKNOWN,
                fr.evergreen.mods.EverGreenKeys.CATEGORIE
            ));
            macros.add(new Macro(kb, defaults[i]));
        }
    }

    /** Remplace le texte d'une macro. Utilise par la configuration. */
    public void setMacro(int slot, String text) {
        if (slot < 0 || slot >= macros.size()) return;
        macros.get(slot).text = text == null ? "" : text;
    }

    public List<Macro> getMacros() {
        return macros;
    }

    /* ------------------------------------------------------------------ */
    /* Boucle                                                              */
    /* ------------------------------------------------------------------ */

    @Override
    public void tick() {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.player == null || client.getNetworkHandler() == null) return;

        // Ne rien envoyer pendant que le joueur tape : sinon la touche
        // assignee a une macro s'insere dans le message en cours de saisie.
        if (client.currentScreen != null) return;

        for (Macro m : macros) {
            boolean down = m.key.isPressed();

            // On declenche sur le front montant. Tester isPressed() seul
            // enverrait un message par tick tant que la touche est enfoncee,
            // soit vingt messages par seconde et une expulsion immediate.
            if (down && !m.wasPressed) {
                fire(m);
            }
            m.wasPressed = down;
        }
    }

    private void fire(Macro m) {
        long now = System.currentTimeMillis();

        if (m.text == null || m.text.isBlank()) {
            notify("Macro vide");
            return;
        }
        /* Chaque serveur a sa propre limite anti-spam, et neuf cents
           millisecondes la depassent sur certains : le message part,
           le serveur le mange, et rien ne dit pourquoi. */
        if (now - lastSend < opt("delai", (int) COOLDOWN_MS)) {
            notify("Trop rapide");
            return;
        }

        String text = m.text.strip();
        if (text.length() > MAX_CHAT_LENGTH) {
            text = text.substring(0, MAX_CHAT_LENGTH);
        }

        MinecraftClient client = MinecraftClient.getInstance();
        if (client.player == null || client.player.networkHandler == null) return;

        try {
            if (text.startsWith("/")) {
                // La partie commande s'envoie sans la barre oblique.
                client.player.networkHandler.sendChatCommand(text.substring(1));
            } else {
                client.player.networkHandler.sendChatMessage(text);
            }
            lastSend = now;
            m.lastFired = now;
            notify("Envoye");
        } catch (Exception e) {
            EverGreenModsEntrypoint.LOGGER.warn("Macro non envoyee", e);
            notify("Echec");
        }
    }

    private void notify(String msg) {
        feedback = msg;
        feedbackUntil = System.currentTimeMillis() + 1200;
    }

    /* ------------------------------------------------------------------ */
    /* Affichage                                                           */
    /* ------------------------------------------------------------------ */

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        if (feedback == null) return;
        if (System.currentTimeMillis() > feedbackUntil) {
            feedback = null;
            return;
        }
        drawString(context, "Macro : " + feedback);
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.curseur("delai", "Delai entre deux envois",
                "En millisecondes. Trop court, le serveur coupe pour spam",
                300, 5000, 100, 900));
    }

    @Override
    public String getModId() {
        return "autotext";
    }
}
