package fr.evergreen.mods.screen;

import fr.evergreen.mods.DossiersEverGreen;
import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.Fond;
import fr.evergreen.mods.LauncherEverGreen;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.StatutServeurs;
import fr.evergreen.mods.PortefeuilleEverGreen;
import fr.evergreen.mods.compat.DrawContext;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.ConnectScreen;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.screen.SettingsScreen;
import net.minecraft.client.gui.screen.world.SelectWorldScreen;
import net.minecraft.client.util.Window;

import java.util.ArrayList;
import java.util.List;

/**
 * Menu principal Oryven — refonte du 08/12/2026, seconde version.
 *
 * ------------------------------------------------------------------------
 * La mise en page
 * ------------------------------------------------------------------------
 *
 *   fond            la video de fond (FondMenu), a peine voilee
 *   centre          logo, ORYVEN en grand, puis une colonne de boutons :
 *                   Solo, Multijoueur, Cosmetiques, Boutique (en or) et
 *                   « Quitter le jeu » en rouge — ou Retour au jeu et
 *                   Options quand le menu est ouvert depuis la pause
 *   haut droite     Ory Coins, compte, et les raccourcis en carres :
 *                   Mods, Shaders, Amis, HUD, Captures, Options
 *   gauche          les serveurs enregistres, rejoints en un clic
 *   pied            version et mention legale
 *
 * La MEME mise en page existe en 1.21. Les composants viennent de Ui.
 *
 * ------------------------------------------------------------------------
 * Ce qui n'a pas change
 * ------------------------------------------------------------------------
 *
 * - Aucun mixin : TitleScreenSwapper bascule sur cet ecran, et un echec
 *   laisse le menu d'origine.
 * - Deux vies : menu-titre, ou ouvert depuis la pause (MenuPauseMixin).
 *   En partie, le jeu se met en pause, Echap rend la main, et rien ne
 *   propose d'abandonner le serveur.
 * - Les vrais ecrans du jeu pour Solo et Options : rien n'est reimplemente.
 * - La Boutique ouvre le launcher, ou les capes se voient en 3D.
 */
public class EverGreenScreen extends Screen {

    private final Screen parent;

    /** Zones cliquables, reconstruites a chaque rendu. */
    private final List<Ui.Zone> hotspots = new ArrayList<Ui.Zone>();

    /** Message passager affiche au-dessus du pied. */
    private String notice = null;
    private long noticeUntil = 0;

    public EverGreenScreen(Screen parent) {
        this.parent = parent;
    }

    /** Ouvert en partie (depuis la pause), ou sur le menu-titre ? */
    private boolean enPartie() {
        return this.client != null && this.client.world != null;
    }

    /** Le solde est redemande au launcher a l'ouverture, en tache de fond. */
    @Override
    public void init() {
        super.init();
        PortefeuilleEverGreen.rafraichir();
    }

    /* ------------------------------------------------------------------ */
    /* Cycle de vie                                                        */
    /* ------------------------------------------------------------------ */

    /** En partie, le monde se met en pause ; sur le menu-titre, rien. */
    @Override
    public boolean shouldPauseGame() {
        return enPartie();
    }

    /**
     * Echap : en partie, rend la main au jeu ; sur le menu-titre, ne fait
     * rien (fermer l'ecran ferait clignoter le menu d'origine).
     */
    @Override
    protected void keyPressed(char caractere, int touche) {
        if (touche == 1) {
            /* La 1.8.9 n'a pas de shouldCloseOnEsc : Echap est traite ici.
               En partie il REND LA MAIN (parent null => retour au jeu) ; sur
               le menu-titre il ne fait rien, sans quoi l'ecran serait retire
               puis recree au battement suivant — un clignotement. */
            if (enPartie()) {
                this.client.setScreen(parent);
            }
            return;
        }
        super.keyPressed(caractere, touche);
    }

    /* ------------------------------------------------------------------ */
    /* Rendu                                                               */
    /* ------------------------------------------------------------------ */

