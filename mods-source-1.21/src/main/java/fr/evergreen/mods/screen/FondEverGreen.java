package fr.evergreen.mods.screen;

/**
 * Le paysage du menu EverGreen : un seul fichier, pour les deux versions.
 *
 * ========================================================================
 * Ce que ce fichier remplace
 * ========================================================================
 *
 * Le fond du menu etait un degrade vertical de deux couleurs. Le commentaire
 * qui l'accompagnait disait : « seul endroit a changer le jour ou le dessin
 * de texture sera confirme en 1.8.9 ».
 *
 * Ce jour etait passe depuis longtemps. `Draw.pastilleCompte` — appele par
 * ce menu meme — dessine le visage du joueur avec
 * `DrawableHelper.drawTexture` et une matrice d'echelle, et cela compile
 * depuis des mois. La limitation etait levee, le commentaire l'ignorait, et
 * c'est lui qui a gele le fond : une limitation perimee coute plus cher
 * qu'une limitation reelle, parce que personne ne la reverifie.
 *
 * Il n'y a pourtant pas d'image ici, et c'est un choix, pas un repli : une
 * image de fond devrait etre produite, livree dans le profil, chargee, mise
 * a l'echelle pour chaque taille de fenetre, et elle serait floue des que
 * l'echelle ne serait pas entiere. Un paysage en BLOCS n'a aucun de ces
 * problemes, se redimensionne exactement, pese zero octet — et Minecraft est
 * fait de blocs. Le decor est donc calcule, pas peint.
 *
 * ========================================================================
 * Pourquoi il ne nomme aucune classe du jeu
 * ========================================================================
 *
 * Pour qu'il n'y en ait qu'UN. Les neuf viseurs ont divergé pendant des mois
 * parce que le meme dessin existait en deux exemplaires ; ce fichier-ci est
 * le meme octet pour octet dans les deux arbres, et
 * `tests/fond-menu.test.js` le refuse autrement.
 *
 * Il ne parle qu'a `Peintre`, une interface a une methode. Consequence utile :
 * le decor se rend hors du jeu, dans une image, par `tools/apercu-fond.js`.
 * La composition se juge donc sur un PNG avant d'aller en jeu, au lieu d'etre
 * decrite dans un message et crue sur parole.
 *
 * ========================================================================
 * Le cout par image, et pourquoi il est compte
 * ========================================================================
 *
 * Chaque rectangle est un appel de dessin, et ce decor est recalcule a chaque
 * image : il n'y a pas de cache, parce qu'un cache invalide est un defaut
 * silencieux de plus et que l'arithmetique ici est negligeable devant les
 * appels de dessin eux-memes.
 *
 * Ce qui compte, c'est donc le NOMBRE de rectangles. `PLAFOND_RECTS` le
 * borne, et le test le mesure sur plusieurs tailles de fenetre : le decor ne
 * peut pas s'alourdir sans que quelqu'un le voie. Quatre mods de la 1.21
 * parcouraient le monde a chaque image sans que personne ne compte ; on
 * compte, maintenant.
 *
 * ========================================================================
 * Lisibilite avant decor
 * ========================================================================
 *
 * Le menu porte du texte sur presque toute sa surface. Un decor qui gagne en
 * presence ce que le texte perd en lisibilite est un mauvais echange : le
 * paysage est donc volontairement sourd — valeurs basses, contrastes faibles
 * — et un voile le calme encore avant que l'ecran n'y pose ses panneaux.
 * C'est aussi pour cela que les astres et les nuages restent loin du centre,
 * ou se posent la marque et la pile de boutons.
 */
public final class FondEverGreen {

    private FondEverGreen() {
    }

    /* ==================================================================== */
    /* Plafond                                                              */
    /* ==================================================================== */

