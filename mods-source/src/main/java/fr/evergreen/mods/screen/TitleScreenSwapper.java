package fr.evergreen.mods.screen;

import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.ModManager;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.screen.TitleScreen;
import net.minecraft.client.gui.screen.multiplayer.MultiplayerScreen;

/**
 * Remplace le menu de Minecraft par l'ecran EverGreen.
 *
 * ------------------------------------------------------------------------
 * Pourquoi pas un mixin
 * ------------------------------------------------------------------------
 *
 * Injecter dans TitleScreen serait la methode habituelle. Elle est ecartee
 * ici pour la meme raison que partout ailleurs dans ce projet : un mixin
 * qui rate sa cible empeche Minecraft de demarrer — pas seulement le mod,
 * le jeu entier.
 *
 * On observe simplement l'ecran courant a chaque battement. Des que le jeu
 * affiche son menu, on bascule sur le notre. Si cette classe echoue, le
 * menu d'origine reste affiche et tout fonctionne : c'est la difference
 * entre une fonction absente et un jeu qui ne se lance pas.
 *
 * ------------------------------------------------------------------------
 * Difference avec la version 1.21 : pas de ClientTickEvents
 * ------------------------------------------------------------------------
 *
 * La 1.21 s'accrochait a ClientTickEvents.END_CLIENT_TICK, fourni par
 * fabric-events-lifecycle-v0. Ce module n'a pas de republication utilisable
 * pour cette version (voir la note dans build.gradle et le commentaire de
 * EverGreenModsEntrypoint) : ses classes referencent un intermediary perime.
 *
 * onTick() est appele depuis deux endroits : ClientTickMixin (injecte dans
 * MinecraftClient.tick(), qui tourne des le lancement du jeu, menu-titre
 * compris) et TitleScreenMod.tick(), un HudMod ordinaire battant via
 * HudRenderer — celui-ci ne rend jamais avant d'avoir rejoint une partie
 * (voir HudRenderMixin), donc a lui seul il ratait justement le moment ou
 * remplacer TitleScreen. Garde en plus de ClientTickMixin par securite : un
 * appel de trop ici ne coute rien, `swapping` absorbe la redondance.
 *
 * ------------------------------------------------------------------------
 * Le retour au menu
 * ------------------------------------------------------------------------
 *
 * Minecraft revient a TitleScreen a chaque fois que le joueur quitte un
 * monde, ou depuis un sous-ecran. Le remplacement doit donc s'appliquer a
 * chaque fois, pas seulement au demarrage — d'ou l'observation continue
 * plutot qu'un remplacement unique.
 *
 * Le drapeau `swapping` evite une boucle : basculer declenche un nouveau
 * battement, qui verrait a son tour un ecran a remplacer si l'on ne se
 * protegeait pas.
 */
public final class TitleScreenSwapper {

    private static boolean swapping = false;

    /** Compte les echecs consecutifs, pour renoncer plutot que d'insister. */
    private static int failures = 0;
    private static final int MAX_FAILURES = 3;

    /* ------------------------------------------------------------------ */
    /* Diagnostic — temporaire, tant que le portage n'est pas confirme
       fonctionner en jeu.

       Aucune facon de rejouer un vrai lancement Minecraft dans le sandbox
       qui a ecrit ce fichier : ce journal est le seul moyen de savoir, au
       prochain test reel, LEQUEL des trois points suivants echoue plutot
       que de deviner :
        1. onTick() n'est jamais appele du tout -> ni le mixin ni le HudMod
           ne se declenchent (jar perime, mixin non applique...) ;
        2. onTick() tourne mais ne voit jamais TitleScreen -> le nom ou le
           moment observes sont faux ;
        3. onTick() voit TitleScreen mais la bascule echoue -> exception
           avalee par le catch(Throwable) ci-dessous.
       Un seul message par changement d'ecran observe, pas par appel : cette
       methode tourne a soixante appels par seconde, journaliser a chaque
       fois remplirait le fichier en quelques secondes pour ne rien dire de
       plus. A retirer une fois le portage confirme. */
    private static boolean loggedFirstCall = false;
    private static Class<?> lastObservedScreen = null;