    @Override
    public void render(int mouseX, int mouseY, float delta) {
        final float f = Echelle.facteur(this.width);
        final int largeurReelle = this.width;
        final int hauteurReelle = this.height;

        Echelle.entrer(f);
        this.width  = Echelle.virtuel(largeurReelle, f);
        this.height = Echelle.virtuel(hauteurReelle, f);
        try {
            DrawContext ctx = new DrawContext(new Window(this.client));
            hotspots.clear();
            dessiner(ctx, Echelle.virtuel(mouseX, f), Echelle.virtuel(mouseY, f));
        } finally {
            this.width  = largeurReelle;
            this.height = hauteurReelle;
            Echelle.sortir(f);
        }
    }

    private void dessiner(DrawContext ctx, int mx, int my) {
        /* La video de fond, a peine voilee : c'est elle qu'on regarde. */
        FondMenu.dessiner(ctx, width, height, 55);
        Draw.vGradient(ctx, 0, height - 120, width, 120,
                       Draw.alpha(0xFF000000, 0), Draw.alpha(0xFF000000, 140));

        /* Etat des serveurs de la bande gauche, mesure par le launcher. */
        if (!enPartie()) StatutServeurs.rafraichir(false);
        drawHaut(ctx, mx, my);
        drawServeurs(ctx, mx, my);
        drawCentre(ctx, mx, my);

        if (notice != null && System.currentTimeMillis() > noticeUntil) notice = null;
        if (notice != null) {
            int nw = Draw.width(notice) + 24;
            Draw.roundRect(ctx, width / 2 - nw / 2, height - 46, nw, 18, 3, Draw.alpha(0xFF141417, 225));
            Draw.centered(ctx, notice, width / 2, height - 41, Draw.TEXT);
        }
        String v = "Oryven Client " + VERSION;
        Draw.textNoShadow(ctx, v, width / 2 - Draw.width(v) / 2, height - 16, Draw.alpha(Draw.TEXT2, 200));
        Draw.textNoShadow(ctx, Ui.MENTION, width - 14 - Draw.width(Ui.MENTION), height - 16,
                          Draw.alpha(Draw.MUTED, 170));
    }

    /** Version de Minecraft affichee au pied. */
    private static final String VERSION = "1.8.9";

    /* Barre du haut, a droite : les raccourcis en carres d'icones, puis le compte. */
    private void drawHaut(DrawContext ctx, int mx, int my) {
        final MinecraftClient mc = this.client;
        final int t = 22, y = 12;
        int dr = width - 14;
        String pseudo = ModManager.pseudo();
        if (pseudo != null && pseudo.length() > 0) dr -= Ui.compte(ctx, dr, y, t, pseudo) + 6;

        String coins = PortefeuilleEverGreen.solde() + " Ory Coins";
        int cw = Draw.width(coins) + 18;
        dr -= cw;
        Draw.roundRect(ctx, dr, y, cw, t, 3, Draw.alpha(0xFF141417, 215));
        Draw.text(ctx, coins, dr + 9, y + (t - 8) / 2, Draw.GOLD);
        dr -= 6;

        final String[][] c = {
            { "options", "Options" }, { "captures", capturesArmees() ? "Confirmer ?" : "Captures" },
            { "hud", "Editeur de HUD" }, { "amis", "Amis" }, { "shaders", "Shaders" }, { "mods", "Mods" },
        };
        final Runnable[] a = {
            new Runnable() { public void run() { mc.setScreen(new SettingsScreen(EverGreenScreen.this, mc.options)); } },
            new Runnable() { public void run() { captures(); } },
            new Runnable() { public void run() { mc.setScreen(new EverGreenHudScreen(EverGreenScreen.this)); } },
            new Runnable() { public void run() { mc.setScreen(new EverGreenAmisScreen(EverGreenScreen.this)); } },
            new Runnable() { public void run() { mc.setScreen(new EverGreenShadersScreen(EverGreenScreen.this)); } },
            new Runnable() { public void run() { mc.setScreen(new EverGreenModsScreen(EverGreenScreen.this)); } },
        };
        for (int i = 0; i < c.length; i++) {
            dr -= t;
            Ui.carre(ctx, hotspots, dr, y, t, c[i][0], c[i][1], mx, my, a[i]);
            dr -= 6;
        }
    }