    /**
     * Le nombre maximal de rectangles que `peindre` est autorise a produire.
     *
     * Mesure, pas devine. Avec des pas proportionnels a la largeur, le cout
     * cesse de suivre la resolution :
     *
     *   320x240   229      1920x1080  565
     *   400x300   263      2560x1440  565
     *   854x480   447      3840x2160  598
     *   1280x720  559
     *
     * Le plafond est pose un peu au-dessus du maximum mesure. Il ne sert pas
     * a decrire le decor d aujourd hui mais a faire echouer celui de demain :
     * `tests/fond-menu.test.js` compte pour de vrai, avec un Peintre qui ne
     * fait que compter, et sur toutes ces tailles.
     *
     * A noter : ces largeurs sont des unites d interface, pas des pixels. Le
     * jeu met deja l interface a l echelle, et l ecran y ajoute la sienne —
     * en pratique la valeur recue tourne autour de 400 a 900. Les tailles
     * extremes du tableau ne sont la que pour verifier que rien n y explose.
     */
    public static final int PLAFOND_RECTS = 640;

    /* ==================================================================== */
    /* Palette                                                              */
    /* ==================================================================== */

    /* Le ciel, du haut vers l'horizon. Trois arrets plutot que deux : un
       degrade a deux couleurs donne une bande plate au milieu, et c'est
       justement le milieu qu'on regarde. */
    private static final int CIEL_HAUT = 0xFF080E18;
    private static final int CIEL_MI   = 0xFF13212F;
    private static final int CIEL_BAS  = 0xFF27403D;

    private static final int MONT_LOIN = 0xFF1D2F33;
    private static final int MONT_PRES = 0xFF141F23;
    private static final int SOL       = 0xFF0C1412;
    /* L'arbre lointain : plus sombre que la colline qu'il surmonte, parce
       qu'il se detache sur le ciel et non sur elle. */
    private static final int ARBRE_LOIN = 0xFF0E1719;

    private static final int CLAIR     = 0xFFE9F0EB;
    private static final int NUAGE     = 0xFF9FB3BE;

    /* ==================================================================== */
    /* Entree                                                               */
    /* ==================================================================== */

    /**
     * Peint le decor sur toute la surface donnee.
     *
     * `tempsMs` est une horloge murale en millisecondes. Ce n'est pas le
     * `delta` que le jeu passe au rendu : delta est une fraction de tick, il
     * vaut la meme chose quand le jeu est en pause, et il ne dit rien du
     * temps ecoule. Une animation pilotee par delta s'arreterait donc sur un
     * menu — qui est precisement un ecran de pause.
     *
     * Rien n'est tire au hasard d'une image a l'autre : les positions
     * viennent d'un generateur a graine fixe et d'une fraction de la
     * largeur. Le decor est donc le meme a chaque ouverture, et il se
     * redimensionne sans se recomposer — un paysage qui change de forme
     * quand on agrandit la fenetre se ferait remarquer pour la mauvaise
     * raison.
     */
    public static void peindre(Peintre p, int largeur, int hauteur, long tempsMs) {
        if (p == null || largeur <= 0 || hauteur <= 0) return;

        final int horizon = (int) (hauteur * 0.62f);

        ciel(p, largeur, horizon, hauteur);
        etoiles(p, largeur, horizon, tempsMs);
        lune(p, largeur, horizon);
        nuages(p, largeur, horizon, tempsMs);
        montagnes(p, largeur, horizon);
        collines(p, largeur, horizon, hauteur);
        premierPlan(p, largeur, hauteur);
        voile(p, largeur, hauteur);
    }

    /* ==================================================================== */
    /* Ciel                                                                 */
    /* ==================================================================== */

