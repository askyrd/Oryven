package fr.evergreen.mods.screen;

import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.ModManager;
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
 * La mise en page
 * ------------------------------------------------------------------------
 *
 * Une PILE CENTREE, et non plus trois colonnes. C'est la difference de fond
 * avec la version precedente : elle repartissait l'ecran en un large rail de
 * navigation a gauche, un centre, et une colonne de statistiques a droite.
 * Trois zones de meme poids, donc aucune ou poser le regard.
 *
 * Ici, le centre porte tout : la marque, puis une colonne de boutons de
 * largeur egale. Les bords ne portent que ce qui est secondaire — le rail
 * des serveurs a gauche, le compte et les pieces en haut a droite, un
 * resume des cosmetiques en bas a droite.
 *
 * Un seul bouton est accentue, « BOUTIQUE ». Deux accents se neutralisent :
 * si tout ressort, plus rien ne ressort.
 *
 * ------------------------------------------------------------------------
 * Le fond : pourquoi il n'y a pas d'image
 * ------------------------------------------------------------------------
 *
 * Le dessiner demanderait de LIER une texture puis de tracer un quad
 * texture — deux points d'API dont la forme exacte en 1.8.9 n'est pas
 * verifiable ici : ce projet compile contre des declarations RECONSTITUEES
 * (mods-source/tools/make-api-stubs.py), pas contre les vraies classes de
 * Minecraft. Ecrire un bouchon pour une methode devinee reviendrait a se
 * donner raison tout seul : le build passerait, et le jeu leverait un
 * NoSuchMethodError a l'ouverture du menu — c'est-a-dire au demarrage.
 *
 * CapeTexture couvre la moitie verifiee du chemin : ImageIO,
 * NativeImageBackedTexture(BufferedImage) et TextureManager.loadTexture()
 * rendent bien un Identifier, et ces trois noms sont desormais confirmes
 * par un vrai build Gradle contre le jar 1.8.9 mappe. C'est la moitie
 * DESSIN qui manque : la cape est tracee par le rendu de Minecraft, jamais
 * par nous.
 *
 * Ce qui a change depuis : le build reel est maintenant possible (voir
 * mods-source/build.sh). Le fond en image n'est donc plus hors de portee —
 * il demande d'ecrire la liaison de texture et le quad, puis de laisser le
 * compilateur trancher. C'est un travail a faire, non plus un inconnu.
 *
 * Le fond est donc construit avec ce qui est verifie — degrade, vignette,
 * lueur — et le point d'accroche est isole dans drawFond().
 *
 * ------------------------------------------------------------------------
 * Les boutons appellent les ecrans du jeu
 * ------------------------------------------------------------------------
 *
 * « Solo » ouvre le veritable ecran de selection de monde, « Options » les
 * vrais reglages. On ne reimplemente rien : reecrire ces ecrans reviendrait
 * a maintenir une copie de Minecraft qui se perimerait a chaque version.
 *
 * Les entrees propres au launcher — Cosmetiques, Boutique, Mods, Captures —
 * n'ont pas d'equivalent en jeu. Elles affichent une indication plutot que
 * d'ouvrir un ecran vide.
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

    private static final int PAD = 16;

    /** Rail des serveurs. Memes mesures que l'ecran multijoueur, a dessein. */
    private static final int RAIL_W   = 54;
    private static final int TILE     = 38;
    private static final int TILE_GAP = 6;

    /** Pile centrale. Mesures resserrees : l'ecran respire mieux, et la
        reduction automatique de drawPile n'a plus a intervenir aux echelles
        d'interface courantes. */
    private static final int BTN_W  = 260;
    private static final int BTN_H  = 22;
    private static final int BTN_GAP = 5;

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

    /** Hauteur reservee sous la pile pour la ligne de message. */
    private static final int LIGNE_NOTICE = 16;

    /** Message passager affiche en bas, pour les entrees sans ecran en jeu. */
    private String notice = null;
    private long noticeUntil = 0;

    /** Premiere pastille de serveur affichee. */
    private int railOffset = 0;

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

        drawFond(ctx);
        drawRail(ctx, mouseX, mouseY);
        drawMarque(ctx);
        drawPile(ctx, mouseX, mouseY);
        drawCoinHautDroit(ctx, mouseX, mouseY);
        drawCarteCosmetiques(ctx);
        drawPied(ctx);
    }

    /**
     * Fond.
     *
     * Seul endroit a changer le jour ou le dessin de texture sera confirme
     * en 1.8.9 : il suffira d'y tracer l'image et de garder ce qui suit en
     * repli, pour la fois ou elle manquerait.
     *
     * Trois couches, parce qu'un aplat n'a pas de profondeur : un degrade
     * vertical, une vignette laterale qui assombrit les bords, et une lueur
     * derriere la marque qui porte le regard vers le centre.
     */
    private void drawFond(DrawContext ctx) {
        Draw.vGradient(ctx, 0, 0, width, height, Draw.BARK, Draw.NEEDLE);

        /* Vignette : deux degrades horizontaux vers les bords. Le noir est
           pose en transparence croissante, pas en aplat, sinon les bords
           deviennent des barres franches au lieu d'un assombrissement. */
        int sombre = Draw.alpha(0xFF000000, 90);
        int rien   = Draw.alpha(0xFF000000, 0);
        int marge  = Math.max(40, width / 6);
        Draw.hGradient(ctx, 0, 0, marge, height, sombre, rien);
        Draw.hGradient(ctx, width - marge, 0, marge, height, rien, sombre);

        int cx = centreX();
        Draw.glow(ctx, cx - 150, 24, 300, 110, Draw.LICHEN, 3);
    }

    /** Axe de la pile centrale : centre de la zone hors rail. */
    private int centreX() {
        return RAIL_W + (width - RAIL_W) / 2;
    }

    /* ------------------------------------------------------------------ */
    /* Rail des serveurs                                                   */
    /* ------------------------------------------------------------------ */

    private int railVisibles() {
        int dispo = height - 76 - 40;
        if (dispo <= 0) return 0;
        return Math.max(0, dispo / (TILE + TILE_GAP));
    }

    /**
     * Rail de serveurs, identique a celui de l'ecran multijoueur.
     *
     * Ce n'est pas une repetition inutile : c'est ce qui fait que les deux
     * ecrans se reconnaissent comme un meme client. Un joueur qui apprend le
     * rail ici le retrouve la-bas, au meme endroit, avec les memes gestes.
     *
     * Les serveurs viennent du config.json du launcher — la meme et unique
     * liste, jamais une copie (voir EverGreenMultiplayerScreen).
     */
    private void drawRail(DrawContext ctx, int mouseX, int mouseY) {
        Draw.rect(ctx, 0, 0, RAIL_W, height, Draw.alpha(Draw.BARK, 235));
        Draw.rect(ctx, RAIL_W - 1, 0, 1, height, Draw.RULE);

        final List<String> serveurs = ModManager.servers();
        if (serveurs.isEmpty()) return;

        int visibles = railVisibles();
        int maxOffset = Math.max(0, serveurs.size() - visibles);
        if (railOffset > maxOffset) railOffset = maxOffset;
        if (railOffset < 0) railOffset = 0;

        int x = (RAIL_W - TILE) / 2;
        int y = 76;
        for (int i = railOffset; i < serveurs.size() && i < railOffset + visibles; i++) {
            final String addr = serveurs.get(i);
            boolean survol = Draw.hover(mouseX, mouseY, x, y, TILE, TILE);

            Draw.roundRect(ctx, x, y, TILE, TILE, 3,
                survol ? Draw.alpha(Draw.MOSS, 210) : Draw.alpha(Draw.NEEDLE, 210));
            Draw.outline(ctx, x, y, TILE, TILE, survol ? Draw.LICHEN : Draw.RULE);

            /* L'initiale tient lieu d'icone. Les vraies favicones demandent
               de pinguer chaque serveur — du reseau sur le fil de rendu, et
               une API non confirmee. L'initiale distingue deja les entrees
               d'un coup d'oeil, ce qui est ce qu'on demande a un rail. */
            /* L'initiale du MOT-CLE, pas celle de l'adresse : « play.… » les
               ferait toutes commencer par la meme lettre. */
            Draw.centered(ctx, AdresseServeur.initiale(addr),
                          x + TILE / 2, y + TILE / 2 - 4,
                          survol ? Draw.FROST : Draw.HAZE);

            final MinecraftClient mc = this.client;
            hotspots.add(new Hotspot(x, y, TILE, TILE, new Runnable() {
                public void run() {
                    /* Un clic sur un serveur ouvre l'ecran multijoueur, il
                       ne se connecte pas directement : partir en connexion
                       sur un simple clic de rail serait une action lourde
                       declenchee par un geste leger. */
                    mc.setScreen(new EverGreenMultiplayerScreen(EverGreenScreen.this));
                }
            }, addr));

            y += TILE + TILE_GAP;
        }

        // Reperes de defilement, seulement s'il y a vraiment quelque chose
        // au-dela : une fleche qui ne mene nulle part est un mensonge.
        if (railOffset > 0) {
            Draw.centered(ctx, "▲", RAIL_W / 2, 64, Draw.MUTE);
        }
        if (railOffset + visibles < serveurs.size()) {
            Draw.centered(ctx, "▼", RAIL_W / 2, height - 34, Draw.MUTE);
        }
    }

    /* ------------------------------------------------------------------ */
    /* Marque                                                              */
    /* ------------------------------------------------------------------ */

    /** Le nom porte par la marque, en un seul endroit. */
    private static final String MARQUE = "EverGreen Studio";

    private void drawMarque(DrawContext ctx) {
        int cx = centreX();

        Draw.centered(ctx, MARQUE, cx, 40, Draw.FROST);

        /* La feuille du logo, en escalier. Draw ne trace que des rectangles
           alignes sur les axes : une diagonale se compose. Cinq marches
           suffisent a la lire comme une feuille a cette taille, et rien de
           plus fin ne serait visible. */
        int lx = cx + Draw.width(MARQUE) / 2 + 4;
        for (int k = 0; k < 5; k++) {
            Draw.rect(ctx, lx + k, 36 + k, 2, 2, Draw.LICHEN);
        }

        /* Un trait plutot qu'une devise. « PLAY · CREATE · EXPLORE » ne
           disait rien que l'ecran ne montre deja, et poussait toute la pile
           vers le bas pour le repeter a chaque lancement. */
        Draw.rect(ctx, cx - 30, 54, 60, 1, Draw.alpha(Draw.LICHEN, 120));
    }

    /* ------------------------------------------------------------------ */
    /* Pile centrale                                                       */
    /* ------------------------------------------------------------------ */

    private void drawPile(DrawContext ctx, int mouseX, int mouseY) {
        final MinecraftClient mc = this.client;
        final int cx = centreX();
        final int bw = Math.min(BTN_W, Math.max(160, width - RAIL_W - PAD * 4));
        final int bx = cx - bw / 2;

        /* La pile s'ajuste a la hauteur disponible, elle ne la suppose pas.
         *
         * Avec des mesures figees, les huit boutons occupaient toujours 346
         * pixels quelle que soit la fenetre. Au-dela d'une echelle d'interface
         * de 2, la hauteur utile tombe sous ce seuil et les derniers boutons
         * se dessinaient PAR-DESSUS le pied de page : deux textes superposes,
         * illisibles, et un « Quitter » qu'on ne pouvait plus viser. Ce
         * n'etait pas un defaut de gout mais d'utilisabilite, et il
         * n'apparaissait que chez ceux qui jouent en grande echelle.
         *
         * On mesure donc la bande libre entre la marque et le pied, puis on
         * resserre boutons et interlignes jusqu'a ce que l'ensemble y tienne.
         * En dessous d'une certaine taille on ne resserre plus : un bouton de
         * quatorze pixels reste cliquable, un bouton de six ne l'est pas. */
        final int hautBande = 68;

        /* Le bas reserve le pied ET la ligne de message. Sans cette seconde
           reserve, « Les cosmetiques se gerent dans le launcher. » se
           dessinait par-dessus le bouton « Quitter » : le message qui
           explique remplacait le bouton qu'il fallait lire. */
        final int basBande  = height - 40 - LIGNE_NOTICE;
        final int bande     = Math.max(0, basBande - hautBande);

        btnH   = BTN_H;
        btnGap = BTN_GAP;
        while (hauteurPile() > bande && (btnH > 14 || btnGap > 2)) {
            if (btnGap > 2) btnGap--;
            else            btnH--;
        }

        /* Centrage vertical dans la bande restante : sur un grand ecran, la
           pile flottait en haut avec un vide sous elle. */
        int by = hautBande + Math.max(0, (bande - hauteurPile()) / 2);

        by = bouton(ctx, "Solo", bx, by, bw, mouseX, mouseY, false,
            new Runnable() { public void run() {
                mc.setScreen(new SelectWorldScreen(EverGreenScreen.this)); } });

        by = bouton(ctx, "Multijoueur", bx, by, bw, mouseX, mouseY, false,
            /* L'ecran EverGreen, pas MultiplayerScreen : c'est ici que se
               joue le remplacement demande. TitleScreenSwapper rattrape les
               autres chemins d'acces (retour de deconnexion, echec de
               connexion), mais passer directement par le notre evite au
               joueur de voir l'ecran vanilla apparaitre puis disparaitre le
               temps d'un battement. */
            new Runnable() { public void run() {
                mc.setScreen(new EverGreenMultiplayerScreen(EverGreenScreen.this)); } });

        by = bouton(ctx, "Mods", bx, by, bw, mouseX, mouseY, false,
            /* Il affichait « Les mods se reglent dans le launcher. » —
               c'est-a-dire : quitte ta partie, va ailleurs, reviens. Pour un
               reglage d'affichage qu'on veut juger en regardant l'ecran de
               jeu, c'etait le pire des allers-retours. */
            new Runnable() { public void run() {
                mc.setScreen(new EverGreenModsScreen(EverGreenScreen.this)); } });

        by = bouton(ctx, "Amis", bx, by, bw, mouseX, mouseY, false,
            /* Consulter, pas agir : ajouter, accepter et supprimer restent
               dans le launcher. Voir l'en-tete d'EverGreenAmisScreen pour le
               raisonnement — faire transiter le pouvoir de MODIFIER une
               amitie par l'API locale elargirait sa surface pour eviter un
               aller-retour qu'on fait trois fois par mois. */
            new Runnable() { public void run() {
                mc.setScreen(new EverGreenAmisScreen(EverGreenScreen.this)); } });

        by = bouton(ctx, "Cosmetiques", bx, by, bw, mouseX, mouseY, false,
            new Runnable() { public void run() {
                showNotice("Les cosmetiques se gerent dans le launcher."); } });

        by = bouton(ctx, "Captures", bx, by, bw, mouseX, mouseY, false,
            new Runnable() { public void run() {
                showNotice("Les captures sont dans le dossier screenshots du jeu."); } });

        // Seul accent de l'ecran.
        by = bouton(ctx, "BOUTIQUE", bx, by, bw, mouseX, mouseY, true,
            new Runnable() { public void run() {
                showNotice("La boutique se trouve dans le launcher."); } });

        /* Quitter, detache du reste. L'ecart n'est pas decoratif : c'est ce
           qui evite de le cliquer en visant le bouton du dessus. */
        by += PILE_ECART;
        bouton(ctx, "Quitter", bx, by, bw, mouseX, mouseY, false,
            new Runnable() { public void run() { mc.scheduleStop(); } });
    }

    /** Nombre de boutons de la pile, et l'ecart qui detache « Quitter ». */
    private static final int PILE_BOUTONS = 8;
    private static final int PILE_ECART   = 12;

    /* Mesures effectives du rendu courant, calculees par drawPile a partir de
       la place disponible. Champs plutot que parametres : bouton() est appele
       huit fois et les traverserait tous sans jamais s'en servir autrement. */
    private int btnH   = BTN_H;
    private int btnGap = BTN_GAP;

    /** Hauteur qu'occupe la pile avec les mesures courantes. */
    private int hauteurPile() {
        return PILE_BOUTONS * btnH + (PILE_BOUTONS - 1) * btnGap + PILE_ECART;
    }

    /**
     * Un bouton de la pile. Rend l'ordonnee du suivant, pour que la colonne
     * se compose sans que chaque appelant refasse l'addition.
     */
    private int bouton(DrawContext ctx, String label, int x, int y, int w,
                       int mouseX, int mouseY, boolean primaire, Runnable action) {
        boolean survol = Draw.hover(mouseX, mouseY, x, y, w, btnH);

        int fond, bord, texte;
        if (primaire) {
            fond  = survol ? Draw.alpha(Draw.LICHEN, 80) : Draw.alpha(Draw.LICHEN, 52);
            bord  = Draw.LICHEN;
            texte = Draw.FROST;
        } else {
            fond  = survol ? Draw.alpha(Draw.MOSS, 225) : Draw.alpha(Draw.NEEDLE, 205);
            bord  = survol ? Draw.LICHEN_D : Draw.RULE;
            texte = survol ? Draw.FROST : Draw.HAZE;
        }

        Draw.roundRect(ctx, x, y, w, btnH, 3, fond);
        Draw.outline(ctx, x, y, w, btnH, bord);
        Draw.centered(ctx, label, x + w / 2, y + (btnH - 8) / 2, texte);

        hotspots.add(new Hotspot(x, y, w, btnH, action, label));
        return y + btnH + btnGap;
    }

    /* ------------------------------------------------------------------ */
    /* Coin haut droit : compte et pieces                                  */
    /* ------------------------------------------------------------------ */

    private void drawCoinHautDroit(DrawContext ctx, int mouseX, int mouseY) {
        final MinecraftClient mc = this.client;

        // Options, la ou le mockup place l'engrenage.
        int ow = Draw.width("Options") + 18;
        int ox = width - PAD - ow;
        boolean survolO = Draw.hover(mouseX, mouseY, ox, 18, ow, 20);
        Draw.roundRect(ctx, ox, 18, ow, 20, 3,
            survolO ? Draw.alpha(Draw.MOSS, 225) : Draw.alpha(Draw.NEEDLE, 210));
        Draw.outline(ctx, ox, 18, ow, 20, survolO ? Draw.LICHEN_D : Draw.RULE);
        Draw.centered(ctx, "Options", ox + ow / 2, 24, survolO ? Draw.FROST : Draw.HAZE);
        hotspots.add(new Hotspot(ox, 18, ow, 20, new Runnable() {
            public void run() { mc.setScreen(new SettingsScreen(EverGreenScreen.this, mc.options)); }
        }, "Options"));

        // Pastille de compte, a gauche des options.
        String pseudo = pseudoCourant();
        if (pseudo != null) {
            /* Tronque avant de mesurer : ce texte vient du config.json du
               launcher, pas du jeu. Un pseudo hors-ligne demesure ferait
               grandir la pastille jusqu'a sortir de l'ecran par la gauche,
               en recouvrant le bouton Options au passage. */
            pseudo = Draw.truncate(pseudo, 110);
            int pw = Draw.width(pseudo) + 22;
            int px = ox - 8 - pw;
            Draw.roundRect(ctx, px, 18, pw, 20, 3, Draw.alpha(Draw.NEEDLE, 220));
            Draw.outline(ctx, px, 18, pw, 20, Draw.RULE);
            Draw.rect(ctx, px + 7, 24, 7, 7, Draw.LICHEN);      // tete stylisee
            Draw.text(ctx, pseudo, px + 19, 25, Draw.FROST);
        }

        // Solde, sous les deux.
        /* « EverCoins » en toutes lettres : « EC » n'a de sens que pour qui
           connait deja la monnaie, c'est-a-dire pas le joueur qui la
           decouvre au premier lancement. */
        String pieces = CosmeticState.coins() + " EverCoins";
        int cw = Draw.width(pieces) + 18;
        int cxp = width - PAD - cw;
        Draw.roundRect(ctx, cxp, 42, cw, 18, 3, Draw.alpha(Draw.NEEDLE, 200));
        Draw.outline(ctx, cxp, 42, cw, 18, Draw.RULE);
        Draw.centered(ctx, pieces, cxp + cw / 2, 47, Draw.EMBER);
    }

    /**
     * Pseudo affiche, ou null s'il n'est pas connu.
     *
     * Il vient du config.json du launcher, pas de Minecraft. Sur cet ecran
     * il n'y a pas de joueur — client.player est nul, et c'est par lui que
     * le reste du projet obtient le pseudo (voir EverGreenPresence). L'API
     * de session du client l'exposerait, mais sa forme n'est pas confirmee
     * pour la 1.8.9 : ce serait un point d'API devine, pour une decoration.
     */
    private String pseudoCourant() {
        String n = ModManager.pseudo();
        return (n == null || n.length() == 0) ? null : n;
    }

    /* ------------------------------------------------------------------ */
    /* Carte des cosmetiques, en bas a droite                              */
    /* ------------------------------------------------------------------ */

    /**
     * A la place de la carte promotionnelle du mockup : le meme bloc, au
     * meme endroit, mais avec des chiffres vrais plutot qu'une image.
     *
     * On n'affiche rien si le joueur n'a aucune piece — une carte qui
     * annonce zero occupe de la place pour ne rien dire.
     */
    private void drawCarteCosmetiques(DrawContext ctx) {
        int n = CosmeticState.count();
        if (n <= 0) return;

        int w = 150, h = 52;
        int x = width - PAD - w;
        int y = height - 34 - h;

        Draw.roundRect(ctx, x, y, w, h, 3, Draw.alpha(Draw.NEEDLE, 215));
        Draw.outline(ctx, x, y, w, h, Draw.RULE);
        Draw.rect(ctx, x, y, 2, h, Draw.LICHEN);

        Draw.text(ctx, "COLLECTION", x + 12, y + 11, Draw.LICHEN);
        Draw.textNoShadow(ctx, n + (n > 1 ? " pieces" : " piece"), x + 12, y + 25, Draw.FROST);
        Draw.textNoShadow(ctx,
            CosmeticState.has("cape") ? "Cape equipee" : "Aucune cape",
            x + 12, y + 37, Draw.MUTE);
    }

    /* ------------------------------------------------------------------ */
    /* Pied de page                                                        */
    /* ------------------------------------------------------------------ */

    private void drawPied(DrawContext ctx) {
        int cx = centreX();

        /* Une seule ligne. La version du jeu et celle du chargeur figuraient
           ici (« Minecraft fabric-loader-0.19.3-1.8.9 ») : une information de
           diagnostic, utile une fois, affichee a chaque partie sous le nez du
           joueur. Elle reste consultable dans le launcher. */
        Draw.centered(ctx, MARQUE, cx, height - 20, Draw.alpha(Draw.LICHEN, 190));

        // Message passager, dans la bande que drawPile lui laisse libre.
        if (notice != null) {
            if (System.currentTimeMillis() > noticeUntil) {
                notice = null;
            } else {
                Draw.centered(ctx, notice, cx, height - 36, Draw.EMBER);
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


    /**
     * Molette : le rail des serveurs defile.
     *
     * Sans cette surcharge, defiler() n'etait jamais appele et la liste
     * restait figee sur ce qui tenait a l'ecran (voir Molette).
     */
    @Override
    public void handleMouse() {
        super.handleMouse();
        defiler(Molette.crans());
    }

    /** Molette : defilement du rail des serveurs. */
    public void defiler(int crans) {
        if (crans == 0) return;
        railOffset -= crans;
        if (railOffset < 0) railOffset = 0;
        int max = Math.max(0, ModManager.servers().size() - railVisibles());
        if (railOffset > max) railOffset = max;
    }
}