    /* Bande de gauche : les serveurs enregistres, rejoints en un clic. Aucun
       etat invente : sans ping, pas de point vert. */
    private void drawServeurs(DrawContext ctx, int mx, int my) {
        /* En partie, rejoindre un autre serveur abandonnerait celui-ci. */
        if (enPartie()) return;
        final MinecraftClient mc = this.client;
        final int t = 24, x = 12;
        int y = 12;
        List<String> liste = ModManager.servers();
        int place = Math.max(0, (height - 60 - y) / (t + 6) - 1);
        for (int i = 0; i < liste.size() && i < place; i++) {
            final String addr = liste.get(i);
            Ui.tuileServeur(ctx, hotspots, x, y, t, nomServeur(addr), Ui.couleurServeur(addr), mx, my,
                new Runnable() { public void run() { rejoindre(addr); } });
            y += t + 6;
        }
        Ui.carre(ctx, hotspots, x, y, t, "serveurs", "Gerer les serveurs", mx, my,
            new Runnable() { public void run() {
                mc.setScreen(new EverGreenMultiplayerScreen(EverGreenScreen.this)); } });
    }

    private void drawCentre(DrawContext ctx, int mx, int my) {
        final MinecraftClient mc = this.client;
        final int cx = width / 2;
        final int bw = 210, gap = BTN_GAP;
        btnH = 28; logoTaille = 58;
        if (hauteurPile() > height - 90) { btnH = 24; logoTaille = 40; }
        final int bh = btnH, logo = logoTaille;
        int y = Math.max(44, (height - hauteurPile()) / 2 - 8);

        if (LogoMenu.dessiner(cx - logo / 2, y, logo)) y += logo + 6;
        String titre = "ORYVEN";
        Draw.grand(ctx, titre, cx - Draw.largeurGrand(titre, 4f) / 2, y, 4f, Draw.TEXT);
        y += 36;
        String sous = "C L I E N T";
        Draw.textNoShadow(ctx, sous, cx - Draw.width(sous) / 2, y, Draw.alpha(Draw.TEXT2, 210));
        y += 22;

        final int x = cx - bw / 2;
        if (enPartie()) {
            Ui.boutonMenu(ctx, hotspots, x, y, bw, bh, "jouer", "RETOUR AU JEU", mx, my,
                new Runnable() { public void run() { mc.setScreen(parent); } });
            y += bh + gap;
            Ui.boutonMenu(ctx, hotspots, x, y, bw, bh, "options", "OPTIONS", mx, my,
                new Runnable() { public void run() {
                    mc.setScreen(new SettingsScreen(EverGreenScreen.this, mc.options)); } });
        } else {
            Ui.boutonMenu(ctx, hotspots, x, y, bw, bh, "jouer", "SOLO", mx, my,
                new Runnable() { public void run() { mc.setScreen(new SelectWorldScreen(EverGreenScreen.this)); } });
            y += bh + gap;
            Ui.boutonMenu(ctx, hotspots, x, y, bw, bh, "multi", "MULTIJOUEUR", mx, my,
                new Runnable() { public void run() {
                    mc.setScreen(new EverGreenMultiplayerScreen(EverGreenScreen.this)); } });
        }
        y += bh + gap;
        Ui.boutonMenu(ctx, hotspots, x, y, bw, bh, "cosmetiques", "COSMÉTIQUES", mx, my,
            new Runnable() { public void run() { mc.setScreen(new EverGreenBoutiqueScreen(EverGreenScreen.this, true)); } });
        y += bh + gap;
        Ui.boutonAccent(ctx, hotspots, x, y, bw, bh, "boutique", "BOUTIQUE", mx, my,
            new Runnable() { public void run() { boutique(); } });
        y += bh + gap + 12;

        /* Quitter : absent en partie, ou il se lirait « quitter la partie »
           alors qu'il ferme le jeu. */
        if (!enPartie()) {
            Ui.lienDanger(ctx, hotspots, cx, y, "QUITTER LE JEU", mx, my,
                new Runnable() { public void run() { mc.scheduleStop(); } });
        }
    }