    /**
     * Le ciel, en bandes.
     *
     * La bande fait quatre pixels, pas un : a un pixel il faudrait une
     * centaine de rectangles pour le seul ciel, et l'oeil ne distingue pas
     * les marches de quatre pixels sur un degrade aussi sourd. C'est le genre
     * d'arbitrage que le plafond de rectangles rend visible.
     */
    private static void ciel(Peintre p, int largeur, int horizon, int hauteur) {
        final int bande = borne(horizon / 110, 4, 10);
        for (int y = 0; y < horizon; y += bande) {
            final float t = horizon <= 1 ? 0f : (float) y / (float) horizon;
            final int c = t < 0.5f
                ? melange(CIEL_HAUT, CIEL_MI, t * 2f)
                : melange(CIEL_MI, CIEL_BAS, (t - 0.5f) * 2f);
            p.rect(0, y, largeur, Math.min(bande, horizon - y), c);
        }
        /* Sous l'horizon, un aplat : les collines vont le recouvrir presque
           entierement, et un second degrade dessous ne serait jamais vu. */
        p.rect(0, horizon, largeur, hauteur - horizon, SOL);
    }

    /* ==================================================================== */
    /* Etoiles                                                              */
    /* ==================================================================== */

    /**
     * Les etoiles, qui scintillent.
     *
     * Elles s'arretent bien au-dessus de l'horizon : plus bas, elles se
     * melangeraient aux lumieres des nuages et a la brume, et un point clair
     * pose sur une montagne ne se lit pas comme une etoile.
     *
     * Le scintillement vient d'une phase propre a chaque etoile. Une phase
     * commune les ferait battre ensemble — un clignotant, pas un ciel.
     */
    private static void etoiles(Peintre p, int largeur, int horizon, long tempsMs) {
        final int combien = Math.min(90, Math.max(24, largeur / 14));
        final int plafond = (int) (horizon * 0.72f);
        if (plafond <= 4) return;

        int graine = 0x5EED;
        for (int i = 0; i < combien; i++) {
            graine = suivant(graine);
            final int x = (int) ((graine & 0xFFFF) / 65536f * largeur);
            graine = suivant(graine);
            final int y = 2 + (int) ((graine & 0xFFFF) / 65536f * (plafond - 2));
            graine = suivant(graine);
            final float phase = (graine & 0xFFFF) / 65536f * 6.2832f;
            graine = suivant(graine);
            final boolean grosse = (graine & 7) == 0;

            /* Une periode tres lente — neuf secondes — et differente par
               etoile, avec une variation d'opacite volontairement FAIBLE :
               les etoiles respirent sans « briller a la suite ». Une forte
               amplitude donnait des rectangles clairs qui s'allumaient tour a
               tour, visibles a l'oeil nu par-dessus le menu. */
            final float cycle = tempsMs / 9000f * 6.2832f + phase;
            final int a = 58 + (int) (16f * (0.5f + 0.5f * (float) Math.sin(cycle)));

            final int taille = grosse ? 2 : 1;
            p.rect(x, y, taille, taille, alpha(CLAIR, a));
        }
    }

    /* ==================================================================== */
    /* Lune                                                                 */
    /* ==================================================================== */

    /**
     * La lune, carree.
     *
     * Carree parce que celle du jeu l'est : une lune ronde ici jurerait avec
     * ce que le joueur voit depuis l'autre cote de l'ecran de menu.
     *
     * Elle se tient dans le tiers droit et assez haut pour ne pas tomber
     * derriere les panneaux du coin — c'est la zone que les deux mises en
     * page laissent libre.
     */
    private static void lune(Peintre p, int largeur, int horizon) {
        final int cote = Math.max(8, Math.min(14, largeur / 80));
        final int x = (int) (largeur * 0.80f);
        final int y = (int) (horizon * 0.22f);

        /* Halo : trois anneaux en transparence decroissante. Des anneaux, pas
           des carres pleins empiles — l'empilement multiplierait l'alpha au
           centre et donnerait une tache plus claire que la lune elle-meme. */
        for (int k = 3; k >= 1; k--) {
            final int d = k * 4;
            final int a = 16 - k * 4;
            anneau(p, x - d, y - d, cote + d * 2, cote + d * 2, d, alpha(CLAIR, a));
        }
        p.rect(x, y, cote, cote, alpha(CLAIR, 225));

        /* Deux meres, pour que ce ne soit pas un carre blanc. */
        p.rect(x + cote / 4, y + cote / 4, 2, 2, alpha(0xFF8A9AA6, 150));
        p.rect(x + cote - cote / 3, y + cote / 2, 2, 2, alpha(0xFF8A9AA6, 120));
    }

