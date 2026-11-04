package fr.evergreen.mods.screen;

import fr.evergreen.mods.EverGreenKeys;
import fr.evergreen.mods.ModManager;
import net.fabricmc.fabric.api.client.keybinding.v1.KeyBindingHelper;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.option.KeyBinding;
import net.minecraft.client.util.InputUtil;

import org.lwjgl.glfw.GLFW;

/**
 * Ouvrir le menu EverGreen SANS quitter sa partie.
 *
 * ------------------------------------------------------------------------
 * Le trou que ce fichier bouche
 * ------------------------------------------------------------------------
 *
 * La 1.8.9 a deux entrees en jeu : un bouton dans le menu de pause
 * (MenuPauseMixin) et une touche (son propre RaccourciReglages). La 1.21.11
 * n'en avait AUCUNE. Ses ecrans existaient pourtant tous — mods,
 * cosmetiques, amis, disposition du HUD — mais rien ne les ouvrait pendant
 * une partie : on ne pouvait les atteindre que depuis le menu-titre,
 * c'est-a-dire en quittant d'abord.
 *
 * Le defaut ne se voit pas en lisant le code : chaque ecran est correct, et
 * c'est le CHEMIN qui manque. Il ne se voit qu'en jouant, et seulement si
 * l'on sait que l'autre version, elle, l'a.
 *
 * ------------------------------------------------------------------------
 * Une touche plutot qu'un mixin
 * ------------------------------------------------------------------------
 *
 * Reprendre le bouton de menu de pause de la 1.8.9 demanderait un mixin sur
 * GameMenuScreen. L'arbre 1.21 n'en a aucun sur un ecran, et sa chaine de
 * construction ne tourne ni dans le bac a sable qui ecrit ces lignes ni dans
 * la CI : une cible fausse ne se verrait qu'au lancement du jeu.
 *
 * KeyBindingHelper, lui, est deja employe par trois mods de cet arbre
 * (FreelookMod, AutoTextMod, CosmeticEmoteMod), donc deja compile contre les
 * vrais mappings. On emprunte le chemin verifie.
 *
 * La touche est enregistree au demarrage et apparait dans les commandes du
 * jeu, sous la categorie EverGreen : le joueur peut la changer comme
 * n'importe quelle autre.
 */
public final class RaccourciReglages {

    /** MAJ DROITE, comme en 1.8.9 : les deux versions se jouent pareil. */
    private static final int TOUCHE_DEFAUT = GLFW.GLFW_KEY_RIGHT_SHIFT;

    private static KeyBinding touche = null;

    private RaccourciReglages() {
    }

    /**
     * A appeler une fois a l'initialisation du client.
     *
     * Enregistrer une touche APRES que le jeu a lu ses commandes ne la
     * ferait apparaitre nulle part : l'appel doit rester dans le point
     * d'entree, pas dans un premier battement.
     */
    public static void enregistrer() {
        try {
            touche = KeyBindingHelper.registerKeyBinding(new KeyBinding(
                "key.evergreen.reglages",
                InputUtil.Type.KEYSYM,
                TOUCHE_DEFAUT,
                EverGreenKeys.CATEGORIE
            ));
        } catch (Throwable t) {
            /* Pas de touche, et c'est tout. Le menu reste joignable depuis
               l'ecran-titre ; echouer ici ne doit pas empecher le jeu de se
               lancer. */
            touche = null;
        }
    }

    /** A appeler a chaque battement client. */
    public static void onTick() {
        try {
            if (touche == null) return;
            if (!ModManager.isModEnabled("titlescreen")) return;

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.player == null || client.world == null) return;

            /* Un ecran est deja ouvert : on ne se superpose pas. Sans ce
               test, la touche rouvrirait le menu par-dessus lui-meme a
               chaque pression, et empilerait les parents. */
            if (client.currentScreen != null) return;

            /* wasPressed() depile UN appui et rend faux ensuite : c'est ce
               qui donne le front montant. isPressed() rouvrirait l'ecran a
               chaque battement tant que le doigt reste dessus. */
            boolean ouvrir = false;
            while (touche.wasPressed()) ouvrir = true;
            if (!ouvrir) return;

            /* Parent null : fermer rend la main au jeu. EverGreenScreen sait
               qu'il est en partie et adapte sa pile — pas de « Multijoueur »,
               pas de « SOLO », et « Quitter » devient « Retour au jeu ». */
            client.setScreen(new EverGreenScreen(null));

        } catch (Throwable t) {
            /* Ce code tourne a chaque battement : une exception qui
               remonterait ici arreterait la boucle du jeu. */
        }
    }
}
