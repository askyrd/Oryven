package fr.evergreen.mods.mods;

import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import org.lwjgl.input.Keyboard;

import java.util.ArrayList;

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
 * 1. Les serveurs expulsent pour spam. Un delai minimal, reglable, separe
 *    deux envois — quels qu'ils soient.
 *
 *    Ces lignes annoncaient en plus qu'« une macro identique ne peut pas
 *    partir deux fois de suite trop vite », c'est-a-dire un second delai,
 *    propre a chaque macro. Il n'a jamais existe : le champ qui devait le
 *    porter etait ecrit a chaque envoi et relu nulle part. On a retire le
 *    champ plutot que d'inventer la regle, parce que le delai commun suffit
 *    deja a empecher le meme message de partir deux fois — et parce qu'un
 *    commentaire qui promet un garde absent est pire que pas de commentaire :
 *    on s'y fie pour conclure qu'on est protege.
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

    /* Les textes de depart.
     *
     * Ce sont des DEFAUTS, desormais, et non la liste elle-meme : le texte de
     * chaque macro est un reglage, lu a chaque declenchement. Il etait ecrit
     * en dur ici, dans un tableau qu'une methode `setMacro()` savait modifier
     * — et que personne n'appelait. Changer « je prends a gauche » demandait
     * donc de recompiler le mod, ce qui est exactement le defaut que le
     * systeme de reglages existe pour corriger. */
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

    /* L'etat d'appui de chaque touche, pour ne declencher qu'au front
       montant. C'est le SEUL etat qui reste ici : le texte, lui, vient des
       reglages, et le garder aussi en memoire ferait deux sources dont une
       perimee des la premiere modification. */
    private final boolean[] enfoncee = new boolean[KEYS.length];

    private long lastSend = 0;
    private String feedback = null;
    private long feedbackUntil = 0;

    public AutoTextMod() {
        this.x = 10;
        this.y = 430;
        this.color = 0xB4D4A8;
    }

    /** Le texte de la macro d'un emplacement, tel qu'il est regle. */
    private String texteDe(int i) {
        return opt("macro_" + (i + 1), DEFAUTS[i]);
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

        for (int i = 0; i < KEYS.length; i++) {
            boolean down = Keyboard.isKeyDown(KEYS[i]);

            // On declenche sur le front montant. Tester isKeyDown() seul
            // enverrait un message par tick tant que la touche est enfoncee,
            // soit vingt messages par seconde et une expulsion immediate.
            if (down && !enfoncee[i]) {
                fire(i);
            }
            enfoncee[i] = down;
        }
    }

    private void fire(int emplacement) {
        long now = System.currentTimeMillis();

        final String brut = texteDe(emplacement);
        if (brut == null || brut.trim().isEmpty()) {
            /* Un emplacement laisse vide n'est pas une erreur : c'est le
               moyen d'eteindre une touche. On le DIT quand meme, parce qu'une
               touche qui ne fait rien se lit comme une panne. */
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

        String text = brut.trim();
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
        final java.util.List<Reglage> out = new ArrayList<Reglage>();

        out.add(Reglage.curseur("delai", "Delai entre deux envois",
            "En millisecondes. Trop court, le serveur coupe pour spam",
            300, 5000, 100, 900));

        /* Un reglage par macro, et chacun NOMME SA TOUCHE.
         *
         * Les huit touches sont fixes et non rebindables — faute d'un module
         * de liaison de touches pour LegacyFabric, voir l'en-tete. Rien ne
         * les annoncait : le joueur devait les deviner, ou lire le code. Une
         * fonction qu'on ne peut pas decouvrir n'existe qu'a moitie.
         *
         * Soixante-quatre caracteres au plus : c'est la borne de l'API locale
         * (Reglage.TEXTE_MAX), et un message de chat en accepte bien
         * davantage. Accepter plus ici donnerait une saisie retenue a l'ecran
         * puis refusee a l'enregistrement. */
        for (int i = 0; i < DEFAUTS.length; i++) {
            out.add(Reglage.texte("macro_" + (i + 1),
                "Macro " + (i + 1),
                "Touche " + (i + 1) + " du pave numerique",
                DEFAUTS[i], Reglage.TEXTE_MAX));
        }
        return out;
    }

    @Override
    public String getModId() {
        return "autotext";
    }
}