    /** Un contour epais, en quatre rectangles — jamais un carre plein. */
    private static void anneau(Peintre p, int x, int y, int w, int h, int e, int c) {
        if (w <= 0 || h <= 0 || e <= 0) return;
        p.rect(x, y, w, e, c);
        p.rect(x, y + h - e, w, e, c);
        p.rect(x, y + e, e, h - e * 2, c);
        p.rect(x + w - e, y + e, e, h - e * 2, c);
    }

    /* ==================================================================== */
    /* Nuages                                                               */
    /* ==================================================================== */

    /**
     * Les nuages, en dalles qui derivent.
     *
     * Des dalles rectangulaires, comme celles du jeu, et non des amas : la
     * forme est reconnaissable et elle coute trois rectangles.
     *
     * Deux hauteurs, deux vitesses. La parallaxe est ce qui donne la
     * profondeur ; a vitesse egale, deux rangees de nuages ressemblent a une
     * seule rangee epaisse.
     *
     * Le defilement est continu et sans bord visible : chaque dalle reapparait
     * a gauche apres etre sortie a droite, et la periode inclut la largeur de
     * la dalle pour qu'elle ne se teleporte pas devant le joueur.
     */
    private static void nuages(Peintre p, int largeur, int horizon, long tempsMs) {
        rangeeDeNuages(p, largeur, (int) (horizon * 0.34f), 0x1C10D, 4, 34, 11000f, tempsMs);
        rangeeDeNuages(p, largeur, (int) (horizon * 0.52f), 0x2B41F, 3, 24, 19000f, tempsMs);
    }

    private static void rangeeDeNuages(Peintre p, int largeur, int y, int graine0,
                                       int epaisseur, int opacite, float periodeMs,
                                       long tempsMs) {
        final int combien = borne(largeur / 240, 3, 6);
        final int periode = largeur + 320;
        final float avance = (tempsMs % (long) periodeMs) / periodeMs * periode;

        int graine = graine0;
        for (int i = 0; i < combien; i++) {
            graine = suivant(graine);
            final int base = (int) ((graine & 0xFFFF) / 65536f * periode);
            graine = suivant(graine);
            final int w = 60 + (int) ((graine & 0xFFFF) / 65536f * 90);
            graine = suivant(graine);
            final int dy = (int) ((graine & 0xFFFF) / 65536f * 10) - 5;

            int x = (int) ((base + avance) % periode) - 160;

            /* Trois dalles decalees : un nuage du jeu n'est pas un seul bloc,
               et trois suffisent a le dire. */
            p.rect(x, y + dy, w, epaisseur, alpha(NUAGE, opacite));
            p.rect(x + w / 4, y + dy - epaisseur, w / 2, epaisseur,
                   alpha(NUAGE, Math.max(8, opacite - 10)));
            p.rect(x + w / 3, y + dy + epaisseur, w / 3, epaisseur,
                   alpha(NUAGE, Math.max(6, opacite - 16)));
        }
    }

    /* ==================================================================== */
    /* Relief                                                               */
    /* ==================================================================== */

    /**
     * Les montagnes du fond.
     *
     * Elles culminent PLUS HAUT que les collines, et c'est ce qui les rend
     * visibles : au premier essai elles etaient plus basses, et les collines
     * les recouvraient entierement — l'image ne montrait qu'une silhouette la
     * ou le code en tracait deux. Un relief lointain qui ne depasse pas le
     * relief proche n'existe pas a l'ecran, quelle que soit sa couleur.
     *
     * Marche aleatoire bornee, en pas de dix pixels, et les colonnes voisines
     * de meme hauteur sont FUSIONNEES en un seul rectangle : sans cela, une
     * crete plate de deux cents pixels coutait vingt rectangles pour dire ce
     * qu'un seul dit aussi bien.
     */
    private static void montagnes(Peintre p, int largeur, int horizon) {
        relief(p, largeur, horizon, horizon + 2, borne(largeur / 128, 8, 32),
               0x9A17, 62, 26, MONT_LOIN);
    }