    private TitleScreenSwapper() {
    }

    /**
     * Remplace le menu AVANT qu'il soit pose, pas apres.
     *
     * onTick() ci-dessous rattrape l'ecran une fois affiche : il tourne au
     * battement du jeu, soit jusqu'a cinquante millisecondes plus tard, et
     * plusieurs images sont rendues entre-temps. D'ou le clignotement du menu
     * vanilla au demarrage et a chaque Echap — bref, mais bien visible.
     *
     * Intercepter setScreen supprime la cause au lieu de la corriger apres
     * coup : le menu d'origine n'est jamais construit ni rendu. La cible est
     * MinecraftClient, pas TitleScreen — la regle du projet (aucun mixin sur
     * un ecran) tient toujours, et c'est la classe ou nous injectons deja.
     *
     * Rend l'ecran demande tel quel a la moindre anomalie : ce point est
     * traverse par TOUS les changements d'ecran du jeu, y compris pendant le
     * chargement. Une exception ici casserait bien plus que notre menu.
     */
    public static Screen remplacer(Screen demande) {
        try {
            if (!(demande instanceof TitleScreen)) return demande;
            if (!ModManager.isModEnabled("titlescreen")) return demande;
            return new EverGreenScreen(demande);
        } catch (Throwable t) {
            return demande;
        }
    }

    public static void onTick() {
        if (!loggedFirstCall) {
            loggedFirstCall = true;
            EverGreenModsEntrypoint.LOGGER.info(
                "[diagnostic menu] onTick() appele pour la premiere fois — "
                + "le mixin/battement est bien actif.");
        }

        if (swapping) return;
        if (failures >= MAX_FAILURES) return;
        if (!ModManager.isModEnabled("titlescreen")) return;

        try {
            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null) return;

            Screen current = client.currentScreen;

            Class<?> observed = current == null ? null : current.getClass();
            if (observed != lastObservedScreen) {
                lastObservedScreen = observed;
                EverGreenModsEntrypoint.LOGGER.info(
                    "[diagnostic menu] ecran observe : "
                    + (observed == null ? "aucun" : observed.getName()));
            }

            /* Deux ecrans d'origine sont remplaces, et deux seulement.

               Aucun risque de boucle : EverGreenScreen et
               EverGreenMultiplayerScreen etendent Screen directement, pas
               TitleScreen ni MultiplayerScreen. Un ecran deja remplace ne
               correspond donc a aucun des deux tests ci-dessous.

               Le multijoueur est observe ici en plus d'etre ouvert
               directement par le bouton du menu : Minecraft y revient aussi
               tout seul — apres une deconnexion, ou depuis l'ecran de
               connexion quand elle echoue. Ne traiter que le bouton
               laisserait reapparaitre la liste vanilla dans ces cas-la,
               c'est-a-dire exactement quand le joueur la regarde le plus
               attentivement. */
            final Screen remplacant;
            if (current instanceof TitleScreen) {
                remplacant = new EverGreenScreen(current);
            } else if (current instanceof MultiplayerScreen) {
                /* Parent : le menu EverGreen, pas l'ecran vanilla qu'on
                   vient d'ecarter — sinon « Retour » y ramenerait, et il
                   serait remplace a son tour au battement suivant. */
                remplacant = new EverGreenMultiplayerScreen(new EverGreenScreen(null));
            } else {
                return;
            }

            swapping = true;
            try {
                client.setScreen(remplacant);
                failures = 0;
            } finally {
                swapping = false;
            }

        } catch (Throwable t) {
            swapping = false;
            failures++;

            EverGreenModsEntrypoint.LOGGER.warn(
                "[diagnostic menu] echec #" + failures + " : "
                + t.getClass().getName() + " — " + t.getMessage());

            // Message recapitulatif, au dernier echec seulement : le detail
            // ci-dessus est deja sorti a chacun des trois essais.
            if (failures == MAX_FAILURES) {
                EverGreenModsEntrypoint.LOGGER.warn(
                    "Menu EverGreen abandonne apres " + MAX_FAILURES
                    + " echecs — le menu d'origine reste affiche.");
            }
        }
    }
}
