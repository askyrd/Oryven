package fr.evergreen.mods.screen;

import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.ModManager;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.screen.multiplayer.MultiplayerScreen;
import net.minecraft.client.gui.screen.option.OptionsScreen;
import net.minecraft.client.gui.screen.world.SelectWorldScreen;
import net.minecraft.text.Text;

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
 */
public class EverGreenScreen extends Screen {

    /* Disposition, en pixels d'interface. */
    private static final int RAIL_W = 172;
    /* Plus de colonne a droite : le centre va jusqu'au bord, moins la
       marge qui laisse respirer l'identite posee la-haut. */
    private static final int SIDE_W = 24;
    private static final int PAD = 14;

    private final Screen parent;

    /**
     * Sommes-nous ouverts EN PARTIE, ou sur le menu-titre ?
     *
     * Cet ecran a ete ecrit comme menu-titre, et trois de ses comportements
     * en decoulent : pas de pause, Echap ne ferme rien, et la pile propose
     * « Multijoueur », « SOLO » et « Quitter ». Tout cela est juste tant
     * qu'aucune partie ne tourne.
     *
     * La 1.8.9 a montre ce que donne leur conjonction des qu'on ouvre ce
     * meme ecran depuis le jeu : le monde continue de tourner, Echap ne rend
     * pas la main, et la seule sortie visible abandonne le serveur. Le
     * raccourci qui vient d'etre ajoute ouvre justement cet ecran en partie ;
     * sans ce test, il aurait importe le piege tel quel.
     */
    private boolean enPartie() {
        return this.client != null && this.client.world != null;
    }

    /** Zones cliquables, reconstruites a chaque disposition. */
    private final List<Hotspot> hotspots = new ArrayList<>();

    private record Hotspot(int x, int y, int w, int h, Runnable action, String label) {
    }

    /** Element du rail de navigation. */
    private record RailItem(String label, Runnable action, boolean active) {
    }

    /** Message passager affiche en bas, pour les entrees sans ecran en jeu. */
    private String notice = null;
    private long noticeUntil = 0;

    public EverGreenScreen(Screen parent) {
        super(Text.literal("EverGreen"));
        this.parent = parent;
    }

    /* ------------------------------------------------------------------ */
    /* Cycle de vie                                                        */
    /* ------------------------------------------------------------------ */

    @Override
    protected void init() {
        hotspots.clear();
    }

    /**
     * Sur le menu-titre : pas de pause, il n'y a pas de partie en cours, et
     * renvoyer true ferait clignoter l'ecran de pause par-dessus.
     *
     * EN PARTIE : pause, comme devant tout autre ecran. Sans cela le monde
     * continue de tourner pendant qu'on regle ses cosmetiques — on prend des
     * degats, on tombe, on se fait tuer devant un menu.
     */
    @Override
    public boolean shouldPause() {
        return enPartie();
    }

    /**
     * Sur le menu-titre, Echap ne doit rien fermer : ce serait revenir a rien
     * du tout, puisqu'il n'y a aucun ecran en dessous au demarrage du jeu.
     *
     * EN PARTIE il y en a un, et Echap doit RENDRE LA MAIN. L'avaler
     * enfermerait le joueur sur ce menu, ou la seule autre sortie visible
     * serait un bouton qui quitte le serveur.
     */
    @Override
    public boolean shouldCloseOnEsc() {
        return enPartie();
    }

    /* ------------------------------------------------------------------ */
    /* Rendu                                                               */
    /* ------------------------------------------------------------------ */

    /**
     * Rendu a une echelle plus fine que celle du jeu.
     *
     * Sans cela, l'ecran se composait dans l'unite de mesure du reglage
     * « Interface » du joueur : a l'echelle 3 ou 4, le rail de navigation
     * mordait sur la colonne centrale, les deux panneaux de droite se
     * recouvraient, et les phrases etaient coupees en plein milieu. La mise
     * en page etait juste — c'est l'unite qui ne l'etait pas.
     *
     * `width` et `height` sont reecrits pendant le dessin, puis restaures
     * dans un `finally` : le reste du jeu lit ces deux champs, et les lui
     * laisser fausses ferait deriver tout ce qui suit, y compris apres une
     * exception.
     */
    @Override
    public void render(DrawContext ctx, int mouseX, int mouseY, float delta) {
        final float f = Echelle.facteur(this.width);
        final int largeurReelle = this.width;
        final int hauteurReelle = this.height;

        Echelle.entrer(ctx, f);
        this.width = Echelle.virtuel(largeurReelle, f);
        this.height = Echelle.virtuel(hauteurReelle, f);
        try {
            dessiner(ctx, Echelle.virtuel(mouseX, f), Echelle.virtuel(mouseY, f));
        } finally {
            this.width = largeurReelle;
            this.height = hauteurReelle;
            Echelle.sortir(ctx, f);
        }
    }

