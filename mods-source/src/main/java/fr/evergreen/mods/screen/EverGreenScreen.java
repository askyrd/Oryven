package fr.evergreen.mods.screen;

import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.compat.DrawContext;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.screen.SettingsScreen;
import net.minecraft.client.gui.screen.world.SelectWorldScreen;
import net.minecraft.client.util.Window;

import java.util.ArrayList;
import java.util.List;

/**
 * Ecran d'accueil EverGreen, en remplacement du menu de Minecraft.
 *
 * ------------------------------------------------------------------------
 * Aucun mixin
 * ------------------------------------------------------------------------
 *
 * On aurait pu injecter dans TitleScreen pour le modifier. On ne le fait
 * pas : un mixin rate empeche Minecraft de demarrer, et remplacer un ecran
 * entier est justement le cas ou l'injection serait la plus lourde.
 *
 * A la place, cet ecran est une classe autonome, et le jeu bascule dessus
 * par `client.setScreen()` des qu'il affiche son menu (voir
 * `TitleScreenSwapper`). Si quoi que ce soit echoue, le menu d'origine
 * reste affiche — le jeu demarre toujours.
 *
 * ------------------------------------------------------------------------
 * Les boutons appellent les ecrans du jeu
 * ------------------------------------------------------------------------
 *
 * « Solo » ouvre le veritable ecran de selection de monde, « Multijoueur »
 * la veritable liste de serveurs. On ne reimplemente rien : reecrire ces
 * ecrans reviendrait a maintenir une copie de Minecraft qui se perimerait a
 * chaque version.
 *
 * Les entrees propres au launcher — Cosmetiques, Boutique — n'ont pas
 * d'equivalent en jeu. Elles affichent une indication plutot que d'ouvrir
 * un ecran vide : la boutique vit dans le launcher, et un ecran de boutique
 * en jeu demanderait de rejouer tout l'achat sans clavier confortable.
 *
 * ------------------------------------------------------------------------
 * Difference avec la version 1.21 — ce qui reste a confirmer en jeu
 * ------------------------------------------------------------------------
 *
 * DrawContext (apparu en 1.20), Text/Component pour le titre d'ecran, et le
 * couple (double, double) pour les coordonnees de souris n'existent pas en
 * 1.8.9 : aucun des trois n'avait encore ete introduit. Ce fichier reprend
 * donc la forme la plus ancienne, coherente avec l'API reelle de cette
 * version telle que les autres mods deja en service l'utilisent (voir
 * HudRenderMixin pour DrawContext construit a la main, FreelookMod pour
 * client.options) : pas de titre passe au constructeur, coordonnees de
 * souris entieres, DrawContext reconstitue localement plutot que recu en
 * parametre.
 *
 * Aucune de ces trois hypotheses n'est verifiable depuis cet environnement
 * (ni Minecraft ni fenetre ici) : seule la premiere vraie compilation
 * Gradle, avec le reseau vers maven.legacyfabric.net, le confirmera. Si le
 * nom ou la signature reelle de render()/mouseClicked() differe, l'echec
 * sera un rejet de @Override a la compilation — pas un plantage silencieux
 * en jeu.
 */
public class EverGreenScreen extends Screen {

    /* Disposition, en pixels d'interface. */
    private static final int RAIL_W = 172;
    private static final int SIDE_W = 240;
    private static final int PAD = 14;

    private final Screen parent;

    /** Zones cliquables, reconstruites a chaque rendu. */
    private final List<Hotspot> hotspots = new ArrayList<Hotspot>();

    /* Java 8 (options.release = 8 dans build.gradle) : pas de record, une
       classe immuable ordinaire a la place. */
    private static final class Hotspot {
        final int x, y, w, h;
        final Runnable action;
        final String label;

        Hotspot(int x, int y, int w, int h, Runnable action, String label) {
            this.x = x; this.y = y; this.w = w; this.h = h;
            this.action = action; this.label = label;
        }
    }

    /** Element du rail de navigation. */
    private static final class RailItem {
        final String label;
        final Runnable action;
        final boolean active;

        RailItem(String label, Runnable action, boolean active) {
            this.label = label; this.action = action; this.active = active;
        }
    }

    /** Message passager affiche en bas, pour les entrees sans ecran en jeu. */
    private String notice = null;
    private long noticeUntil = 0;

    public EverGreenScreen(Screen parent) {
        this.parent = parent;
    }

    /* ------------------------------------------------------------------ */
    /* Cycle de vie                                                        */
    /* ------------------------------------------------------------------ */