    /**
     * Les collines du premier plan, et leurs arbres.
     *
     * Plus basses, plus sombres, et posees PLUS BAS que l'horizon : c'est la
     * difference de valeur jointe au chevauchement qui fait la distance. Une
     * seule des deux ne suffit pas.
     */
    private static void collines(Peintre p, int largeur, int horizon, int hauteur) {
        /* L'origine est declaree UNE fois et passee aux deux : la silhouette
           et les arbres qui s'y posent ne peuvent pas se desaccorder. */
        final int base = horizon + 16;
        final int pas = borne(largeur / 90, 10, 46);
        final int[] cretes = relief(p, largeur, base, hauteur, pas, 0x3C5B, 26, 10, MONT_PRES);
        arbres(p, cretes, largeur, pas, base);
    }

    /**
     * Trace une silhouette en escalier et renvoie la hauteur de chaque pas.
     *
     * Le tableau renvoye sert aux arbres : ils doivent se poser SUR la crete,
     * et recalculer la crete une seconde fois serait la meilleure facon de
     * les voir flotter le jour ou l'une des deux formules changerait.
     */
    private static int[] relief(Peintre p, int largeur, int base, int bas, int pas,
                                int graine0, int amplitude, int creux, int couleur) {
        final int n = largeur / pas + 2;
        final int[] haut = new int[n];

        int graine = graine0;
        int h = creux;
        for (int i = 0; i < n; i++) {
            graine = suivant(graine);
            /* Trois issues : monter, descendre, ou rester. « Rester » est ce
               qui cree les plateaux, et les plateaux sont ce qui fait lire la
               silhouette comme un paysage plutot que comme du bruit. */
            final int d = (graine >>> 8) % 3;
            if (d == 0) h += 2 + ((graine >>> 3) % 3);
            else if (d == 1) h -= 2 + ((graine >>> 5) % 3);
            if (h < 4) h = 4;
            if (h > amplitude) h = amplitude;
            haut[i] = h;
        }

        /* Fusion des pas consecutifs de meme hauteur. */
        int i = 0;
        while (i < n) {
            int j = i;
            while (j + 1 < n && haut[j + 1] == haut[i]) j++;
            final int y = base - haut[i];
            final int x = i * pas;
            final int w = (j - i + 1) * pas;
            p.rect(x, y, Math.min(w, largeur - x + pas), bas - y, couleur);
            i = j + 1;
        }
        return haut;
    }