    /** Le rendu proprement dit, en coordonnees du repere agrandi. */
    /**
     * Le rendu proprement dit, en coordonnees du repere agrandi.
     *
     * `delta` n'est PAS transmis. Il a traverse cette methode sans etre lu
     * une seule fois, exactement comme dans l'arbre 1.8.9 — la meme chaine
     * cablee d'un seul cote, dans les deux versions. Un parametre qu'on
     * fait suivre sans l'employer laisse croire que quelque chose s'anime
     * ici.
     *
     * Le decor s'anime, lui, mais sur l'horloge murale qu'il lit lui-meme :
     * `delta` est une fraction de tick, il vaut la meme chose quand le jeu
     * est en pause, et un menu EST un ecran de pause.
     */
    private void dessiner(DrawContext ctx, int mouseX, int mouseY) {
        // Les zones cliquables sont reconstruites au rendu, pas a
        // l'initialisation : la fenetre peut etre redimensionnee, et une
        // zone calculee une seule fois deviendrait fausse.
        hotspots.clear();

        drawBackdrop(ctx);
        drawRail(ctx, mouseX, mouseY);
        drawCentre(ctx, mouseX, mouseY);
        drawIdentite(ctx);
        drawFooter(ctx);
    }

    /**
     * Fond : le paysage partage, puis ce qui appartient a cette mise en page.
     *
     * Le decor vient de `FondEverGreen`, qui est le MEME fichier que dans
     * l'arbre 1.8.9 — octet pour octet, et `tests/fond-menu.test.js` le
     * refuse autrement. C'est la lecon des neuf viseurs : un dessin recopie
     * d'un arbre a l'autre finit par diverger, et la seule parade sure
     * n'est pas la discipline mais l'unicite du fichier.
     *
     * Ce qui suit, en revanche, est propre a cet ecran : la vignette borde
     * la zone de CONTENU, entre le rail et la marge droite, et le halo
     * s'aligne sur un centre que la 1.8.9 ne connait pas.
     */
    private void drawBackdrop(DrawContext ctx) {
        final DrawContext c = ctx;
        FondEverGreen.peindre(new Peintre() {
            @Override
            public void rect(int x, int y, int w, int h, int argb) {
                Draw.rect(c, x, y, w, h, argb);
            }
        }, width, height, System.currentTimeMillis());

        /* La vignette, que cet arbre n'avait pas.
         *
         * L'arbre 1.8.9 la pose depuis longtemps, et deux tests l'y exigent
         * avec la raison : « un simple vGradient laisserait un aplat sans
         * profondeur ». Ici il n'y avait que l'aplat — `Draw.hGradient`
         * existait dans cet arbre sans un seul appel, ce qui est la trace
         * habituelle d'un portage arrete a mi-chemin.
         *
         * On borde la zone de CONTENU, pas la fenetre : le rail a gauche et
         * la marge a droite sont peints par-dessus, et assombrir sous eux ne
         * se verrait pas. Le noir est pose en transparence croissante, pas en
         * aplat, sinon les bords deviennent des barres franches.
         */
        final int gauche = RAIL_W;
        final int droite = width - SIDE_W;
        final int marge = Math.max(32, (droite - gauche) / 6);

        /* Sur une fenetre etroite, deux marges peuvent se recouvrir et le
           centre serait alors assombri deux fois — exactement l'aplat qu'on
           evite. On s'abstient plutot que d'assombrir de travers. */
        if (droite - gauche > marge * 2) {
            final int sombre = Draw.alpha(0xFF000000, 90);
            final int rien = Draw.alpha(0xFF000000, 0);
            Draw.hGradient(ctx, gauche, 0, marge, height, sombre, rien);
            Draw.hGradient(ctx, droite - marge, 0, marge, height, rien, sombre);
        }

        // Halo tres discret derriere le centre, pour asseoir le logo.
        int cx = (RAIL_W + width - SIDE_W) / 2;
        Draw.glow(ctx, cx - 120, 40, 240, 120, Draw.ACCENT_T, 4);
    }

