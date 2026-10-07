package fr.evergreen.mods.mods;

import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import org.lwjgl.input.Keyboard;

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
 *
 * ------------------------------------------------------------------------
 * Portage 1.21 -> 1.8.9 : touches fixes, pas de KeyBindingHelper
 * ------------------------------------------------------------------------
 *
 * La 1.21 declarait huit KeyBinding via KeyBindingHelper.registerKeyBinding,
 * rebindables depuis Options > Commandes. fabric-key-binding-api-v1 est
 * precisement l'un des deux modules que build.gradle documente comme
 * inutilisables pour cette version (intermediary perime) — c'est pour cette
 * raison que tous les autres mods de ce projet lisent le clavier
 * directement via org.lwjgl.input.Keyboard.isKeyDown(...) plutot que par
 * KeyBinding (voir FreelookMod, ZoomMod). Meme forme ici : huit touches du
 * pave numerique, fixes, non rebindables depuis les options du jeu — la
 * seule perte reelle de ce portage, faute d'un module de liaison de touches
 * disponible pour LegacyFabric 1.8.9.
 */
public class AutoTextMod extends HudMod {

    /** Delai minimal entre deux envois, en millisecondes. */
    private static final long COOLDOWN_MS = 900;

    /** Longueur maximale acceptee par le protocole pour un message de chat. */
    private static final int MAX_CHAT_LENGTH = 256;

    /** Touches fixes, une par macro — voir le commentaire d'en-tete. */
    private static final int[] KEYS = {
        Keyboard.KEY_NUMPAD1, Keyboard.KEY_NUMPAD2, Keyboard.KEY_NUMPAD3, Keyboard.KEY_NUMPAD4,
        Keyboard.KEY_NUMPAD5, Keyboard.KEY_NUMPAD6, Keyboard.KEY_NUMPAD7, Keyboard.KEY_NUMPAD8,
    };

    /** Une macro : un texte, et de quoi eviter les doublons de declenchement. */
    private static final class Macro {
        String text;
        boolean wasPressed = false;

        Macro(String text) {
            this.text = text;
        }
    }

    private final List<Macro> macros = new ArrayList<Macro>();
    private long lastSend = 0;
    private String feedback = null;
    private long feedbackUntil = 0;

    public AutoTextMod() {
        this.x = 10;
        this.y = 430;
        this.color = 0xB4D4A8;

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
        for (String d : defaults) macros.add(new Macro(d));
    }

    /** Remplace le texte d'une macro. Utilise par la configuration. */
    public void setMacro(int slot, String text) {
        if (slot < 0 || slot >= macros.size()) return;
        macros.get(slot).text = text == null ? "" : text;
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

        for (int i = 0; i < macros.size(); i++) {
            Macro m = macros.get(i);
            boolean down = Keyboard.isKeyDown(KEYS[i]);

            // On declenche sur le front montant. Tester isKeyDown() seul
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

        if (m.text == null || m.text.trim().isEmpty()) {
            notify("Macro vide");
            return;
        }
        /* Le delai minimal entre deux macros.
        
           Chaque serveur a sa propre limite anti-spam, et neuf cents
           millisecondes la depassent sur certains : le message part,
           le serveur le mange, et rien ne dit pourquoi. */
        if (now - lastSend < opt("delai", (int) COOLDOWN_MS)) {
            notify("Trop rapide");
            return;
        }

        String text = m.text.trim();
        if (text.length() > MAX_CHAT_LENGTH) {
            text = text.substring(0, MAX_CHAT_LENGTH);
        }

        MinecraftClient client = MinecraftClient.getInstance();
        if (client.player == null || client.player.networkHandler == null) return;

        try {
            /* Un seul chemin en 1.8.9 : ClientPlayerEntity.sendChatMessage()
               prend la chaine brute, barre oblique comprise — le serveur
               distingue lui-meme commande et message. La separation
               message/commande cote client (sendChatCommand) n'arrive que
               bien plus tard, avec les commandes signees. */
            client.player.sendChatMessage(text);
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
    /* Affichage                                                           */
    /* ------------------------------------------------------------------ */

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