    /**
     * Le menu principal ne met pas le jeu en pause : il n'y a pas de partie
     * en cours. Renvoyer true ferait clignoter l'ecran de pause par-dessus.
     *
     * Nom reel de la methode en 1.8.9 : shouldPauseGame() (renommee
     * shouldPause() seulement a partir de la refonte plus tardive de Screen).
     */
    @Override
    public boolean shouldPauseGame() {
        return false;
    }

    /* Pas d'equivalent de shouldCloseOnEsc() en 1.8.9 : Screen ne declare
       aucun point d'extension pour ca ici. Sans ecran en dessous au demarrage
       du jeu, Echap n'a de toute facon rien a fermer — rien a faire. */

    /* ------------------------------------------------------------------ */
    /* Rendu                                                               */
    /* ------------------------------------------------------------------ */

    @Override
    public void render(int mouseX, int mouseY, float delta) {
        // DrawContext (1.20+) n'existe pas en 1.8.9 : comme HudRenderMixin,
        // on le reconstitue localement plutot que de le recevoir en
        // parametre.
        DrawContext ctx = new DrawContext(new Window(this.client));

        // Les zones cliquables sont reconstruites au rendu, pas une seule
        // fois a l'ouverture : la fenetre peut etre redimensionnee, et une
        // zone calculee une seule fois deviendrait fausse.
        hotspots.clear();

        drawBackdrop(ctx);
        drawRail(ctx, mouseX, mouseY);
        drawCentre(ctx, mouseX, mouseY);
        drawSide(ctx);
        drawFooter(ctx);
    }

    /** Fond : degrade sombre et voile, pour que le texte tienne partout. */
    private void drawBackdrop(DrawContext ctx) {
        Draw.vGradient(ctx, 0, 0, width, height, Draw.BARK, Draw.NEEDLE);

        // Halo tres discret derriere le centre, pour asseoir le logo.
        int cx = (RAIL_W + width - SIDE_W) / 2;
        Draw.glow(ctx, cx - 120, 40, 240, 120, Draw.LICHEN, 4);
    }

    /* ------------------------------------------------------------------ */
    /* Rail de navigation                                                  */
    /* ------------------------------------------------------------------ */

    private void drawRail(DrawContext ctx, int mouseX, int mouseY) {
        Draw.rect(ctx, 0, 0, RAIL_W, height, Draw.alpha(Draw.BARK, 235));
        Draw.rect(ctx, RAIL_W - 1, 0, 1, height, Draw.RULE);

        // Marque, en haut du rail
        Draw.text(ctx, "EVERGREEN", PAD, 22, Draw.FROST);
        Draw.text(ctx, "C L I E N T", PAD, 34, Draw.LICHEN);
        Draw.rect(ctx, PAD, 48, 40, 1, Draw.EMBER);

        final MinecraftClient mc = this.client;

        List<RailItem> items = new ArrayList<RailItem>();
        items.add(new RailItem("Accueil", null, true));
        items.add(new RailItem("Multijoueur",
            /* L'ecran EverGreen, pas MultiplayerScreen : c'est ici que se
               joue le remplacement demande. TitleScreenSwapper rattrape les
               autres chemins d'acces (retour de deconnexion, echec de
               connexion), mais passer directement par le notre evite au
               joueur de voir l'ecran vanilla apparaitre puis disparaitre le
               temps d'un battement. */
            new Runnable() { public void run() { mc.setScreen(new EverGreenMultiplayerScreen(EverGreenScreen.this)); } },
            false));
        items.add(new RailItem("Cosmetiques",
            new Runnable() { public void run() { showNotice("Les cosmetiques se gerent dans le launcher."); } },
            false));
        items.add(new RailItem("Boutique",
            new Runnable() { public void run() { showNotice("La boutique se trouve dans le launcher."); } },
            false));
        items.add(new RailItem("Mods",
            new Runnable() { public void run() { showNotice("Les mods se reglent dans le launcher."); } },
            false));
        items.add(new RailItem("Parametres",
            new Runnable() { public void run() { mc.setScreen(new SettingsScreen(EverGreenScreen.this, mc.options)); } },
            false));
        items.add(new RailItem("Quitter",
            new Runnable() { public void run() { mc.scheduleStop(); } },
            false));

        int y = 76;
        for (RailItem item : items) {
            final int h = 26;
            boolean hovered = Draw.hover(mouseX, mouseY, 8, y, RAIL_W - 16, h);

            if (item.active) {
                Draw.roundRect(ctx, 8, y, RAIL_W - 16, h, 3, Draw.alpha(Draw.LICHEN, 26));
                Draw.rect(ctx, 8, y, 2, h, Draw.LICHEN);
            } else if (hovered) {
                Draw.roundRect(ctx, 8, y, RAIL_W - 16, h, 3, Draw.alpha(Draw.FROST, 14));
            }

            int colour = item.active ? Draw.LICHEN : (hovered ? Draw.FROST : Draw.HAZE);
            Draw.text(ctx, item.label.toUpperCase(), 22, y + 9, colour);

            if (item.action != null) {
                hotspots.add(new Hotspot(8, y, RAIL_W - 16, h, item.action, item.label));
            }
            y += 30;
        }

        drawAccountCard(ctx);
    }