    /* ------------------------------------------------------------------ */
    /* Rail de navigation                                                  */
    /* ------------------------------------------------------------------ */

    private void drawRail(DrawContext ctx, int mouseX, int mouseY) {
        Draw.rect(ctx, 0, 0, RAIL_W, height, Draw.alpha(Draw.BG, 235));
        Draw.rect(ctx, RAIL_W - 1, 0, 1, height, Draw.LINE);

        // Marque, en haut du rail
        Draw.text(ctx, "EVERGREEN", PAD, 22, Draw.TEXT);
        Draw.text(ctx, "C L I E N T", PAD, 34, Draw.ACCENT_T);
        Draw.rect(ctx, PAD, 48, 40, 1, Draw.WARN);

        final MinecraftClient mc = this.client;

        /* Liste construite, et non figee par List.of : deux entrees — celle
           qui change de serveur et celle qui ferme le jeu — n'ont pas leur
           place dans un menu de reglages ouvert en pleine partie. Les
           laisser, c'etait poser les seules sorties visibles sur des actions
           qui abandonnent le serveur. */
        List<RailItem> items = new java.util.ArrayList<RailItem>();
        items.add(new RailItem("Accueil", null, true));
        if (!enPartie()) {
            /* NOTRE ecran, et non `MultiplayerScreen` du jeu.
             *
             * Celui du jeu lit `servers.dat` ; le notre lit la liste du
             * launcher. Un joueur qui ajoutait un serveur dans l'onglet
             * Serveurs ne le voyait donc nulle part en jeu — deux listes,
             * aucune passerelle, et rien qui le dise. La 1.8.9 avait son
             * ecran depuis le debut ; c'est cet arbre-ci qui etait en
             * retard. La liste du jeu reste atteignable depuis le notre. */
            items.add(new RailItem("Multijoueur",
                () -> mc.setScreen(new EverGreenMultiplayerScreen(this)), false));
        }
        /* Ces entrees OUVRENT le launcher a la bonne page, au lieu
           d'afficher un message disant qu'il faudrait le faire soi-meme.
           Le launcher se met au premier plan et s'y rend : le geste est
           le meme qu'un clic dans son propre rail.

           On ne reimplemente pas ces pages en jeu. La boutique a son
           catalogue, son apercu 3D, son portefeuille et son barrage de
           licence ; la maintenir DEUX fois voudrait dire qu'une des deux
           versions serait celle qu'on oublie de corriger. */
        /* Les amis se gerent EN JEU depuis la 1.21 : accepter une demande
           en pleine partie ne devrait pas demander de basculer de
           fenetre. La 1.8.9 le faisait deja. Le launcher reste joignable
           depuis l ecran, pour tout ce qu il fait de plus. */
        items.add(new RailItem("Amis",
            () -> mc.setScreen(new EverGreenAmisScreen(this)), false));
        /* Les cosmetiques se CONSULTENT en jeu : ce qu'on porte, et le
           personnage qui le porte. L'achat, lui, reste au launcher — le
           bouton du bas l'y mene. */
        items.add(new RailItem("Cosmetiques",
            () -> mc.setScreen(new EverGreenCosmetiquesScreen(this)), false));
        items.add(new RailItem("Boutique",
            () -> fr.evergreen.mods.LauncherEverGreen.ouvrir("shop", this::showNotice), false));
        /* Les mods se reglent EN JEU, eux : c'est un reglage d'affichage
           qu'on veut juger en regardant l'ecran de jeu, et l'aller-retour
           par le launcher etait le plus couteux de tous. */
        items.add(new RailItem("Mods",
            () -> mc.setScreen(new EverGreenModsScreen(this)), false));
        /* Les shaders aussi : choisir un pack est un geste de reglage, et
           l'aller-retour par le launcher le rendait plus couteux qu'il ne
           vaut. L'ecran ne les APPLIQUE pas — le mod de shaders lit sa
           configuration au demarrage — et il le dit en toutes lettres.
           La 1.8.9 l'avait depuis le debut. */
        items.add(new RailItem("Shaders",
            () -> mc.setScreen(new EverGreenShadersScreen(this)), false));
        items.add(new RailItem("Parametres",
            () -> mc.setScreen(new OptionsScreen(this, mc.options)), false));

        /* En partie il rend la main ; sur le menu-titre il ferme Minecraft.
           Le meme libelle pour les deux aurait ete un piege : « Quitter »
           au-dessus d'une partie en cours se lit « quitter la partie », et il
           fermait le jeu entier. */
        if (enPartie()) {
            items.add(new RailItem("Retour au jeu", () -> mc.setScreen(parent), false));
        } else {
            items.add(new RailItem("Quitter", () -> mc.scheduleStop(), false));
        }

        int y = 76;
        for (RailItem item : items) {
            final int h = 26;
            boolean hovered = Draw.hover(mouseX, mouseY, 8, y, RAIL_W - 16, h);

            if (item.active()) {
                Draw.roundRect(ctx, 8, y, RAIL_W - 16, h, 3, Draw.alpha(Draw.ACCENT_T, 26));
                Draw.rect(ctx, 8, y, 2, h, Draw.ACCENT_T);
            } else if (hovered) {
                Draw.roundRect(ctx, 8, y, RAIL_W - 16, h, 3, Draw.alpha(Draw.TEXT, 14));
            }

            int colour = item.active() ? Draw.ACCENT_T : (hovered ? Draw.TEXT : Draw.TEXT2);
            Draw.text(ctx, item.label().toUpperCase(), 22, y + 9, colour);

            if (item.action() != null) {
                hotspots.add(new Hotspot(8, y, RAIL_W - 16, h, item.action(), item.label()));
            }
            y += 30;
        }

        /* L'identite ne vit plus au pied du rail : elle est passee en haut
           a droite, ou le regard la cherche. Voir drawIdentite. */
    }

