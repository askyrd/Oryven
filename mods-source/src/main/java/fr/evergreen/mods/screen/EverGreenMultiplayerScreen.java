package fr.evergreen.mods.screen;

import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.compat.DrawContext;
import net.minecraft.client.gui.screen.ConnectScreen;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.util.Window;

import java.util.ArrayList;
import java.util.List;

/**
 * Liste de serveurs EverGreen, en remplacement de l'ecran multijoueur de
 * Minecraft.
 *
 * ------------------------------------------------------------------------
 * D'ou viennent les serveurs
 * ------------------------------------------------------------------------
 *
 * Du config.json du launcher, cle « servers » — exactement le fichier que
 * ModManager lit deja pour savoir quels mods activer, et exactement la
 * liste que l'onglet Serveurs du launcher ecrit.
 *
 * C'est volontaire, et c'est le point important de la conception : il n'y a
 * pas deux listes. Un serveur ajoute dans le launcher apparait ici, un
 * serveur retire disparait, sans synchronisation, sans import, sans risque
 * de divergence. Minecraft garde son propre servers.dat de son cote ; on
 * n'y touche pas et on ne le lit pas.
 *
 * ------------------------------------------------------------------------
 * La mise en page, et d'ou elle vient
 * ------------------------------------------------------------------------
 *
 * Elle reprend le langage visuel du menu EverGreen : un RAIL vertical de
 * pastilles a gauche, un contenu centre, un accent vert sur l'action
 * principale, une pastille de compte en haut a droite, la version en pied.
 *
 * Le rail n'est pas une decoration reprise telle quelle : c'est la liste de
 * serveurs elle-meme. Chaque pastille porte l'initiale du serveur et un
 * point de presence. Le centre montre en grand celui qui est choisi, avec
 * l'adresse complete et un bouton « Rejoindre » qui domine l'ecran.
 *
 * L'ancienne version empilait des lignes larges de la hauteur d'un texte,
 * avec un petit bouton par ligne : lisible, mais sans rapport avec le reste
 * du client.
 *
 * ------------------------------------------------------------------------
 * Le fond : pourquoi il n'y a pas d'image
 * ------------------------------------------------------------------------
 *
 * Le mockup montre un rendu photographique plein ecran. Le dessiner
 * demanderait de LIER une texture puis de tracer un quad texture — deux
 * points d'API dont je n'ai pas pu verifier la forme exacte en 1.8.9 : la
 * compilation de ce projet passe par des declarations RECONSTITUEES
 * (mods-source/tools/make-api-stubs.py), et non par les vraies classes de
 * Minecraft. Ecrire un bouchon pour une methode que je devine reviendrait a
 * me donner raison tout seul : le build passerait, et le jeu leverait un
 * NoSuchMethodError a l'ouverture de l'ecran.
 *
 * CapeTexture montre la moitie verifiee du chemin — ImageIO,
 * NativeImageBackedTexture(BufferedImage) et TextureManager.loadTexture()
 * rendent bien un Identifier, et ces trois noms sont desormais confirmes
 * par un vrai build Gradle contre le jar 1.8.9 mappe. C'est la moitie
 * DESSIN qui manque, et rien dans ce projet ne l'a jamais exercee : la cape
 * est tracee par le rendu de Minecraft, pas par nous.
 *
 * Ce qui a change depuis : le build reel est maintenant possible (voir
 * mods-source/build.sh). Le fond en image n'est donc plus hors de portee —
 * il demande d'ecrire la liaison de texture et le quad, puis de laisser le
 * compilateur trancher. C'est un travail a faire, non plus un inconnu.
 *
 * En attendant le vrai jar pour la confirmer, le fond est construit avec ce
 * qui est verifie : un degrade sombre, une vignette et une lueur derriere le
 * titre. Cela donne la profondeur du mockup sans en avoir l'image. Le point
 * d'accroche est isole dans une seule methode, drawFond().
 *
 * ------------------------------------------------------------------------
 * Pas de ping en jeu, et pourquoi
 * ------------------------------------------------------------------------
 *
 * Un vrai ping demanderait MultiplayerServerListPinger, dont ni le nom ni
 * la forme ne sont confirmes pour la 1.8.9, et qui ouvrirait une connexion
 * par serveur depuis le fil de rendu. Le launcher mesure deja la latence,
 * depuis la meme machine, et l'affiche dans son onglet Serveurs.
 *
 * Le point de presence des pastilles ne pretend donc PAS dire qu'un serveur
 * repond : il marque celui qui est choisi. Un indicateur qui affirmerait
 * « en ligne » sans l'avoir verifie serait pire qu'aucun indicateur.
 *
 * ------------------------------------------------------------------------
 * Ce qui reste a confirmer
 * ------------------------------------------------------------------------
 *
 * ConnectScreen est la seule API de ce fichier qui ne soit pas deja
 * exercee ailleurs dans le projet (voir le commentaire du bouchon dans
 * tools/make-api-stubs.py). Si son nom ou sa signature differe en 1.8.9,
 * le ./gradlew build la refusera — echec bruyant a la compilation, pas
 * panne muette en jeu.
 */