    /* Mesures de la colonne, reprises par hauteurPile(). */
    private static final int BTN_GAP = 6;
    private int btnH = 28, logoTaille = 58;

    /**
     * Hauteur de la colonne, en comptant les elements REELLEMENT poses : la
     * ligne « Quitter le jeu » n'existe pas en partie, et la reserver
     * centrerait la colonne de travers.
     */
    private int hauteurPile() {
        final int boutons = 4;
        int h = logoTaille + 6 + 36 + 22 + boutons * (btnH + BTN_GAP) + 12;
        if (!enPartie()) h += 18;
        return h;
    }

    private static String nomServeur(String addr) {
        String n = AdresseServeur.motCle(addr);
        return n == null || n.length() == 0 ? addr : n;
    }

    private void rejoindre(String addr) {
        try {
            String hote = AdresseServeur.hote(addr);
            int port = AdresseServeur.port(addr);
            if (hote == null || hote.length() == 0) { showNotice("Adresse illisible : " + addr); return; }
            /* Meme geste que ConnectScreen.connect en 1.21 : l ecran de connexion du jeu. */
            Screen connexion = new ConnectScreen(this, this.client, hote, port);
            this.client.setScreen(connexion);
        } catch (Throwable t) {
            this.client.setScreen(this);
            showNotice("Connexion impossible a " + addr + ".");
        }
    }

    /* ------------------------------------------------------------------ */
    /* Actions                                                             */
    /* ------------------------------------------------------------------ */

    /* Captures en deux temps : ouvrir l'explorateur fait sortir du jeu, un
       clic malheureux ne doit pas suffire. */
    private long confirmerCapturesJusqua = 0;
    private static final long DELAI_CONFIRMATION_MS = 4000;

    private boolean capturesArmees() {
        return System.currentTimeMillis() < confirmerCapturesJusqua;
    }

    private void captures() {
        if (!capturesArmees()) {
            confirmerCapturesJusqua = System.currentTimeMillis() + DELAI_CONFIRMATION_MS;
            showNotice("Ouvrir le dossier des captures ? Clique a nouveau pour confirmer.");
            return;
        }
        confirmerCapturesJusqua = 0;
        showNotice("Ouverture du dossier...");
        Fond.executer("captures", new Runnable() { public void run() {
            String erreur = DossiersEverGreen.ouvrir(DossiersEverGreen.CAPTURES);
            showNotice(erreur != null ? erreur : "Dossier des captures ouvert.");
        } });
    }

    /** La boutique vit dans le launcher : capes illustrees et apercu 3D. */
    private void boutique() {
        showNotice("Ouverture du launcher...");
        Fond.executer("launcher", new Runnable() { public void run() {
            String erreur = LauncherEverGreen.ouvrir("shop");
            showNotice(erreur != null ? erreur : "Boutique ouverte dans le launcher.");
        } });
    }

    private void showNotice(String message) {
        notice = message;
        noticeUntil = System.currentTimeMillis() + 3200;
    }

    /* ------------------------------------------------------------------ */
    /* Interaction                                                         */
    /* ------------------------------------------------------------------ */

    @Override
    protected void mouseClicked(int mouseXReel, int mouseYReel, int button) {
        final float f = Echelle.facteur(this.width);
        final int mouseX = Echelle.virtuel(mouseXReel, f);
        final int mouseY = Echelle.virtuel(mouseYReel, f);
        if (button != 0) {
            super.mouseClicked(mouseXReel, mouseYReel, button);
            return;
        }
        for (int i = hotspots.size() - 1; i >= 0; i--) {
            Ui.Zone h = hotspots.get(i);
            if (!h.contient(mouseX, mouseY)) continue;
            try {
                h.action.run();
            } catch (Exception e) {
                EverGreenModsEntrypoint.LOGGER.warn("Action « " + h.label + " » en echec.");
                showNotice("Action indisponible.");
            }
            return;
        }
        super.mouseClicked(mouseXReel, mouseYReel, button);
    }
}