    /**
     * Quelques arbres sur la crete.
     *
     * Un tronc de deux pixels et trois rangs de feuillage, le plus large en
     * bas : c'est la silhouette d'un chene du jeu, reduite jusqu'a la limite
     * ou elle reste reconnaissable.
     *
     * Ils sont espaces et pris sur un pas sur sept, pour qu'une rangee
     * d'arbres identiques ne devienne pas une cloture.
     *
     * `base` est l'origine que `collines` a employee pour la silhouette.
     * Elle est passee, et non recalculee : deux formules pour une meme
     * origine, c'est la garantie de voir un jour les arbres flotter au-dessus
     * de leur colline sans comprendre pourquoi.
     */
    private static void arbres(Peintre p, int[] cretes, int largeur, int pas, int base) {
        if (cretes == null || cretes.length == 0) return;

        int graine = 0x7A11;
        for (int i = 2; i < cretes.length - 1; i += 7) {
            graine = suivant(graine);
            if ((graine & 3) == 0) continue;   /* un emplacement sur quatre reste nu */

            final int x = i * pas + pas / 2;
            if (x > largeur - 8) break;

            /* Le pied de l'arbre est la crete de SON pas : une moyenne le
               poserait a cote du sol sur les pentes. */
            final int pied = base - cretes[i];
            final int tronc = 5 + ((graine >>> 7) % 3);

            /* En SILHOUETTE, et plus sombre que la colline.
             *
             * Deux essais avant celui-ci. Le premier faisait trois rangs de
             * six pixels : a cette distance ils se lisaient comme du bruit
             * sur la crete. Le second distinguait un tronc clair et un
             * feuillage clair : les troncs sont alors ressortis comme une
             * rangee de poteaux, parce qu'un objet DEVANT un relief plus
             * clair ne peut pas etre plus clair que lui.
             *
             * Ce qui depasse la crete se detache sur le ciel, et ce qui se
             * detache sur le ciel est sombre. Le tronc et le feuillage
             * partagent donc la meme couleur : a dix pixels de haut, les
             * distinguer ne se voit pas et coute deux rectangles. */
            p.rect(x, pied - tronc, 2, tronc + 1, ARBRE_LOIN);
            final int ff = pied - tronc;
            p.rect(x - 4, ff - 4, 10, 5, ARBRE_LOIN);
            p.rect(x - 2, ff - 8, 6, 4, ARBRE_LOIN);
        }
    }

    /**
     * Les sapins du tout premier plan.
     *
     * Ils bordent l'ecran, a gauche et a droite, et laissent le centre
     * entierement libre : c'est la que se posent la marque, la pile de
     * boutons et, en 1.21, le rail. Un decor qui entre dans cette zone
     * oblige a ajouter un fond derriere chaque texte, et on a alors paye
     * deux fois pour une image qu'on ne voit plus.
     *
     * Ils sont tres sombres — presque le noir du bas — parce que leur role
     * n'est pas d'etre vus mais de fermer le cadre : sans eux, la moitie
     * basse est un aplat uni ou le regard ne trouve rien.
     */
    private static void premierPlan(Peintre p, int largeur, int hauteur) {
        final int sol = (int) (hauteur * 0.88f);
        final int bord = Math.max(40, largeur / 7);

        /* Le talus, pose AVANT les sapins pour qu'ils s'y enfoncent.
         *
         * Deux essais. Au premier il n'y en avait pas : les sapins se
         * tenaient au milieu d'un aplat, troncs a nu, sans rien sous eux —
         * un arbre sans sol flotte, et cela se remarque bien avant qu'on
         * sache dire pourquoi.
         *
         * Au second c'etait un rectangle plein, et sa limite superieure
         * tracait une barre nette d'un bord a l'autre de l'ecran. Une ligne
         * parfaitement droite dans un paysage ne se lit pas comme un sol,
         * elle se lit comme un defaut d'affichage.
         *
         * D'ou la meme marche aleatoire que les reliefs du fond, en pas
         * large et en amplitude faible : assez pour que la crete ondule,
         * pas assez pour qu'elle attire l'oeil. */
        relief(p, largeur, sol + 14, hauteur, borne(largeur / 64, 14, 64),
               0x6F2C, 18, 6, 0xFF070C0A);

        int graine = 0x4D1E;
        for (int cote = 0; cote < 2; cote++) {
            for (int k = 0; k < 3; k++) {
                graine = suivant(graine);
                final int dx = (int) ((graine & 0xFFFF) / 65536f * bord);
                graine = suivant(graine);
                final int h = 54 + (int) ((graine & 0xFFFF) / 65536f * 46);
                graine = suivant(graine);
                final int dy = (int) ((graine & 0xFFFF) / 65536f * 26);

                final int x = cote == 0 ? 4 + dx : largeur - 8 - dx;
                /* Le pied plonge sous la crete du talus : un sapin pose
                   dessus se verrait flotter des que la crete ondule. */
                sapin(p, x, sol + 18 + dy, h);
            }
        }
    }