    /**
     * Carte de compte et solde, en bas du rail.
     *
     * Le solde vient du fichier ecrit par le launcher. Il n'est pas
     * modifiable ici : acheter en jeu demanderait de rejouer toute la
     * boutique sans clavier confortable, pour un gain nul.
     */
    /**
     * Identite et solde, en haut a DROITE.
     *
     * Ils occupaient deux cartes en bas du rail. Les deux panneaux de droite
     * ayant disparu, ce coin etait vide — et c'est la qu'on regarde pour
     * savoir « qui suis-je et combien ai-je », dans le launcher comme dans
     * tous les clients. Le rail retrouve d'autant sa fonction : naviguer.
     */
    private void drawIdentite(DrawContext ctx) {
        /* Le joueur en partie d'abord, le launcher ensuite.
         *
         * `client.player` est NUL tant qu'aucun monde n'est charge : depuis
         * le menu principal, cet ecran affichait « Joueur » a quelqu'un de
         * parfaitement identifie. Le launcher connait ce pseudo — c'est meme
         * lui qui le donne au jeu. */
        String nom = client != null && client.player != null
            ? client.player.getGameProfile().name()
            : ModManager.pseudo();
        if (nom == null || nom.isEmpty()) nom = "Joueur";

        String pieces = CosmeticState.coins() + " EVER COINS";

        /* Le VISAGE du joueur, pas son nom seul.
         *
         * Le pseudo etait pose nu dans le coin, sans rien qui dise de qui il
         * s'agit : deux comptes se ressemblent a la lecture, un skin non. La
         * pastille porte le visage lu dans le skin que le launcher depose,
         * puis le pseudo, puis la marque du client — c'est ce qui etait
         * demande, et c'est le meme dessin que dans l'ecran multijoueur,
         * parce qu'il vit maintenant dans Draw. */
        final int droite = width - PAD;
        final int H = 24;
        int pw = Draw.largeurPastilleCompte(nom, true);
        Draw.pastilleCompte(ctx, droite - pw, 14, H, nom, true);
        Draw.text(ctx, pieces, droite - Draw.width(pieces), 14 + H + 5, Draw.WARN);
    }

