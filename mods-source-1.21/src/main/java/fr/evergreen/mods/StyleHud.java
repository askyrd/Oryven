package fr.evergreen.mods;

import net.minecraft.client.gui.DrawContext;
import fr.evergreen.mods.screen.Draw;
import net.minecraft.client.MinecraftClient;

/**
 * L'apparence commune de tous les affichages HUD.
 *
 * ------------------------------------------------------------------------
 * Le probleme
 * ------------------------------------------------------------------------
 *
 * Chaque mod dessinait son texte nu, a la position qu'il voulait, avec la
 * couleur qu'il voulait. Sur une scene claire — neige, desert, ciel — un
 * texte blanc disparait ; sur une scene sombre, un texte sombre aussi.
 * L'ombre portee attenue, elle ne resout pas. Et vingt mods actifs
 * donnaient vingt lignes flottantes sans rapport visuel entre elles.
 *
 * Les clients de reference (Lunar et les autres) resolvent cela de la meme
 * facon depuis toujours : un FOND derriere chaque element. C'est ce qui
 * rend un HUD lisible quel que soit le decor, et ce qui fait qu'une pile
 * d'informations ressemble a un tableau de bord plutot qu'a du texte de
 * debogage.
 *
 * ------------------------------------------------------------------------
 * Ce que fait ce fichier
 * ------------------------------------------------------------------------
 *
 * Il pose UNE apparence, et tous les mods la recoivent sans etre modifies :
 * HudMod.drawString() passe par ici. Un mod n'a rien a savoir du fond, du
 * remplissage ni des crochets.
 *
 * Les reglages reprennent ceux qu'un joueur s'attend a trouver — fond
 * activable et colorable, espacement horizontal et vertical, crochets a
 * couleur separee, ombre — parce que ce sont ceux des clients qu'il
 * connait, pas parce qu'ils sont les seuls possibles.
 *
 * ------------------------------------------------------------------------
 * Ce qui n'est PAS verifiable depuis l'environnement de developpement
 * ------------------------------------------------------------------------
 *
 * Le rendu. Il n'y a ici ni Minecraft ni fenetre : ce fichier compile, ses
 * calculs se testent, mais SON ASPECT ne peut etre juge qu'en jeu. Les
 * valeurs par defaut ci-dessous sont un point de depart raisonne, pas un
 * resultat mesure — elles se regleront en regardant l'ecran.
 */
public final class StyleHud {

    /* --------------------------------------------------------------- */
    /* Reglages                                                         */
    /* --------------------------------------------------------------- */

    /** Fond derriere chaque element. C'est lui qui rend le HUD lisible. */
    public static boolean fond = true;

    /**
     * Noir a 55 % — assez pour detacher le texte de n'importe quel decor,
     * assez transparent pour ne pas masquer le jeu. Les clients de
     * reference tournent autour de cette valeur.
     */
    public static int couleurFond = 0x806E6E73;   // verre depoli facon iOS 26 : gris moyen translucide, 50 %

    /** Espacement entre le texte et le bord du fond. */
    public static int espaceH = 8;
    public static int espaceV = 4;

    /** Coins arrondis. 0 rend un rectangle franc. */
    public static int rayon = 10;   // grands coins, facon iOS 26

    /**
     * Crochets autour de la valeur : « [ 120 ] ».
     *
     * Eteints par defaut. Ils sont une signature esthetique, pas une aide a
     * la lecture — et ce qui n'aide pas a lire n'a pas a etre impose.
     */
    public static boolean crochets = false;
    public static int couleurCrochets = 0xFF6E7B75;

    /** Ombre portee sur le texte. Utile meme avec un fond. */
    public static boolean ombre = true;

    /** Liseré vert a gauche de chaque element (signature Oryven). Reglable dans le mod « Fond du HUD ». */
    public static boolean accent = false;

    /**
     * Couleur des libelles, quand un mod separe libelle et valeur.
     *
     * Plus sourde que la valeur, a dessein : dans « FPS 143 », c'est le
     * nombre qu'on lit, le mot ne sert qu'a savoir de quoi il s'agit. Les
     * afficher de la meme facon oblige l'oeil a trier a chaque coup d'oeil.
     */
    public static int couleurLibelle = 0xFFD8D8DD;   // gris secondaire iOS

    private StyleHud() {
    }

