package fr.evergreen.mods.screen;

import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.ModManager;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.screen.TitleScreen;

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
 * A la place, onTick() est appele directement depuis TitleScreenMod, un
 * HudMod ordinaire enregistre aupres de HudRenderer — le seul battement
 * disponible ici, deja eprouve par tous les autres mods de reperes/mesures.
 * Il tourne a soixante appels par seconde (le rythme du rendu HUD, via
 * HudRenderMixin) plutot que vingt (le battement logique du jeu) : sans
 * consequence pour une simple observation de l'ecran courant.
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

    private TitleScreenSwapper() {
    }

    public static void onTick() {
        if (swapping) return;
        if (failures >= MAX_FAILURES) return;
        if (!ModManager.isModEnabled("titlescreen")) return;

        try {
            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null) return;

            Screen current = client.currentScreen;

            // On ne remplace que le menu d'origine, jamais un ecran deja
            // remplace ni un sous-ecran du jeu.
            if (!(current instanceof TitleScreen)) return;

            swapping = true;
            try {
                client.setScreen(new EverGreenScreen(current));
                failures = 0;
            } finally {
                swapping = false;
            }

        } catch (Throwable t) {
            swapping = false;
            failures++;

            // Un seul message, au dernier echec : cette methode tourne a
            // soixante appels par seconde, journaliser a chaque fois
            // remplirait le fichier en quelques secondes.
            if (failures == MAX_FAILURES) {
                EverGreenModsEntrypoint.LOGGER.warn(
                    "Menu EverGreen abandonne apres " + MAX_FAILURES
                    + " echecs — le menu d'origine reste affiche.");
            }
        }
    }
}