public class EverGreenMultiplayerScreen extends Screen {

    private static final int PAD      = 24;

    /* Rail de gauche : largeur, et taille des pastilles.
     *
     * Les pastilles etaient des carres de 38 portant une initiale. Sur
     * quatre serveurs commencant tous par « play. », cela donnait quatre
     * « P » identiques : un rail qui ne distinguait rien. Elles sont
     * devenues des lignes basses qui portent le NOM du serveur — c'est ce
     * qu'on cherche en les lisant, et cela tient dans moins de hauteur
     * qu'un carre. */
    private static final int RAIL_W   = 150;
    private static final int TILE     = 30;
    private static final int TILE_GAP = 6;

    private final Screen parent;

    private List<String> servers = new ArrayList<String>();
    private int selected = -1;

    /** Premiere pastille affichee, pour les listes plus longues que l'ecran. */
    private int offset = 0;

    private final List<Hotspot> hotspots = new ArrayList<Hotspot>();

    private String notice = null;
    private long noticeUntil = 0;

    /* Java 8 : pas de record. */
    private static final class Hotspot {
        final int x, y, w, h;
        final Runnable action;

        Hotspot(int x, int y, int w, int h, Runnable action) {
            this.x = x; this.y = y; this.w = w; this.h = h; this.action = action;
        }
    }

    public EverGreenMultiplayerScreen(Screen parent) {
        this.parent = parent;
        this.servers = ModManager.servers();
        /* Un serveur choisi d'emblee : le centre de l'ecran n'a de sens que
           s'il montre quelque chose. Sans cela, le joueur arrive sur un
           panneau vide alors que sa liste ne l'est pas. */
        if (!servers.isEmpty()) selected = 0;
    }

    /* ------------------------------------------------------------------ */
    /* Cycle de vie                                                        */
    /* ------------------------------------------------------------------ */