    /* --------------------------------------------------------------- */
    /* Mesures                                                          */
    /* --------------------------------------------------------------- */

    private static int largeur(String s) {
        return Draw.width(s);
    }

    /** Hauteur d'une ligne, fond compris. */
    /** Le fond d'un element : coins arrondis, et le liseré d'accent a gauche s'il est actif. */
    private static void panneau(DrawContext ctx, int x, int y, int w, int h, int couleur) {
        if (rayon > 0) Draw.roundRect(ctx, x, y, w, h, rayon, couleur);
        else           Draw.rect(ctx, x, y, w, h, couleur);
        if (accent && h > 4) Draw.rect(ctx, x, y + 1, 2, h - 2, Draw.ACCENT);
        /* Liseré clair d'un pixel, comme les cartes d'iOS. */
        if (couleur >>> 24 > 0x30 && h > 8) {
            Draw.outline(ctx, x, y, w, h, Draw.alpha(0xFFFFFFFF, 90));
            /* Reflet de verre : un filet clair le long du bord haut, a l'interieur des coins. */
            if (w > 2 * rayon + 2) Draw.rect(ctx, x + rayon, y + 1, w - 2 * rayon, 1, Draw.alpha(0xFFFFFFFF, 110));
        }
    }

    public static int hauteurLigne() {
        return 8 + espaceV * 2;
    }

    /* --------------------------------------------------------------- */
    /* Dessin                                                           */
    /* --------------------------------------------------------------- */

    /**
     * Une ligne complete : fond, crochets eventuels, texte.
     *
     * @return la largeur totale occupee, fond compris — pour qu'un mod qui
     *         dessine plusieurs elements cote a cote sache ou poser le
     *         suivant sans refaire le calcul.
     */
    public static int ligne(DrawContext ctx, int x, int y, String texte, int couleur) {
        if (texte == null || texte.length() == 0) return 0;

        String rendu = crochets ? ("[ " + texte + " ]") : texte;
        int largeurTexte = largeur(rendu);
        int totalL = largeurTexte + espaceH * 2;
        int totalH = hauteurLigne();

        if (fond) panneau(ctx, x, y, totalL, totalH, couleurFond);

        int tx = x + espaceH;
        int ty = y + espaceV;

        if (crochets) {
            /* Les crochets se dessinent separement pour porter leur propre
               couleur — c'est tout leur interet. On les trace donc a part,
               puis le texte entre les deux. */
            String ouvrant = "[ ";
            String fermant = " ]";
            texte(ctx, ouvrant, tx, ty, couleurCrochets);
            texte(ctx, texte, tx + largeur(ouvrant), ty, couleur);
            texte(ctx, fermant, tx + largeur(ouvrant) + largeur(texte), ty, couleurCrochets);
        } else {
            texte(ctx, rendu, tx, ty, couleur);
        }

        return totalL;
    }

    /**
     * Libelle sourd puis valeur vive, sur un seul fond.
     *
     * C'est la forme la plus courante d'un affichage HUD : « FPS 143 »,
     * « CPS 7 », « Ping 24 ms ». La separation des deux couleurs est ce qui
     * permet de lire la valeur sans lire le mot.
     */
    public static int paire(DrawContext ctx, int x, int y,
                            String libelle, String valeur, int couleurValeur) {
        String separateur = " ";
        int lL = largeur(libelle);
        int lS = largeur(separateur);
        int lV = largeur(valeur);

        int totalL = lL + lS + lV + espaceH * 2;
        int totalH = hauteurLigne();

        if (fond) panneau(ctx, x, y, totalL, totalH, couleurFond);

        int tx = x + espaceH;
        int ty = y + espaceV;
        texte(ctx, libelle, tx, ty, couleurLibelle);
        texte(ctx, valeur, tx + lL + lS, ty, couleurValeur);

        return totalL;
    }