    /**
     * Carte de compte et solde, en bas du rail.
     *
     * Le solde vient du fichier ecrit par le launcher. Il n'est pas
     * modifiable ici : acheter en jeu demanderait de rejouer toute la
     * boutique sans clavier confortable, pour un gain nul.
     */
    private void drawAccountCard(DrawContext ctx) {
        final int cardH = 40;
        final int y = height - cardH * 2 - PAD - 8;

        Draw.panel(ctx, 8, y, RAIL_W - 16, cardH, Draw.NEEDLE, Draw.RULE);

        String name = client != null && client.player != null
            ? client.player.getGameProfile().getName()
            : "Joueur";
        Draw.text(ctx, Draw.truncate(name, RAIL_W - 40), 18, y + 10, Draw.FROST);
        Draw.text(ctx, "EverGreen", 18, y + 23, Draw.LICHEN);

        // Ever Coins
        final int cy = y + cardH + 8;
        Draw.panel(ctx, 8, cy, RAIL_W - 16, cardH, Draw.NEEDLE, Draw.RULE);
        Draw.text(ctx, String.valueOf(CosmeticState.coins()), 18, cy + 10, Draw.EMBER);
        Draw.text(ctx, "EVER COINS", 18, cy + 23, Draw.MUTE);
    }

    /* ------------------------------------------------------------------ */
    /* Centre                                                              */
    /* ------------------------------------------------------------------ */

    private void drawCentre(DrawContext ctx, int mouseX, int mouseY) {
        final int left = RAIL_W;
        final int right = width - SIDE_W;
        final int cx = (left + right) / 2;

        Draw.centered(ctx, "EVERGREEN", cx, 62, Draw.FROST);
        Draw.centered(ctx, "C L I E N T", cx, 76, Draw.LICHEN);
        Draw.centered(ctx, "Choisis un mode de jeu pour commencer.", cx, 100, Draw.HAZE);

        final MinecraftClient mc = this.client;

        String[][] entries = {
            { "SOLO", "Jouer en solo et decouvrir des mondes" },
            { "MULTIJOUEUR", "Rejoindre un serveur" },
            { "OPTIONS", "Reglages du jeu" },
        };

        Runnable[] actions = {
            new Runnable() { public void run() { mc.setScreen(new SelectWorldScreen(EverGreenScreen.this)); } },
            new Runnable() { public void run() { mc.setScreen(new EverGreenMultiplayerScreen(EverGreenScreen.this)); } },
            new Runnable() { public void run() { mc.setScreen(new SettingsScreen(EverGreenScreen.this, mc.options)); } },
        };

        final int bw = Math.min(360, right - left - PAD * 4);
        final int bh = 44;
        final int bx = cx - bw / 2;
        int by = 124;

        for (int i = 0; i < entries.length; i++) {
            boolean hovered = Draw.hover(mouseX, mouseY, bx, by, bw, bh);

            // Le premier bouton porte l'accent : c'est l'action attendue en
            // arrivant, et la braise est reservee a l'action dans toute la
            // charte EverGreen.
            boolean primary = i == 0;

            Draw.roundRect(ctx, bx, by, bw, bh, 3,
                hovered ? Draw.MOSS : Draw.NEEDLE);
            Draw.outline(ctx, bx, by, bw, bh,
                primary ? (hovered ? Draw.EMBER : Draw.RULE)
                        : (hovered ? Draw.LICHEN_D : Draw.RULE));

            if (primary) Draw.rect(ctx, bx, by, 2, bh, Draw.EMBER);

            Draw.text(ctx, entries[i][0], bx + 16, by + 12, Draw.FROST);
            Draw.text(ctx, entries[i][1], bx + 16, by + 26, Draw.MUTE);

            // Chevron a droite, compose de deux segments.
            int ax = bx + bw - 20, ay = by + bh / 2;
            int arrow = hovered ? Draw.LICHEN : Draw.MUTE;
            for (int k = 0; k < 4; k++) {
                Draw.rect(ctx, ax + k, ay - 4 + k, 1, 1, arrow);
                Draw.rect(ctx, ax + k, ay + 4 - k, 1, 1, arrow);
            }

            hotspots.add(new Hotspot(bx, by, bw, bh, actions[i], entries[i][0]));
            by += bh + 10;
        }
    }

