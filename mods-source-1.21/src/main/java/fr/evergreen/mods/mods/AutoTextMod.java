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
    /* Les textes de depart.
     *
     * Ce sont des DEFAUTS, et non la liste elle-meme : le texte de chaque
     * macro est un reglage, lu a chaque declenchement. Il etait ecrit en dur,
     * dans un champ qu'une methode `setMacro()` savait modifier — et que
     * personne n'appelait. Changer « je prends a gauche » demandait donc de
     * recompiler le mod, ce qui est exactement le defaut que le systeme de
     * reglages existe pour corriger. */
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

    /* Une macro ne porte plus son texte : seulement sa touche, son etat
       d'appui, et son RANG, qui dit quel reglage lire. Garder le texte ici en
       plus ferait deux sources dont une perimee des la premiere
       modification. */
    public static class Macro {
        public final KeyBinding key;
        public final int rang;
        public boolean wasPressed = false;

        Macro(KeyBinding key, int rang) {
            this.key = key;
            this.rang = rang;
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
        for (int i = 0; i < SLOTS; i++) {
            KeyBinding kb = KeyBindingHelper.registerKeyBinding(new KeyBinding(
                "key.evergreen.autotext." + (i + 1),
                InputUtil.Type.KEYSYM,
                GLFW.GLFW_KEY_UNKNOWN,
                fr.evergreen.mods.EverGreenKeys.CATEGORIE
            ));
            macros.add(new Macro(kb, i));
        }
    }

    /** Le texte de la macro d'un rang, tel qu'il est regle. */
    private String texteDe(int rang) {
        return opt("macro_" + (rang + 1), DEFAUTS[rang]);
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

        final String brut = texteDe(m.rang);
        if (brut == null || brut.isBlank()) {
            /* Un emplacement laisse vide n'est pas une erreur : c'est le
               moyen d'eteindre une touche. On le DIT quand meme, parce qu'une
               touche qui ne fait rien se lit comme une panne. */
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

        String text = brut.strip();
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
        /* Libelle sourd, valeur vive : dans « Macro envoyee », c'est ce
           qui a ete fait qu'on lit, le mot ne sert qu'a savoir de quoi il
           s'agit. La 1.8.9 avait recu cette forme, pas la 1.21. */
        drawPair(context, "Macro", feedback);
    }

    @Override
    public java.util.List<Reglage> reglages() {
        final java.util.List<Reglage> out = new ArrayList<>();

        out.add(Reglage.curseur("delai", "Delai entre deux envois",
            "En millisecondes. Trop court, le serveur coupe pour spam",
            300, 5000, 100, 900));

        /* Un reglage par macro.
         *
         * L'aide renvoie aux Commandes, et non a une touche nommee : sur
         * cette version les huit raccourcis sont de vrais KeyBinding, sans
         * touche assignee d'office — pour ne pas entrer en conflit avec ceux
         * que le joueur a deja. Dire « touche 3 du pave numerique » serait
         * donc faux ici, alors que c'est exact sur l'arbre 1.8.9, ou elles
         * sont fixes faute de module de liaison.
         *
         * Soixante-quatre caracteres au plus : c'est la borne de l'API locale
         * (Reglage.TEXTE_MAX). Accepter plus ici donnerait une saisie retenue
         * a l'ecran puis refusee a l'enregistrement. */
        for (int i = 0; i < SLOTS; i++) {
            out.add(Reglage.texte("macro_" + (i + 1),
                "Macro " + (i + 1),
                "Touche a assigner dans Options > Commandes > EverGreen",
                DEFAUTS[i], Reglage.TEXTE_MAX));
        }
        return out;
    }

    @Override
    public String getModId() {
        return "autotext";
    }
}
