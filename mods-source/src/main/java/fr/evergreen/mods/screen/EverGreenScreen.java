package fr.evergreen.mods.screen;

import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.DossiersEverGreen;
import fr.evergreen.mods.Fond;
import fr.evergreen.mods.LauncherEverGreen;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.PortefeuilleEverGreen;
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

    private static final int PAD = 24;

    /* Le rail des serveurs a ete retire de cet ecran.
     *
     * Il affichait une pastille par serveur du launcher, avec une initiale
     * en guise d'icone, et un clic ouvrait l'ecran multijoueur. C'etait un
     * raccourci vers un ecran deja accessible d'un bouton de la pile, au
     * prix d'une colonne permanente a gauche : de la place et du bruit pour
     * une seconde porte vers la meme piece. L'ecran multijoueur, lui, garde
     * son rail — c'est la qu'il sert. */

    /** Pile centrale. Mesures resserrees : l'ecran respire mieux, et la
        reduction automatique de drawPile n'a plus a intervenir aux echelles
        d'interface courantes. */
    /* Mesures reduites a la demande.
     *
     * 430 x 34 remplissait presque toute la largeur utile : la pile
     * ressemblait a un formulaire plein ecran plutot qu'a un menu, et huit
     * boutons de cette taille poussaient le pied de page hors de l'ecran des
     * qu'on jouait en grande echelle d'interface.
     *
     * 300 x 24 laisse respirer les bords, garde une cible confortable a la
     * souris, et fait tenir la pile entiere sans que la logique de
     * resserrement ci-dessous ait a intervenir dans les cas courants. */
    private static final int BTN_W  = 300;
    private static final int BTN_H  = 24;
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
    private static final int LIGNE_NOTICE = 24;

    /** Message passager affiche en bas, pour les entrees sans ecran en jeu. */
    private String notice = null;
    private long noticeUntil = 0;

    public EverGreenScreen(Screen parent) {
        this.parent = parent;
    }

    /**
     * Sommes-nous ouverts EN PARTIE, ou sur le menu-titre ?
     *
     * ----------------------------------------------------------------------
     * Pourquoi cet ecran a deux vies
     * ----------------------------------------------------------------------
     *
     * Il a ete ecrit comme menu-titre, et trois de ses comportements
     * decoulent de cette hypothese : le jeu n'est pas en pause, Echap ne
     * ferme rien, et la pile propose « Solo », « Multijoueur » et
     * « Quitter ». Tout cela est juste quand aucune partie ne tourne.
     *
     * Depuis que MenuPauseMixin l'ouvre aussi depuis le menu de pause, les
     * trois deviennent faux en meme temps, et leur conjonction produisait un
     * piege : le monde continuait de tourner (donc on prenait des degats
     * pendant qu'on reglait ses cosmetiques), Echap ne rendait pas la main,
     * et la SEULE sortie visible etait un bouton — « Solo », « Multijoueur »
     * ou « Quitter » — qui abandonne le serveur. Le joueur venu voir sa
     * boutique se retrouvait deconnecte sur l'ecran multijoueur sans avoir
     * rien demande de tel.
     */
    private boolean enPartie() {
        return this.client != null && this.client.world != null;
    }

    /**
     * A l'ouverture, on demande le solde au launcher.
     *
     * La pastille affichait le chiffre ecrit dans `equipped.json` au
     * lancement : il ne bougeait plus de la partie, pendant que la boutique
     * du meme client — qui, elle, interroge le launcher — en montrait un
     * autre. Deux ecrans, deux verites, et aucun moyen de savoir laquelle
     * etait la bonne.
     *
     * La requete part en tache de fond et la pastille garde son chiffre
     * jusqu'a la reponse : ouvrir le menu ne doit jamais attendre le reseau.
     * `rafraichir()` se protege lui-meme des rafales — `init()` est aussi
     * rappele a chaque redimensionnement de la fenetre.
     */
    @Override
    public void init() {
        super.init();
        PortefeuilleEverGreen.rafraichir();
    }

    /* ------------------------------------------------------------------ */
    /* Cycle de vie                                                        */
    /* ------------------------------------------------------------------ */

    /**
     * Sur le menu-titre : pas de pause, il n'y a pas de partie en cours, et
     * renvoyer true ferait clignoter l'ecran de pause par-dessus.
     *
     * EN PARTIE : pause, comme tout autre ecran du jeu. Sans cela le monde
     * continuait de tourner pendant qu'on regle ses cosmetiques — on prend
     * des degats, on tombe, on se fait tuer devant un menu. En solo, c'est
     * la pause elle-meme qui manquait.
     *
     * Nom reel de la methode en 1.8.9 : shouldPauseGame() (renommee
     * shouldPause() seulement a partir de la refonte plus tardive de Screen).
     */
    @Override
    public boolean shouldPauseGame() {
        return enPartie();
    }

    /* Pas d'equivalent de shouldCloseOnEsc() en 1.8.9 : Screen ne declare
       aucun point d'extension pour ca ici. On traite donc la touche
       directement — voir keyPressed. */

    /**
     * Echap ne fait rien sur cet ecran, et c'est ce qui supprime le
     * clignotement.
     *
     * Le comportement par defaut de Screen en 1.8.9 est d'appeler
     * setScreen(null) : l'ecran est retire immediatement, puis le jeu — sans
     * monde ni ecran — en recree un au battement suivant. Entre les deux, des
     * images sont rendues sans notre menu, et le menu d'origine reapparait le
     * temps d'un souffle. C'est le cycle entier qu'il faut eviter, pas le
     * rattraper : ici, Echap n'a rien a fermer puisqu'il n'y a aucun ecran en
     * dessous.
     *
     * Le reste des touches suit son cours normal.
     */
    @Override
    protected void keyPressed(char caractere, int touche) {
        if (touche == 1) {                       // Echap
            /* En partie, Echap REND LA MAIN. L'avaler ici laissait le joueur
               enferme : aucun ecran en dessous a fermer du point de vue du
               menu-titre, mais en partie il y en a un — le menu de pause
               d'ou l'on vient — et sans cette sortie la seule issue visible
               etait un bouton qui quitte le serveur. */
            if (enPartie()) {
                this.client.setScreen(parent);   // parent null => retour au jeu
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
        /* Rendu a une echelle plus fine que celle du jeu : la police du jeu
           est unique et son corps vient du reglage « Interface » du joueur.
           On dessine donc dans un repere agrandi qu'on reduit a l'affichage
           — le texte occupe moins de place, la mise en page en gagne. Voir
           Echelle. */
        final float f = Echelle.facteur(this.width);
        final int largeurReelle = this.width;
        final int hauteurReelle = this.height;

        Echelle.entrer(f);
        this.width  = Echelle.virtuel(largeurReelle, f);
        this.height = Echelle.virtuel(hauteurReelle, f);
        try {
            dessiner(Echelle.virtuel(mouseX, f), Echelle.virtuel(mouseY, f));
        } finally {
            /* Restaure AVANT de sortir du repere : le reste du jeu lit ces
               deux champs, et les lui laisser fausses ferait deriver tout ce
               qui suit. Dans un finally, pour que ce soit vrai meme si le
               rendu leve. */
            this.width  = largeurReelle;
            this.height = hauteurReelle;
            Echelle.sortir(f);
        }
    }

    /**
     * Le rendu proprement dit, en coordonnees du repere agrandi.
     *
     * `delta` n'est PAS transmis, et son absence est le sujet de ce
     * commentaire : il a traverse cette methode pendant des mois sans etre
     * lu une seule fois. Un parametre qu'on fait suivre sans l'employer
     * laisse croire que quelque chose s'anime ici, et c'est la trace
     * habituelle d'une chaine cablee d'un seul cote.
     *
     * Le decor s'anime bel et bien — nuages, etoiles — mais sur l'horloge
     * murale, et il la lit lui-meme. C'est necessaire : `delta` est une
     * fraction de tick, il vaut la meme chose quand le jeu est en pause, et
     * un menu EST un ecran de pause. Une animation pilotee par delta
     * s'arreterait donc precisement ici.
     */
    private void dessiner(int mouseX, int mouseY) {
        // DrawContext (1.20+) n'existe pas en 1.8.9 : comme HudRenderMixin,
        // on le reconstitue localement plutot que de le recevoir en
        // parametre.
        DrawContext ctx = new DrawContext(new Window(this.client));

        // Les zones cliquables sont reconstruites au rendu, pas une seule
        // fois a l'ouverture : la fenetre peut etre redimensionnee, et une
        // zone calculee une seule fois deviendrait fausse.
        hotspots.clear();

        drawFond(ctx);
        drawMarque(ctx);
        drawPile(ctx, mouseX, mouseY);
        drawCoinHautDroit(ctx, mouseX, mouseY);
        drawCarteCosmetiques(ctx);
        drawPied(ctx);
    }

    /**
     * Fond.
     *
     * ------------------------------------------------------------------
     * Ce qui a change, et ce qui l'avait gele
     * ------------------------------------------------------------------
     *
     * Ce fond etait un degrade de deux couleurs, et le commentaire qui
     * l'accompagnait disait : « seul endroit a changer le jour ou le dessin
     * de texture sera confirme en 1.8.9 ».
     *
     * Ce jour etait passe depuis longtemps. `Draw.pastilleCompte`, appele
     * par cet ecran meme une dizaine de lignes plus bas, dessine le visage
     * du joueur avec `DrawableHelper.drawTexture` et une matrice d'echelle.
     * La limitation etait levee, le commentaire l'ignorait, et c'est lui qui
     * a tenu le fond en l'etat : une limitation perimee coute plus cher
     * qu'une limitation reelle, parce que personne ne la reverifie.
     *
     * Le paysage ne vient pourtant pas d'une image, et c'est un choix : une
     * image devrait etre produite, livree, chargee, redimensionnee pour
     * chaque fenetre, et elle serait floue des que l'echelle ne serait pas
     * entiere. Un decor en BLOCS se redimensionne exactement et ne pese
     * rien. Voir `FondEverGreen`, qui le calcule — un seul fichier pour les
     * deux versions du jeu, et rendable hors du jeu pour etre juge sur une
     * image avant d'y entrer.
     *
     * Ce qui suit le paysage lui appartient en propre : la vignette et la
     * lueur dependent de CETTE mise en page, pile centrale comprise, et
     * n'ont donc rien a faire dans le fichier partage.
     */
    private void drawFond(DrawContext ctx) {
        final DrawContext c = ctx;
        FondEverGreen.peindre(new Peintre() {
            public void rect(int x, int y, int w, int h, int argb) {
                Draw.rect(c, x, y, w, h, argb);
            }
        }, width, height, System.currentTimeMillis());

        /* Vignette : deux degrades horizontaux vers les bords. Le noir est
           pose en transparence croissante, pas en aplat, sinon les bords
           deviennent des barres franches au lieu d'un assombrissement. */
        int sombre = Draw.alpha(0xFF000000, 90);
        int rien   = Draw.alpha(0xFF000000, 0);
        int marge  = Math.max(40, width / 6);
        Draw.hGradient(ctx, 0, 0, marge, height, sombre, rien);
        Draw.hGradient(ctx, width - marge, 0, marge, height, rien, sombre);

        int cx = centreX();
        Draw.glow(ctx, cx - 150, 24, 300, 110, Draw.ACCENT_T, 3);
    }

    /** Axe de la pile centrale : centre de la zone hors rail. */
    private int centreX() {
        return width / 2;
    }

/* ------------------------------------------------------------------ */
    /* Marque                                                              */
    /* ------------------------------------------------------------------ */

    /** Titre de l'ecran, en haut. */
    private static final String MARQUE = "EverGreen Client";

    /** Signature en pied : le studio, pas le produit. */
    private static final String STUDIO = "EverGreen Studio";

    /* Mention legale, en anglais comme celle de tous les launchers tiers :
       c'est la formule que Mojang reconnait, et la traduire n'apporterait
       rien a sa fonction. */
    private static final String MENTION =
        "Not affiliated with Mojang AB or Microsoft";

    private void drawMarque(DrawContext ctx) {
        int cx = centreX();

        Draw.centered(ctx, MARQUE, cx, 56, Draw.TEXT);

        /* La feuille du logo, en escalier. Draw ne trace que des rectangles
           alignes sur les axes : une diagonale se compose. Cinq marches
           suffisent a la lire comme une feuille a cette taille, et rien de
           plus fin ne serait visible. */
        int lx = cx + Draw.width(MARQUE) / 2 + 4;
        for (int k = 0; k < 5; k++) {
            Draw.rect(ctx, lx + k, 52 + k, 3, 3, Draw.ACCENT_T);
        }

        /* Un trait plutot qu'une devise. « PLAY · CREATE · EXPLORE » ne
           disait rien que l'ecran ne montre deja, et poussait toute la pile
           vers le bas pour le repeter a chaque lancement. */
        Draw.rect(ctx, cx - 45, 76, 90, 1, Draw.alpha(Draw.ACCENT_T, 120));
    }

    /* ------------------------------------------------------------------ */
    /* Pile centrale                                                       */
    /* ------------------------------------------------------------------ */

    private void drawPile(DrawContext ctx, int mouseX, int mouseY) {
        final MinecraftClient mc = this.client;
        final int cx = centreX();
        final int bw = Math.min(BTN_W, Math.max(160, width - PAD * 4));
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
        final int hautBande = 104;

        /* Le bas reserve le pied ET la ligne de message. Sans cette seconde
           reserve, « Les cosmetiques se gerent dans le launcher. » se
           dessinait par-dessus le bouton « Quitter » : le message qui
           explique remplacait le bouton qu'il fallait lire. */
        final int basBande  = height - 60 - LIGNE_NOTICE;
        final int bande     = Math.max(0, basBande - hautBande);

        btnH   = BTN_H;
        btnGap = BTN_GAP;
        while (hauteurPile() > bande && (btnH > 20 || btnGap > 3)) {
            if (btnGap > 2) btnGap--;
            else            btnH--;
        }

        /* Centrage vertical dans la bande restante : sur un grand ecran, la
           pile flottait en haut avec un vide sous elle. */
        int by = hautBande + Math.max(0, (bande - hauteurPile()) / 2);

        /* « Solo » et « Multijoueur » n'ont de sens que sur le menu-titre.
           Les laisser en partie, c'est poser deux boutons qui abandonnent le
           serveur au milieu d'un menu ou l'on vient regler ses cosmetiques —
           et, Echap etant avale, c'etaient les seules sorties visibles. Le
           joueur qui voulait voir sa boutique se retrouvait deconnecte sur
           l'ecran multijoueur. Pour quitter reellement, le menu de pause est
           a une touche, avec son bouton de deconnexion habituel. */
        if (!enPartie()) {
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
        }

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

        by = bouton(ctx, "Shaders", bx, by, bw, mouseX, mouseY, false,
            /* Le choix s'ecrit d'ici, mais ne prend effet qu'au prochain
               lancement : le mod de shaders lit sa configuration au
               demarrage. L'ecran le dit, plutot que de laisser le joueur
               conclure que son clic n'a rien fait. */
            new Runnable() { public void run() {
                mc.setScreen(new EverGreenShadersScreen(EverGreenScreen.this)); } });

        by = bouton(ctx, "Cosmetiques", bx, by, bw, mouseX, mouseY, false,
            /* Ce que le joueur POSSEDE, et rien d'autre.
             *
             * Les deux boutons ouvraient le meme ecran — le catalogue
             * entier — au motif que « deux ecrans pour un catalogue et son
             * sous-ensemble n'apporteraient rien ». C'etait vrai tant que le
             * catalogue tenait a l'ecran. Il compte trois cents pieces : y
             * retrouver les seize qu'on possede demande de faire defiler
             * quinze ecrans, ou de savoir qu'un filtre existe.
             *
             * « Cosmetiques » montre desormais le coffre. La boutique, elle,
             * a sa propre porte — et elle mene au launcher, ou les dessins se
             * voient. */
            new Runnable() { public void run() {
                mc.setScreen(new EverGreenBoutiqueScreen(EverGreenScreen.this, true)); } });

        by = bouton(ctx, capturesArmees() ? "Captures — confirmer ?" : "Captures",
            bx, by, bw, mouseX, mouseY, false,
            /* Ouvre le dossier plutot que d'expliquer ou il se trouve. Un
               message qui dit « c'est dans screenshots » laisse le joueur
               chercher le dossier de jeu, qui n'est pas la ou il croit des
               qu'il l'a change dans les options.

               En tache de fond : demarrer l'explorateur prend le temps qu'il
               prend, et ce temps ne doit pas figer le jeu. */
            new Runnable() { public void run() {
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
            } });

        // Seul accent de l'ecran.
        by = bouton(ctx, "BOUTIQUE", bx, by, bw, mouseX, mouseY, true,
            /* La boutique ouvre le LAUNCHER, sur sa page Boutique.
             *
             * Elle vivait ici, et l'ecran en jeu faisait ce qu'il pouvait :
             * des noms, des prix, une grille de texte. Mais quatre-vingt-
             * quatre des trois cents pieces sont des capes ILLUSTREES, dont
             * le dessin est tout l'interet. Une liste de noms ne les vend
             * pas — elle demande d'acheter a l'aveugle.
             *
             * En tache de fond : la requete peut attendre son delai si le
             * launcher a ete ferme, et ce temps ne doit pas figer le jeu. */
            new Runnable() { public void run() {
                showNotice("Ouverture du launcher...");
                Fond.executer("launcher", new Runnable() { public void run() {
                    String erreur = LauncherEverGreen.ouvrir("shop");
                    showNotice(erreur != null ? erreur
                             : "Boutique ouverte dans le launcher.");
                } });
            } });

        /* Detache du reste. L'ecart n'est pas decoratif : c'est ce qui evite
           de le cliquer en visant le bouton du dessus.
           
           En partie il rend la main au jeu ; sur le menu-titre il ferme
           Minecraft. Le meme libelle pour les deux aurait ete un piege :
           « Quitter » au-dessus d'une partie en cours se lit « quitter la
           partie », et il fermait le jeu entier. */
        by += PILE_ECART;
        if (enPartie()) {
            bouton(ctx, "Retour au jeu", bx, by, bw, mouseX, mouseY, false,
                new Runnable() { public void run() { mc.setScreen(parent); } });
        } else {
            bouton(ctx, "Quitter", bx, by, bw, mouseX, mouseY, false,
                new Runnable() { public void run() { mc.scheduleStop(); } });
        }
    }

    /** Nombre de boutons de la pile, et l'ecart qui detache le dernier. */
    private static final int PILE_BOUTONS = 9;   // « Shaders » en plus

    /* En partie, « Solo » et « Multijoueur » ne sont pas poses. Garder le
       compte de neuf y reserverait la hauteur de deux boutons absents : la
       pile se resserrerait sans raison sur les petites fenetres, et se
       centrerait de travers sur les grandes. */
    private static final int PILE_RETIRES_EN_PARTIE = 2;
    private static final int PILE_ECART   = 12;

    /* Mesures effectives du rendu courant, calculees par drawPile a partir de
       la place disponible. Champs plutot que parametres : bouton() est appele
       huit fois et les traverserait tous sans jamais s'en servir autrement. */
    private int btnH   = BTN_H;
    private int btnGap = BTN_GAP;

    /** Hauteur qu'occupe la pile avec les mesures courantes. */
    private int hauteurPile() {
        final int n = PILE_BOUTONS - (enPartie() ? PILE_RETIRES_EN_PARTIE : 0);
        return n * btnH + (n - 1) * btnGap + PILE_ECART;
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
            fond  = survol ? Draw.alpha(Draw.ACCENT_T, 80) : Draw.alpha(Draw.ACCENT_T, 52);
            bord  = Draw.ACCENT_T;
            texte = Draw.TEXT;
        } else {
            fond  = survol ? Draw.alpha(Draw.SURFACE, 225) : Draw.alpha(Draw.BG2, 205);
            bord  = survol ? Draw.ACCENT : Draw.LINE;
            texte = survol ? Draw.TEXT : Draw.TEXT2;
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

    /** Hauteur des pastilles des deux coins. Resserree avec le reste. */
    private static final int COIN_H = 26;

    private void drawCoinHautDroit(DrawContext ctx, int mouseX, int mouseY) {
        final MinecraftClient mc = this.client;

        /* Le compte a GAUCHE, la monnaie et les options a DROITE.
         *
         * Les trois s'entassaient auparavant dans le meme coin, le compte
         * coince entre la monnaie et « Options ». Separer l'identite (qui je
         * suis) de l'avoir et des reglages (ce dont je dispose) laisse
         * respirer les deux, et supprime la troncature du pseudo qui n'etait
         * la que pour eviter que les trois se chevauchent. */
        String pseudo = pseudoCourant();
        if (pseudo != null) {
            pseudo = Draw.truncate(pseudo, 130);

            /* Le visage, le pseudo, la marque — et la largeur deduite du
               contenu, une fois, dans Draw.

               Cet ecran posait le carre sur la ligne 28 et le texte sur la
               29, avec une largeur calculee a part des marges reellement
               employees : il restait huit pixels a gauche et moins deux a
               droite, et le pseudo debordait. Le multijoueur avait sa
               propre version du meme calcul, avec ses propres ecarts. */
            Draw.pastilleCompte(ctx, PAD, 20, COIN_H, pseudo, true);
        }

        /* « EverCoins » en toutes lettres : « EC » n'a de sens que pour qui
           connait deja la monnaie, c'est-a-dire pas le joueur qui la
           decouvre au premier lancement. */
        String pieces = PortefeuilleEverGreen.solde() + " EverCoins";
        int cw  = Draw.width(pieces) + 16;
        int cxp = width - PAD - cw;
        Draw.roundRect(ctx, cxp, 20, cw, COIN_H, 3, Draw.alpha(Draw.BG2, 200));
        Draw.outline(ctx, cxp, 20, cw, COIN_H, Draw.LINE);
        Draw.centered(ctx, pieces, cxp + cw / 2, 29, Draw.WARN);

        // Options, juste sous la monnaie, aligne sur son bord droit.
        int ow = Draw.width("Options") + 16;
        int ox = width - PAD - ow;
        int oy = 20 + COIN_H + 6;
        boolean survolO = Draw.hover(mouseX, mouseY, ox, oy, ow, COIN_H);
        Draw.roundRect(ctx, ox, oy, ow, COIN_H, 3,
            survolO ? Draw.alpha(Draw.SURFACE, 225) : Draw.alpha(Draw.BG2, 210));
        Draw.outline(ctx, ox, oy, ow, COIN_H, survolO ? Draw.ACCENT : Draw.LINE);
        Draw.centered(ctx, "Options", ox + ow / 2, oy + 9, survolO ? Draw.TEXT : Draw.TEXT2);
        hotspots.add(new Hotspot(ox, oy, ow, COIN_H, new Runnable() {
            public void run() { mc.setScreen(new SettingsScreen(EverGreenScreen.this, mc.options)); }
        }, "Options"));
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

        Draw.roundRect(ctx, x, y, w, h, 3, Draw.alpha(Draw.BG2, 215));
        Draw.outline(ctx, x, y, w, h, Draw.LINE);
        Draw.rect(ctx, x, y, 2, h, Draw.ACCENT_T);

        Draw.text(ctx, "COLLECTION", x + 12, y + 11, Draw.ACCENT_T);
        Draw.textNoShadow(ctx, n + (n > 1 ? " pieces" : " piece"), x + 12, y + 25, Draw.TEXT);
        Draw.textNoShadow(ctx,
            CosmeticState.has("cape") ? "Cape equipee" : "Aucune cape",
            x + 12, y + 37, Draw.MUTED);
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
        Draw.centered(ctx, STUDIO, cx, height - 28, Draw.alpha(Draw.ACCENT_T, 190));

        /* Mention legale. Le launcher a la sienne en pied de page, mais le
           jeu est un AUTRE processus : elle ne l'y suit pas, et cet ecran est
           le seul endroit d'EverGreen que le joueur voie une fois en jeu.
           Plus discrete que la ligne du studio — elle doit etre lisible, pas
           encombrante. */
        Draw.centered(ctx, MENTION, cx, height - 16, Draw.alpha(Draw.ACCENT_T, 110));

        // Message passager, dans la bande que drawPile lui laisse libre.
        if (notice != null) {
            if (System.currentTimeMillis() > noticeUntil) {
                notice = null;
            } else {
                Draw.centered(ctx, notice, cx, height - 52, Draw.WARN);
            }
        }
    }

    /* Confirmation du bouton Captures.
     *
     * Ouvrir un explorateur de fichiers fait basculer hors du jeu, souvent
     * en plein ecran : un clic malheureux dans un menu qu'on parcourt a la
     * souris sort le joueur de sa partie sans l'avoir voulu, et le temps de
     * revenir il a pu se faire tuer.
     *
     * Deux temps plutot qu'une fenetre modale : le bouton change de libelle
     * et attend un second clic. Ne rien faire annule — pas de bouton
     * « Annuler » a chercher, pas d'ecran qui s'interpose. */
    private long confirmerCapturesJusqua = 0;

    private static final long DELAI_CONFIRMATION_MS = 4000;

    private boolean capturesArmees() {
        return System.currentTimeMillis() < confirmerCapturesJusqua;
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
    protected void mouseClicked(int mouseXReel, int mouseYReel, int button) {
        /* Les clics arrivent dans le repere du jeu, l'ecran est dessine dans
           le repere agrandi : sans cette conversion ils tomberaient a cote,
           d'autant plus loin qu'on s'ecarte du coin haut gauche. */
        final float f = Echelle.facteur(this.width);
        final int mouseX = Echelle.virtuel(mouseXReel, f);
        final int mouseY = Echelle.virtuel(mouseYReel, f);
        if (button != 0) {
            super.mouseClicked(mouseXReel, mouseYReel, button);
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
        super.mouseClicked(mouseXReel, mouseYReel, button);
    }

    /* Plus de molette ici : le rail des serveurs a ete retire, et c'etait la
       seule chose qui defilait sur cet ecran. Les trois ecrans de listes
       (mods, amis, multijoueur) gardent la leur. */
}