    /** Texte nu, sans fond — pour les mods qui composent leur propre boite. */
    public static void texte(DrawContext ctx, String s, int x, int y, int couleur) {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.textRenderer == null) return;
        /* Draw.opaque : toute la chaine de couleurs du HUD arrive ici
           sans canal alpha, donc techniquement invisible. Voir la note
           sur opaque() dans Draw. */
        ctx.drawText(client.textRenderer, s, x, y, Draw.opaque(couleur), ombre);
    }

    /**
     * Barre de progression, avec son libelle a gauche.
     *
     * Pourquoi une barre plutot qu'un pourcentage : « 34 % » demande de lire
     * un nombre puis de le situer ; une barre au tiers remplie se comprend
     * sans lecture. Pour une durabilite d'armure ou une duree d'effet —
     * qu'on surveille du coin de l'oeil pendant qu'il se passe autre chose —
     * c'est la difference entre consulter et voir.
     *
     * Le pourcentage reste affiche a droite : la barre donne l'ordre de
     * grandeur, le nombre donne la precision quand on la veut.
     *
     * @param part 0 a 1. Bornee ici plutot que chez l'appelant : une valeur
     *             hors bornes dessinerait une barre plus large que son fond,
     *             donc un debordement visible a l'ecran.
     * @return largeur totale occupee
     */
    public static int barre(DrawContext ctx, int x, int y, int largeurBarre,
                            String libelle, double part, String valeur, int couleur) {
        if (part < 0) part = 0;
        if (part > 1) part = 1;

        int lL = libelle == null ? 0 : largeur(libelle);
        int lV = valeur == null ? 0 : largeur(valeur);
        int ecart = 4;

        int totalL = espaceH * 2 + lL + (lL > 0 ? ecart : 0)
                   + largeurBarre + (lV > 0 ? ecart + lV : 0);
        int totalH = hauteurLigne();

        if (fond) panneau(ctx, x, y, totalL, totalH, couleurFond);

        int tx = x + espaceH;
        int ty = y + espaceV;

        if (lL > 0) {
            texte(ctx, libelle, tx, ty, couleurLibelle);
            tx += lL + ecart;
        }

        /* La barre est plus fine que la ligne et centree dessus : a pleine
           hauteur elle se confondrait avec le fond du panneau. */
        int hB = 4;
        int by = y + (totalH - hB) / 2;
        Draw.rect(ctx, tx, by, largeurBarre, hB, Draw.alpha(Draw.BG, 200));

        int remplie = (int) Math.round(largeurBarre * part);
        if (remplie > 0) Draw.rect(ctx, tx, by, remplie, hB, couleur);

        tx += largeurBarre;
        if (lV > 0) texte(ctx, valeur, tx + ecart, ty, couleur);

        return totalL;
    }

    /**
     * Pastille d'etat : un mot, une couleur, rien d'autre.
     *
     * Pour les bascules — course automatique, accroupissement, regard libre.
     * Elles n'ont pas de valeur a montrer, seulement un etat, et « Sprint:
     * ON » gaspille la moitie de sa largeur a repeter un mot que la couleur
     * dit deja.
     */
    public static int pastille(DrawContext ctx, int x, int y, String mot, boolean actif) {
        int couleur = actif ? 0xFF7ED67E : 0xFF8B9A93;
        int lM = largeur(mot);
        int totalL = lM + espaceH * 2;
        int totalH = hauteurLigne();

        int teinteFond = actif
            ? Draw.alpha(0xFF7ED67E, 46)
            : couleurFond;

        if (fond || actif) panneau(ctx, x, y, totalL, totalH, teinteFond);
        texte(ctx, mot, x + espaceH, y + espaceV, couleur);
        return totalL;
    }

    /* --------------------------------------------------------------- */
    /* Couleurs d'etat                                                  */
    /* --------------------------------------------------------------- */

    /**
     * Vert / ambre / rouge selon un seuil, pour les valeurs ou « haut »
     * veut dire « bon » (images par seconde, memoire libre).
     *
     * Centralise parce que trois mods s'en servaient avec trois jeux de
     * couleurs differents : le meme etat n'y avait pas la meme teinte, ce
     * qui oblige a apprendre chaque affichage separement.
     */
    public static int selonSeuil(double valeur, double bon, double moyen) {
        /* Les trois teintes viennent de Draw, et non d'ici.
           Ecrites en dur a cet endroit, le HUD et les ecrans
           EverGreen employaient deux verts differents. */
        if (valeur >= bon)   return Draw.VERT;
        if (valeur >= moyen) return Draw.AMBRE;
        return Draw.ROUGE;
    }

    /** Meme chose quand « bas » veut dire « bon » (latence, par exemple). */
    public static int selonSeuilInverse(double valeur, double bon, double moyen) {
        if (valeur <= bon)   return Draw.VERT;
        if (valeur <= moyen) return Draw.AMBRE;
        return Draw.ROUGE;
    }
}