    /**
     * Un sapin en silhouette : un tronc, et des rangs qui s'elargissent vers
     * le bas. Les rangs sont calcules, pas enumeres, pour que la hauteur
     * puisse varier sans qu'on reecrive la forme a chaque fois.
     */
    private static void sapin(Peintre p, int x, int pied, int h) {
        if (h < 20) return;
        final int rangs = Math.max(4, h / 14);
        final int pas = h / rangs;

        p.rect(x - 1, pied - pas, 3, pas + 2, 0xFF080D0B);
        for (int r = 0; r < rangs; r++) {
            final int y = pied - pas - (r + 1) * pas;
            final float t = (float) r / (float) rangs;        /* 0 en bas */
            final int demi = (int) (3 + (1f - t) * (h / 7f));
            p.rect(x - demi, y, demi * 2 + 1, pas + 1, 0xFF0A110E);
        }
    }

    /* ==================================================================== */
    /* Voile                                                                */
    /* ==================================================================== */

    /**
     * Ce qui calme le decor.
     *
     * Un voile uniforme sur tout l'ecran, puis un renforcement vers le bas ou
     * se trouvent le pied de page et la carte de collection. Sans lui, le
     * texte blanc du menu passe sur un ciel clair et sur une crete sombre dans
     * la meme ligne, et c'est illisible aux deux endroits.
     */
    private static void voile(Peintre p, int largeur, int hauteur) {
        p.rect(0, 0, largeur, hauteur, alpha(0xFF000000, 64));

        final int depart = (int) (hauteur * 0.70f);
        final int bande = borne(hauteur / 120, 6, 14);
        for (int y = depart; y < hauteur; y += bande) {
            final float t = (float) (y - depart) / (float) Math.max(1, hauteur - depart);
            p.rect(0, y, largeur, Math.min(bande, hauteur - y),
                   alpha(0xFF000000, (int) (10 + 60 * t)));
        }
    }

    /* ==================================================================== */
    /* Outils                                                               */
    /* ==================================================================== */

    /**
     * Borne une valeur deduite de la taille de la fenetre.
     *
     * Tous les pas du decor passent par ici, et c est ce qui empeche le cout
     * de suivre la resolution. Mesure avant : 398 rectangles en 854x480, 942
     * en 2560x1440 — un fond qui coute deux fois plus cher parce que l ecran
     * est plus grand, alors qu il montre exactement la meme chose.
     *
     * Avec des pas proportionnels, le paysage se met a l echelle au lieu de
     * gagner en detail : c est aussi ce qu on veut a l oeil, un relief trace
     * en pas de dix pixels devenant du grain sur un grand ecran.
     */
    private static int borne(int v, int mini, int maxi) {
        return v < mini ? mini : (v > maxi ? maxi : v);
    }

    /** Generateur deterministe : un xorshift de 32 bits, sans etat global. */
    private static int suivant(int x) {
        x ^= x << 13;
        x ^= x >>> 17;
        x ^= x << 5;
        return x == 0 ? 0x2545F491 : x;
    }

    private static int melange(int a, int b, float t) {
        if (t < 0f) t = 0f;
        if (t > 1f) t = 1f;
        final int aa = (int) (((a >>> 24) & 0xFF) + (((b >>> 24) & 0xFF) - ((a >>> 24) & 0xFF)) * t);
        final int rr = (int) (((a >>> 16) & 0xFF) + (((b >>> 16) & 0xFF) - ((a >>> 16) & 0xFF)) * t);
        final int gg = (int) (((a >>> 8) & 0xFF) + (((b >>> 8) & 0xFF) - ((a >>> 8) & 0xFF)) * t);
        final int bb = (int) ((a & 0xFF) + ((b & 0xFF) - (a & 0xFF)) * t);
        return (aa << 24) | (rr << 16) | (gg << 8) | bb;
    }

    private static int alpha(int couleur, int a) {
        if (a < 0) a = 0;
        if (a > 255) a = 255;
        return (couleur & 0x00FFFFFF) | (a << 24);
    }
}