    @Override
    public boolean shouldPauseGame() {
        return false;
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

    /** Le rendu proprement dit, en coordonnees du repere agrandi. */
    /**
     * Le rendu proprement dit, en coordonnees du repere agrandi.
     *
     * `delta` n'est pas transmis : il a traverse cette methode sans etre lu
     * une seule fois. Un parametre qu'on fait suivre sans l'employer laisse
     * croire que quelque chose s'anime ici.
     *
     * Il ne manque a rien : `delta` est une fraction de tick, il vaut la
     * meme chose quand le jeu est en pause, et ces ecrans sont des ecrans de
     * pause. Ce qui s'anime dans le projet — le decor du menu — lit
     * l'horloge murale, pour cette raison precise. L'arbre 1.21 ne le
     * transporte nulle part.
     */
    private void dessiner(int mouseX, int mouseY) {
        DrawContext ctx = new DrawContext(new Window(this.client));

        // Reconstruites a chaque image : la fenetre peut etre redimensionnee,
        // et des zones calculees une seule fois deviendraient fausses.
        hotspots.clear();

        drawFond(ctx);
        drawRail(ctx, mouseX, mouseY);
        drawEntete(ctx);
        drawPanneau(ctx, mouseX, mouseY);
        drawPied(ctx);
        drawNotice(ctx);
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
     * derriere le titre qui porte le regard vers le centre.
     */
    private void drawFond(DrawContext ctx) {
        Draw.vGradient(ctx, 0, 0, width, height, Draw.BG, Draw.BG2);

        /* Vignette : deux degrades horizontaux vers les bords. Le noir est
           pose en transparence croissante, pas en aplat, sinon les bords
           deviennent des barres franches au lieu d'un assombrissement. */
        int sombre = Draw.alpha(0xFF000000, 90);
        int rien   = Draw.alpha(0xFF000000, 0);
        int marge  = Math.max(40, width / 6);
        Draw.hGradient(ctx, 0, 0, marge, height, sombre, rien);
        Draw.hGradient(ctx, width - marge, 0, marge, height, rien, sombre);

        // Lueur derriere le titre, comme sur le menu EverGreen.
        Draw.glow(ctx, RAIL_W + PAD, 30, Math.max(0, width - RAIL_W - PAD * 2), 90,
                  Draw.ACCENT_T, 3);
    }

    /* ------------------------------------------------------------------ */
    /* Rail des serveurs                                                   */
    /* ------------------------------------------------------------------ */

    private int railVisibles() {
        int dispo = height - 86 - 52;          // sous l'entete, au-dessus du pied
        if (dispo <= 0) return 0;
        return Math.max(0, dispo / (TILE + TILE_GAP));
    }

    private void drawRail(DrawContext ctx, int mouseX, int mouseY) {
        Draw.rect(ctx, 0, 0, RAIL_W, height, Draw.alpha(Draw.BG, 235));
        Draw.rect(ctx, RAIL_W - 1, 0, 1, height, Draw.LINE);

        if (servers.isEmpty()) return;

        int visibles = railVisibles();

        /* Borner le defilement ici plutot qu'au moment ou il change : la
           liste peut aussi retrecir (relecture de configuration) ou la
           fenetre s'agrandir, et un offset devenu trop grand afficherait
           un rail vide sans que rien ne l'explique. */
        int maxOffset = Math.max(0, servers.size() - visibles);
        if (offset > maxOffset) offset = maxOffset;
        if (offset < 0) offset = 0;

        /* Les lignes commencent au bord gauche, avec une marge : centrer une
           ligne de texte large comme le rail ne laisserait rien de chaque
           cote. */
        int x = 9;
        int y = 86;
        for (int i = offset; i < servers.size() && i < offset + visibles; i++) {
            drawPastille(ctx, servers.get(i), i, x, y, mouseX, mouseY);
            y += TILE + TILE_GAP;
        }

        // Reperes de defilement, seulement s'il y a vraiment quelque chose
        // au-dela : une fleche qui ne mene nulle part est un mensonge.
        if (offset > 0) {
            Draw.centered(ctx, "▲", RAIL_W / 2, 64, Draw.MUTED);
        }
        if (offset + visibles < servers.size()) {
            Draw.centered(ctx, "▼", RAIL_W / 2, height - 34, Draw.MUTED);
        }
    }

    private void drawPastille(DrawContext ctx, final String addr, final int index,
                              int x, int y, int mouseX, int mouseY) {
        boolean survol = Draw.hover(mouseX, mouseY, x, y, TILE, TILE);
        boolean actif  = index == selected;

        int fond = actif ? Draw.SURFACE
                         : (survol ? Draw.alpha(Draw.SURFACE, 200) : Draw.alpha(Draw.BG2, 210));
        Draw.roundRect(ctx, x, y, TILE, TILE, 3, fond);
        Draw.outline(ctx, x, y, TILE, TILE, actif ? Draw.ACCENT_T : Draw.LINE);

        /* Le NOM, pas une initiale. Les vraies favicones demanderaient de
           pinguer chaque serveur pour recuperer son PNG encode — du reseau
           sur le fil de rendu, et une API non confirmee (voir l'en-tete).
           Le nom, lui, se lit directement dans l'adresse et distingue les
           entrees sans rien interroger. */
        String nom = AdresseServeur.motCle(addr);
        Draw.text(ctx, Draw.truncate(nom, RAIL_W - 22), x + 6, y + (TILE - 8) / 2,
                  actif ? Draw.TEXT : Draw.TEXT2);

        /* Point de choix, a droite de la ligne. Il ne dit pas « en ligne » :
           rien ici n'a interroge le serveur, et l'affirmer serait faux. */
        if (actif) {
            Draw.rect(ctx, x + RAIL_W - 22, y + TILE / 2 - 2, 4, 4, Draw.ACCENT_T);
        }

        hotspots.add(new Hotspot(x, y, RAIL_W - 12, TILE, new Runnable() {
            public void run() { selected = index; }
        }));
    }

    /* ------------------------------------------------------------------ */
    /* Entete                                                              */
    /* ------------------------------------------------------------------ */

    private void drawEntete(DrawContext ctx) {
        int x = RAIL_W + PAD;

        Draw.text(ctx, "MULTIJOUEUR", x, 24, Draw.ACCENT_T);
        Draw.text(ctx, "EverGreen Studio", x, 42, Draw.TEXT);
        Draw.rect(ctx, x, 60, 52, 1, Draw.WARN);

        /* Pastille de compte, en haut a droite comme dans le mockup. Le
           pseudo vient de la session en cours, jamais d'un reglage : c'est
           celui sous lequel le joueur se connectera vraiment. */
        String pseudo = pseudoCourant();
        if (pseudo != null) {
            /* Le visage du joueur et la marque, pas un carre vert : la
               pastille est identique a celle du menu EverGreen, et les deux
               ecrans la tiennent desormais du meme endroit. Mesuree a vide
               pour la poser contre le bord droit — elle se dessine depuis
               son coin gauche. */
            final int H = 26;
            int pw = Draw.largeurPastilleCompte(pseudo, true);
            Draw.pastilleCompte(ctx, width - PAD - pw, 20, H, pseudo, true);
        }
    }

    /**
     * Pseudo affiche dans la pastille, ou null s'il n'est pas connu.
     *
     * Il vient du config.json du launcher, pas de Minecraft. Sur un ecran de
     * menu il n'y a pas de joueur — client.player est nul, et c'est par lui
     * que le reste du projet obtient le pseudo (voir EverGreenPresence).
     * L'API de session du client l'exposerait, mais sa forme n'est pas
     * confirmee pour la 1.8.9 et ce projet ne compile pas contre les vraies
     * classes de Minecraft : ce serait un point d'API devine, pour une
     * decoration.
     */
    private String pseudoCourant() {
        String n = ModManager.pseudo();
        return (n == null || n.length() == 0) ? null : n;
    }

    /* ------------------------------------------------------------------ */
    /* Panneau central                                                     */
    /* ------------------------------------------------------------------ */

    private void drawPanneau(DrawContext ctx, int mouseX, int mouseY) {
        int x = RAIL_W + PAD;
        int w = Math.max(120, width - x - PAD);
        int y = 76;

        if (servers.isEmpty()) {
            Draw.centered(ctx, "Aucun serveur", x + w / 2, height / 2 - 14, Draw.TEXT);
            Draw.centered(ctx, "Ajoute une adresse dans l'onglet Serveurs du launcher.",
                          x + w / 2, height / 2 + 2, Draw.TEXT2);
            bouton(ctx, "Actualiser", x + w / 2 - 50, height / 2 + 22, 100, 22,
                   mouseX, mouseY, false, actualiser());
            return;
        }

        if (selected < 0 || selected >= servers.size()) selected = 0;
        String addr = servers.get(selected);

        /* Carte du serveur choisi. Elle occupe le haut du panneau et porte
           tout ce qu'il faut pour decider : le nom en grand, l'adresse
           complete en dessous. */
        int cardH = 74;
        Draw.roundRect(ctx, x, y, w, cardH, 3, Draw.alpha(Draw.BG2, 215));
        Draw.outline(ctx, x, y, w, cardH, Draw.LINE);
        Draw.rect(ctx, x, y, 2, cardH, Draw.ACCENT_T);

        Draw.text(ctx, Draw.truncate(AdresseServeur.nomAffiche(addr), w - 24),
                  x + 14, y + 18, Draw.TEXT);
        Draw.text(ctx, Draw.truncate(addr, w - 24), x + 14, y + 34, Draw.TEXT2);

        String rang = "Serveur " + (selected + 1) + " sur " + servers.size();
        Draw.text(ctx, rang, x + 14, y + 52, Draw.MUTED);

        /* Action principale : large, verte, seule de son espece. C'est le
           seul element accentue de l'ecran — comme le bouton STORE du
           mockup. Deux accents se neutraliseraient. */
        int by = y + cardH + 14;
        bouton(ctx, "REJOINDRE", x, by, w, 44, mouseX, mouseY, true,
               new Runnable() {
                   public void run() { rejoindre(servers.get(selected)); }
               });

        // Actions secondaires, discretes, sur une meme ligne.
        int sy = by + 52;
        int sw = (w - 8) / 2;
        bouton(ctx, "Actualiser", x, sy, sw, 28, mouseX, mouseY, false, actualiser());
        bouton(ctx, "Retour", x + sw + 8, sy, sw, 28, mouseX, mouseY, false,
               new Runnable() {
                   public void run() { retour(); }
               });

        /* Ancree au BAS de l'ecran, pas a la suite des boutons.
         *
         * Enchainee derriere eux, la ligne d'ajout se dessinait par-dessus le
         * pied de page des que la fenetre etait un peu courte : « ajouter une
         * adresse » et « EverGreen Client · Minecraft 1.8.9 » se
         * chevauchaient, illisibles tous les deux. En partant du bas, elle
         * garde toujours sa place au-dessus du pied. */
        drawAjout(ctx, x, height - 44 - CHAMP_H, w, mouseX, mouseY);
    }

    /* ------------------------------------------------------------------ */
    /* Ajout d'un serveur, sans quitter la partie                          */
    /* ------------------------------------------------------------------ */

    /** Adresse en cours de saisie, et si le champ a le focus. */
    private String saisie = "";
    private boolean saisieActive = false;

    private static final int CHAMP_H = 28;

    /**
     * Champ de saisie et bouton d'ajout.
     *
     * Ajouter un serveur imposait jusqu'ici de quitter la partie, d'ouvrir
     * l'onglet Serveurs du launcher, puis de relancer le jeu. La liste etant
     * unique — le config.json du launcher — l'ecrire d'ici la met a jour
     * partout d'un coup (voir ModManager.ajouterServeur).
     */
    private void drawAjout(DrawContext ctx, int x, int y, int w, int mouseX, int mouseY) {
        final int bw = 96;
        final int cw = w - bw - 6;

        boolean survolC = Draw.hover(mouseX, mouseY, x, y, cw, CHAMP_H);
        Draw.roundRect(ctx, x, y, cw, CHAMP_H, 2, Draw.alpha(Draw.BG, 220));
        Draw.outline(ctx, x, y, cw, CHAMP_H,
            saisieActive ? Draw.ACCENT_T : (survolC ? Draw.ACCENT : Draw.LINE));

        /* Un intitule dans le champ tant qu'il est vide : sans lui, un
           rectangle vide n'annonce pas ce qu'on attend. */
        String affiche = saisie.length() > 0 ? saisie : "ajouter une adresse…";
        int couleur = saisie.length() > 0 ? Draw.TEXT : Draw.MUTED;
        Draw.text(ctx, Draw.truncate(affiche, cw - 12), x + 6, y + (CHAMP_H - 8) / 2, couleur);

        // Curseur clignotant, seulement quand le champ ecoute vraiment.
        if (saisieActive && (System.currentTimeMillis() / 500) % 2 == 0) {
            int cx = x + 6 + Draw.width(Draw.truncate(saisie, cw - 12)) + 1;
            Draw.rect(ctx, cx, y + 4, 1, CHAMP_H - 8, Draw.ACCENT_T);
        }

        hotspots.add(new Hotspot(x, y, cw, CHAMP_H, new Runnable() {
            public void run() { saisieActive = true; }
        }));

        bouton(ctx, "Ajouter", x + cw + 6, y, bw, CHAMP_H, mouseX, mouseY, false,
               new Runnable() { public void run() { validerAjout(); } });
    }

    /** Envoie la saisie au launcher, et rend compte dans les deux cas. */
    private void validerAjout() {
        String addr = saisie.trim();
        if (addr.length() == 0) {
            montrerNotice("Saisis une adresse avant d'ajouter.");
            return;
        }

        String erreur = ModManager.ajouterServeur(addr);
        if (erreur != null) {
            montrerNotice(erreur);
            return;
        }

        /* Le launcher a ecrit : on relit sa liste, on met en avant le serveur
           qui vient d'etre ajoute, et on vide le champ. */
        servers = ModManager.servers();
        int i = servers.indexOf(addr);
        selected = i >= 0 ? i : (servers.isEmpty() ? -1 : servers.size() - 1);
        saisie = "";
        saisieActive = false;
        montrerNotice(AdresseServeur.motCle(addr) + " ajoute a ta liste.");
    }

    /**
     * Saisie au clavier, quand le champ a le focus.
     *
     * En 1.8.9 il n'y a pas de widget de champ texte reutilisable ici : on
     * lit les touches nous-memes. Echap et Entree sont traitees avant tout le
     * reste, sinon Echap fermerait l'ecran en pleine saisie.
     */
    @Override
    protected void keyPressed(char caractere, int touche) {
        if (!saisieActive) {
            /* Hors saisie, Echap revient au menu EverGreen. Le defaut de
               Screen en 1.8.9 est setScreen(null) : l'ecran disparait, le jeu
               en recree un au battement suivant, et le menu d'origine se
               montre entre les deux. */
            if (touche == 1) {
                retour();
                return;
            }
            super.keyPressed(caractere, touche);
            return;
        }

        if (touche == 1) {                    // Echap : on rend la main au champ
            saisieActive = false;
            return;
        }
        if (touche == 28 || touche == 156) {  // Entree (pave principal ou numerique)
            validerAjout();
            return;
        }
        if (touche == 14) {                   // Retour arriere
            if (saisie.length() > 0) saisie = saisie.substring(0, saisie.length() - 1);
            return;
        }

        /* Une adresse tient largement en 120 signes, et c'est aussi la borne
           que l'API locale applique : refuser ici evite de faire saisir un
           texte qui serait rejete a l'envoi. */
        if (saisie.length() < 120 && caractere >= ' ' && caractere != 127) {
            saisie = saisie + caractere;
        }
    }

    /**
     * Relit le config.json du launcher.
     *
     * Utile quand le joueur ajoute un serveur dans le launcher sans fermer
     * le jeu : sans cela il faudrait redemarrer Minecraft pour le voir
     * apparaitre.
     */
    private Runnable actualiser() {
        return new Runnable() {
            public void run() {
                ModManager.loadConfig();
                servers = ModManager.servers();
                selected = servers.isEmpty() ? -1 : 0;
                offset = 0;
                montrerNotice(servers.size() + " serveur(s) charge(s) depuis le launcher.");
            }
        };
    }

    /* ------------------------------------------------------------------ */
    /* Pied                                                                */
    /* ------------------------------------------------------------------ */

    private void drawPied(DrawContext ctx) {
        String s = "EverGreen Client · Minecraft 1.8.9";
        Draw.centered(ctx, s, RAIL_W + (width - RAIL_W) / 2, height - 26, Draw.alpha(Draw.MUTED, 150));
    }

    /* ------------------------------------------------------------------ */
    /* Briques                                                             */
    /* ------------------------------------------------------------------ */

    private void bouton(DrawContext ctx, String label, int x, int y, int w, int h,
                        int mouseX, int mouseY, boolean primaire, Runnable action) {
        boolean survol = Draw.hover(mouseX, mouseY, x, y, w, h);

        int fond;
        int bord;
        int texte;
        if (primaire) {
            fond  = survol ? Draw.alpha(Draw.ACCENT_T, 70) : Draw.alpha(Draw.ACCENT_T, 46);
            bord  = Draw.ACCENT_T;
            texte = Draw.TEXT;
        } else {
            fond  = survol ? Draw.alpha(Draw.SURFACE, 220) : Draw.alpha(Draw.BG2, 200);
            bord  = survol ? Draw.ACCENT_T : Draw.LINE;
            texte = survol ? Draw.TEXT : Draw.ACCENT;
        }

        Draw.roundRect(ctx, x, y, w, h, 3, fond);
        Draw.outline(ctx, x, y, w, h, bord);
        Draw.centered(ctx, label, x + w / 2, y + (h - 8) / 2, texte);

        hotspots.add(new Hotspot(x, y, w, h, action));
    }

    private void drawNotice(DrawContext ctx) {
        if (notice == null) return;
        if (System.currentTimeMillis() > noticeUntil) { notice = null; return; }
        Draw.centered(ctx, notice, RAIL_W + (width - RAIL_W) / 2, height - 34, Draw.WARN);
    }

    private void montrerNotice(String s) {
        notice = s;
        noticeUntil = System.currentTimeMillis() + 3000;
    }

    /* ------------------------------------------------------------------ */
    /* Actions                                                             */
    /* ------------------------------------------------------------------ */

    private void retour() {
        /* On revient au menu EverGreen, jamais au TitleScreen d'origine :
           TitleScreenSwapper le remplacerait aussitot, ce qui produirait un
           aller-retour visible. */
        this.client.setScreen(parent != null ? parent : new EverGreenScreen(null));
    }

    private void rejoindre(String addr) {
        try {
            String hote = AdresseServeur.hote(addr);
            int port = AdresseServeur.port(addr);
            if (hote == null || hote.length() == 0) {
                montrerNotice("Adresse illisible : " + addr);
                return;
            }
            this.client.setScreen(new ConnectScreen(this, this.client, hote, port));
        } catch (Throwable t) {
            /* Une connexion qui echoue ne doit pas emporter l'ecran : le
               joueur doit pouvoir en essayer un autre. */
            EverGreenModsEntrypoint.LOGGER.warn(
                "Connexion a " + addr + " impossible : " + t.getClass().getName()
                + " — " + t.getMessage());
            montrerNotice("Connexion impossible. Voir le journal.");
        }
    }

    /* ------------------------------------------------------------------ */
    /* Entrees                                                             */
    /* ------------------------------------------------------------------ */

    @Override
    protected void mouseClicked(int mouseXReel, int mouseYReel, int button) {
        /* Les clics arrivent dans le repere du jeu, l'ecran est dessine dans
           le repere agrandi : sans cette conversion ils tomberaient a cote,
           d'autant plus loin qu'on s'ecarte du coin haut gauche. */
        final float f = Echelle.facteur(this.width);
        final int mouseX = Echelle.virtuel(mouseXReel, f);
        final int mouseY = Echelle.virtuel(mouseYReel, f);
        if (button != 0) return;

        // Premiere zone touchee : les zones ajoutees en premier gagnent, ce
        // qui met les pastilles au-dessus du fond qui les porte.
        for (Hotspot h : hotspots) {
            if (Draw.hover(mouseX, mouseY, h.x, h.y, h.w, h.h)) {
                try {
                    h.action.run();
                } catch (Throwable t) {
                    EverGreenModsEntrypoint.LOGGER.warn(
                        "Action du menu multijoueur en echec : " + t.getMessage());
                }
                return;
            }
        }
    }


    /**
     * Molette : la liste des serveurs defile.
     *
     * Sans cette surcharge, defiler() n'etait jamais appele et la liste
     * restait figee sur ce qui tenait a l'ecran (voir Molette).
     */
    @Override
    public void handleMouse() {
        super.handleMouse();
        defiler(Molette.crans());
    }

    /** Molette : defilement du rail. */
    public void defiler(int crans) {
        if (crans == 0) return;
        offset -= crans;
        if (offset < 0) offset = 0;
        int max = Math.max(0, servers.size() - railVisibles());
        if (offset > max) offset = max;
    }
}
