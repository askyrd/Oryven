package fr.evergreen.mods;

import net.fabricmc.fabric.api.client.screen.v1.ScreenEvents;
import net.fabricmc.fabric.api.client.screen.v1.Screens;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.screen.TitleScreen;
import net.minecraft.client.gui.widget.ClickableWidget;

import java.util.List;

/**
 * Habillage EverGreen du menu principal de Minecraft.
 *
 * ------------------------------------------------------------------------
 * Pourquoi aucun mixin ici, alors que c'est la methode habituelle
 * ------------------------------------------------------------------------
 *
 * Remplacer l'ecran-titre se fait classiquement par un mixin sur
 * TitleScreen. Ce fichier ne le fait pas, et c'est deliberate.
 *
 * Un mixin s'accroche a une signature de methode precise dans le bytecode.
 * S'il rate sa cible — changement de version, autre mod qui a modifie la
 * meme classe avant nous — le chargement echoue et **Minecraft refuse de
 * demarrer**. Pas seulement notre surcouche : le jeu entier. Pour une
 * fonction purement decorative, ce risque est disproportionne.
 *
 * ScreenEvents est un evenement officiel de l'API Fabric, maintenu d'une
 * version a l'autre. S'il change ou disparait, notre code ne s'execute pas
 * et le joueur voit le menu vanilla — degradation silencieuse, jeu intact.
 *
 * Consequence assumee : on habille l'ecran existant au lieu de le
 * remplacer. Les boutons restent ceux de Minecraft, avec leur logique
 * d'origine. On repositionne, on redessine le fond, on ajoute la marque.
 * C'est moins radical qu'un ecran entierement reconstruit, mais cela ne
 * casse aucun autre mod qui toucherait au meme ecran, et rien ne peut
 * empecher le jeu de se lancer.
 */
public final class EverGreenTitleScreen {

    /* Palette du launcher, en ARGB. Les memes valeurs que style.css, pour
       que le menu en jeu et le launcher se lisent comme un seul produit. */
    private static final int BARK    = 0xFF101614;
    private static final int NEEDLE  = 0xFF18211E;
    private static final int LICHEN  = 0xFFB4D4A8;
    private static final int EMBER   = 0xFFE89A5E;
    private static final int FROST   = 0xFFE9F0EB;
    private static final int MUTE    = 0xFF9CAEA7;
    private static final int RULE    = 0xFF3A4B44;

    /** Largeur imposee aux boutons, pour une colonne reguliere. */
    private static final int BUTTON_WIDTH = 220;

    private EverGreenTitleScreen() {
    }

    /**
     * Pose les ecouteurs. Appele une fois a l'initialisation du client.
     */
    public static void register() {
        try {
            ScreenEvents.AFTER_INIT.register((client, screen, w, h) -> {
                if (!(screen instanceof TitleScreen)) return;
                if (!ModManager.isModEnabled("titlescreen")) return;

                try {
                    restyle(screen, w, h);
                } catch (Exception e) {
                    // Un echec ici laisse l'ecran vanilla en place, ce qui est
                    // parfaitement jouable. On journalise une fois et on
                    // continue plutot que de laisser remonter l'exception
                    // dans la construction de l'ecran.
                    EverGreenModsEntrypoint.LOGGER.warn(
                        "Habillage du menu non applique — menu d'origine conserve.", e);
                    return;
                }

                ScreenEvents.beforeRender(screen).register(
                    (scr, context, mouseX, mouseY, delta) -> {
                        try {
                            drawBackdrop(context, scr);
                        } catch (Exception ignored) {
                            // Le rendu tourne a chaque image : journaliser ici
                            // remplirait le fichier de log en quelques secondes.
                        }
                    });
            });

            EverGreenModsEntrypoint.LOGGER.info("Habillage du menu principal actif.");

        } catch (Throwable t) {
            // Throwable et non Exception : une API absente leve
            // NoClassDefFoundError, qui n'est pas une Exception.
            EverGreenModsEntrypoint.LOGGER.warn(
                "ScreenEvents indisponible — menu d'origine conserve.", t);
        }
    }

    /* ------------------------------------------------------------------ */
    /* Mise en page                                                        */
    /* ------------------------------------------------------------------ */

    /**
     * Repositionne les boutons en une colonne reguliere, alignee a gauche.
     *
     * Le menu vanilla centre ses boutons ; le launcher, lui, aligne tout sur
     * un rail a gauche. Reprendre cet alignement est ce qui fait le plus pour
     * que les deux se lisent comme un meme produit — davantage que la
     * couleur, qu'on ne peut de toute facon pas changer sur les boutons
     * vanilla sans les redessiner entierement.
     */
    private static void restyle(Screen screen, int width, int height) {
        List<ClickableWidget> buttons = Screens.getButtons(screen);
        if (buttons == null || buttons.isEmpty()) return;

        final int left = Math.max(24, width / 12);
        final int spacing = 24;

        // On ne touche qu'aux boutons visibles et de taille standard. Les
        // petites icones (accessibilite, langue) gardent leur place : les
        // deplacer dans la colonne casserait leur alignement en bas d'ecran.
        int visibleIndex = 0;
        for (ClickableWidget b : buttons) {
            if (b == null || !b.visible) continue;
            if (b.getWidth() < 100) continue;   // icone, pas un bouton de menu

            b.setX(left);
            b.setY(height / 2 - 40 + visibleIndex * spacing);
            b.setWidth(BUTTON_WIDTH);
            visibleIndex++;
        }
    }

    /* ------------------------------------------------------------------ */
    /* Fond                                                                */
    /* ------------------------------------------------------------------ */

    /**
     * Dessine le fond EverGreen sous les boutons.
     *
     * Un degrade plutot qu'une image : embarquer la photo de fond du
     * launcher ajouterait plusieurs megaoctets au jar du mod pour un ecran
     * que le joueur traverse en trois secondes. Le degrade reprend les
     * memes teintes et suffit a la reconnaissance.
     *
     * Le dessin a lieu AVANT le rendu de l'ecran, donc sous les boutons —
     * s'il avait lieu apres, il les recouvrirait.
     */
    private static void drawBackdrop(DrawContext context, Screen screen) {
        final int w = context.getScaledWindowWidth();
        final int h = context.getScaledWindowHeight();

        // Fond : sombre en haut, legerement plus chaud vers le bas, comme
        // l'horizon de la photo du launcher.
        context.fillGradient(0, 0, w, h, BARK, NEEDLE);

        // Rail vertical a gauche, signature visuelle du launcher.
        final int railWidth = 3;
        context.fill(0, 0, railWidth, h, LICHEN);

        // Filet horizontal sous la zone de titre.
        final int titleY = h / 2 - 74;
        context.fill(0, titleY, w, titleY + 1, RULE);

        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.textRenderer == null) return;

        final int left = Math.max(24, w / 12);

        // Marque, en capitales — la typographie du launcher est condensee et
        // en capitales ; on ne dispose pas de cette police en jeu, mais les
        // capitales suffisent a rappeler le rythme.
        context.drawText(client.textRenderer, "EVERGREEN", left, titleY - 26, FROST, true);
        context.drawText(client.textRenderer, "CLIENT", left, titleY - 14, LICHEN, true);

        // Braise reservee a l'accent, comme dans le launcher ou elle ne sert
        // qu'au bouton de lancement.
        context.fill(left, titleY - 4, left + 40, titleY - 3, EMBER);

        // Version en bas, discrete.
        context.drawText(client.textRenderer, "EverGreen Client",
                         left, h - 20, MUTE, false);
    }
}