    /* ------------------------------------------------------------------ */
    /* Centre                                                              */
    /* ------------------------------------------------------------------ */

    private void drawCentre(DrawContext ctx, int mouseX, int mouseY) {
        final int left = RAIL_W;
        final int right = width - SIDE_W;
        final int cx = (left + right) / 2;

        /* Ni titre ni phrase d'accueil au centre : « EVERGREEN CLIENT » est
           deja ecrit en haut du rail, a deux centimetres de la. Le repeter
           poussait les boutons vers le bas pour ne rien apprendre. */

        final MinecraftClient mc = this.client;

        /* Multijoueur n'est PAS ici : il a deja son entree dans le rail, a
           gauche. Le proposer aux deux endroits donnait deux chemins vers la
           meme chose et allongeait la colonne sans rien ajouter. */
        /* « SOLO » quitte la partie en cours pour en charger une autre : rien
           a faire dans un menu de reglages ouvert depuis le jeu. Les reglages
           du jeu, eux, gardent tout leur sens. */
        final boolean enJeu = enPartie();

        String[][] entries = enJeu
            ? new String[][] { { "OPTIONS", "Reglages du jeu" } }
            : new String[][] {
                { "SOLO", "Jouer en solo et decouvrir des mondes" },
                { "OPTIONS", "Reglages du jeu" },
              };

        Runnable[] actions = enJeu
            ? new Runnable[] { () -> mc.setScreen(new OptionsScreen(this, mc.options)) }
            : new Runnable[] {
                () -> mc.setScreen(new SelectWorldScreen(this)),
                () -> mc.setScreen(new OptionsScreen(this, mc.options)),
              };

        final int bw = Math.min(360, right - left - PAD * 4);
        final int bh = 44;
        final int bx = cx - bw / 2;
        int by = 70;

        for (int i = 0; i < entries.length; i++) {
            boolean hovered = Draw.hover(mouseX, mouseY, bx, by, bw, bh);

            // Le premier bouton porte l'accent : c'est l'action attendue en
            // arrivant, et la braise est reservee a l'action dans toute la
            // charte EverGreen.
            boolean primary = i == 0;

            Draw.roundRect(ctx, bx, by, bw, bh, 3,
                hovered ? Draw.SURFACE : Draw.BG2);
            Draw.outline(ctx, bx, by, bw, bh,
                primary ? (hovered ? Draw.WARN : Draw.LINE)
                        : (hovered ? Draw.ACCENT : Draw.LINE));

            if (primary) Draw.rect(ctx, bx, by, 2, bh, Draw.WARN);

            Draw.text(ctx, entries[i][0], bx + 16, by + 12,
                      hovered ? Draw.TEXT : Draw.TEXT);
            Draw.text(ctx, entries[i][1], bx + 16, by + 26, Draw.MUTED);

            // Chevron a droite, compose de deux segments.
            int ax = bx + bw - 20, ay = by + bh / 2;
            int arrow = hovered ? Draw.ACCENT_T : Draw.MUTED;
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

    /* Les panneaux « Etat du client » et « Dans le launcher » ont ete
       retires a la demande du proprietaire.

       Ils decrivaient surtout ce qu'on ne peut PAS faire ici — « la boutique
       se regle dans le launcher » — ce qui occupait un quart de l'ecran pour
       dire une absence. L'information utile (cosmetiques possedes, cape
       equipee) a sa place dans l'ecran Cosmetiques, pas en permanence. */

    /** Ligne « libelle .... valeur », alignee a droite. */
    private void row(DrawContext ctx, int x, int y, int w, String key, String value) {
        Draw.textNoShadow(ctx, key, x, y, Draw.MUTED);
        Draw.textNoShadow(ctx, value, x + w - Draw.width(value), y, Draw.TEXT);
    }

    /* ------------------------------------------------------------------ */
    /* Pied de page                                                        */
    /* ------------------------------------------------------------------ */

    /* Mention legale, en anglais comme celle de tous les launchers tiers :
       c'est la formule que Mojang reconnait. */
    private static final String MENTION = "Not affiliated with Mojang AB or Microsoft";

    /**
     * La version du JEU, pas celle du profil lance.
     *
     * `getGameVersion()` rend le nom du profil, c'est-a-dire
     * « fabric-loader-0.19.5-1.21.11 » des qu'un chargeur est installe. C'est
     * une information de diagnostic, utile une fois, affichee a chaque partie
     * sous le nez du joueur — la 1.8.9 l'avait deja retiree pour cette raison.
     *
     * On retient donc ce qui suit le dernier tiret quand la chaine porte la
     * marque d'un profil de chargeur, et on laisse le reste intact : une
     * version nue comme « 1.21.11 » ne contient pas ce motif et traverse
     * cette fonction sans changer.
     */
    private String versionPropre() {
        String brut = (client != null && client.getGameVersion() != null)
            ? client.getGameVersion() : "";
        int i = brut.lastIndexOf('-');
        if (i >= 0 && brut.startsWith("fabric-loader-")) {
            return brut.substring(i + 1);
        }
        return brut;
    }

    private void drawFooter(DrawContext ctx) {
        Draw.rect(ctx, RAIL_W, height - 22, width - RAIL_W, 1, Draw.LINE);

        /* La version du jeu ne figure plus ici : c'est une information de
           diagnostic, utile une fois, affichee a chaque partie sous le nez du
           joueur. Elle reste lisible dans le launcher et dans F3. */

        /* La mention legale, a droite, a la place du simple nom du client :
           le jeu est un autre processus que le launcher, et le pied de page
           de celui-ci ne l'y suit pas. C'est le seul endroit d'EverGreen que
           le joueur voie une fois en jeu. */
        String right = "EverGreen Client · " + MENTION;
        Draw.textNoShadow(ctx, right, width - Draw.width(right) - PAD, height - 15, Draw.MUTED);

        // Message passager, au centre
        if (notice != null) {
            if (System.currentTimeMillis() > noticeUntil) {
                notice = null;
            } else {
                int cx = (RAIL_W + width) / 2;
                Draw.centered(ctx, notice, cx, height - 40, Draw.WARN);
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
     * Le clic, nouvelle forme.
     *
     * La signature etait `(double x, double y, int bouton)`. En 1.21.11 les
     * trois valeurs sont reunies dans un enregistrement `Click`, et un
     * second parametre dit si le clic est DOUBLE. Les accesseurs de Click
     * sont `x()`, `y()` et `button()` — la position n'est donc pas perdue,
     * seulement rangee autrement.
     *
     * Conserver l'ancienne signature aurait ete pire qu'une erreur de
     * compilation : sans @Override, la methode existerait toujours, ne
     * serait jamais appelee, et l'ecran entier cesserait de repondre aux
     * clics sans qu'aucun message ne le dise.
     */
    @Override
    public boolean mouseClicked(net.minecraft.client.gui.Click click, boolean doubleClic) {
        /* Les coordonnees arrivent dans le repere REEL, alors que les zones
           cliquables ont ete calculees dans le repere agrandi du rendu. Sans
           cette conversion, les clics tombent a cote de ce qu'on voit —
           d'autant plus loin qu'on s'eloigne du coin haut gauche, ce qui rend
           le defaut deroutant : le haut du menu repond, le bas non. */
        final float f = Echelle.facteur(this.width);
        final double mouseX = click.x() / f;
        final double mouseY = click.y() / f;

        if (click.button() != 0) return super.mouseClicked(click, doubleClic);

        // Parcours en ordre inverse : les zones ajoutees en dernier sont
        // dessinees par-dessus, elles doivent donc recevoir le clic en
        // premier si deux se chevauchaient.
        for (int i = hotspots.size() - 1; i >= 0; i--) {
            Hotspot h = hotspots.get(i);
            if (!Draw.hover(mouseX, mouseY, h.x(), h.y(), h.w(), h.h())) continue;

            try {
                h.action().run();
            } catch (Exception e) {
                // Un bouton fautif ne doit pas fermer le menu ni figer le
                // jeu : on signale et on reste sur place.
                EverGreenModsEntrypoint.LOGGER.warn(
                    "Action « {} » en echec.", h.label(), e);
                showNotice("Action indisponible.");
            }
            return true;
        }
        return super.mouseClicked(click, doubleClic);
    }
}