    /* ------------------------------------------------------------------ */
    /* Colonne de droite                                                   */
    /* ------------------------------------------------------------------ */

    private void drawSide(DrawContext ctx) {
        final int x = width - SIDE_W + PAD;
        final int w = SIDE_W - PAD * 2;
        int y = 40;

        // Etat de la session
        Draw.panel(ctx, x, y, w, 92, Draw.NEEDLE, Draw.RULE);
        Draw.text(ctx, "ETAT DU CLIENT", x + 12, y + 12, Draw.LICHEN);
        Draw.rect(ctx, x + 12, y + 26, w - 24, 1, Draw.RULE);

        int ry = y + 34;
        row(ctx, x + 12, ry, w - 24, "Cosmetiques",
            String.valueOf(CosmeticState.count()));
        ry += 14;
        row(ctx, x + 12, ry, w - 24, "Cape",
            CosmeticState.has("cape") ? "equipee" : "aucune");
        ry += 14;
        row(ctx, x + 12, ry, w - 24, "Non rendus",
            String.valueOf(CosmeticState.notRendered()));

        y += 104;

        // Rappel : ce qui ne se regle que dans le launcher
        Draw.panel(ctx, x, y, w, 76, Draw.NEEDLE, Draw.RULE);
        Draw.text(ctx, "DANS LE LAUNCHER", x + 12, y + 12, Draw.LICHEN);
        Draw.rect(ctx, x + 12, y + 26, w - 24, 1, Draw.RULE);
        Draw.textNoShadow(ctx, "Boutique, cosmetiques,", x + 12, y + 34, Draw.HAZE);
        Draw.textNoShadow(ctx, "mods et shaders se reglent", x + 12, y + 46, Draw.HAZE);
        Draw.textNoShadow(ctx, "avant de lancer la partie.", x + 12, y + 58, Draw.HAZE);
    }

    /** Ligne « libelle .... valeur », alignee a droite. */
    private void row(DrawContext ctx, int x, int y, int w, String key, String value) {
        Draw.textNoShadow(ctx, key, x, y, Draw.MUTE);
        Draw.textNoShadow(ctx, value, x + w - Draw.width(value), y, Draw.FROST);
    }

    /* ------------------------------------------------------------------ */
    /* Pied de page                                                        */
    /* ------------------------------------------------------------------ */

    private void drawFooter(DrawContext ctx) {
        Draw.rect(ctx, RAIL_W, height - 22, width - RAIL_W, 1, Draw.RULE);

        String version = "Minecraft "
            + (client != null && client.getGameVersion() != null
                ? client.getGameVersion() : "");
        Draw.textNoShadow(ctx, version, RAIL_W + PAD, height - 15, Draw.MUTE);

        String right = "EverGreen Client";
        Draw.textNoShadow(ctx, right, width - Draw.width(right) - PAD, height - 15, Draw.MUTE);

        // Message passager, au centre
        if (notice != null) {
            if (System.currentTimeMillis() > noticeUntil) {
                notice = null;
            } else {
                int cx = (RAIL_W + width) / 2;
                Draw.centered(ctx, notice, cx, height - 40, Draw.EMBER);
            }
        }
    }

    private void showNotice(String message) {
        notice = message;
        noticeUntil = System.currentTimeMillis() + 3200;
    }

    /* ------------------------------------------------------------------ */
    /* Interaction                                                         */
    /* ------------------------------------------------------------------ */

    /**
     * Coordonnees entieres : le couple (double, double) pour la souris n'a
     * ete introduit qu'avec la refonte HiDPI de 1.13. En 1.8.9, mouseClicked
     * recoit des entiers, est protected, et renvoie void (pas boolean) —
     * il n'y a rien a propager au parent, juste a ne pas consommer le clic.
     */
    @Override
    protected void mouseClicked(int mouseX, int mouseY, int button) {
        if (button != 0) {
            super.mouseClicked(mouseX, mouseY, button);
            return;
        }

        // Parcours en ordre inverse : les zones ajoutees en dernier sont
        // dessinees par-dessus, elles doivent donc recevoir le clic en
        // premier si deux se chevauchaient.
        for (int i = hotspots.size() - 1; i >= 0; i--) {
            Hotspot h = hotspots.get(i);
            if (!Draw.hover(mouseX, mouseY, h.x, h.y, h.w, h.h)) continue;

            try {
                h.action.run();
            } catch (Exception e) {
                // Un bouton fautif ne doit pas fermer le menu ni figer le
                // jeu : on signale et on reste sur place.
                EverGreenModsEntrypoint.LOGGER.warn(
                    "Action « " + h.label + " » en echec.");
                showNotice("Action indisponible.");
            }
            return;
        }
        super.mouseClicked(mouseX, mouseY, button);
    }
}
