package fr.evergreen.mods;

import fr.evergreen.mods.compat.DrawContext;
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
    public static int couleurFond = 0xB4262630;   // verre depoli facon iOS 26 : gris moyen translucide, 50 %

    /** Espacement entre le texte et le bord du fond. */
    public static int espaceH = 9;
    public static int espaceV = 5;

    /** Coins arrondis. 0 rend un rectangle franc. */
    public static int rayon = 13;   // grands coins, facon iOS 26

    /**
     * Crochets autour de la valeur : « [ 120 ] ».
     *
     * Eteints par defaut. Ils sont une signature esthetique, pas une aide a
     * la lecture — et ce qui n'aide pas a lire n'a pas a etre impose.
     */
    public static boolean crochets = false;
    public static int couleurCrochets = 0xFF6E7B75;

    /** Ombre portee sur le texte. Utile meme avec un fond. */
    public static boolean ombre = false;

    /** Liseré vert a gauche de chaque element (signature Oryven). Reglable dans le mod « Fond du HUD ». */
    public static boolean accent = false;

    /**
     * Couleur des libelles, quand un mod separe libelle et valeur.
     *
     * Plus sourde que la valeur, a dessein : dans « FPS 143 », c'est le
     * nombre qu'on lit, le mot ne sert qu'a savoir de quoi il s'agit. Les
     * afficher de la meme facon oblige l'oeil a trier a chaque coup d'oeil.
     */
    public static int couleurLibelle = 0xFFF0F0F4;   // gris secondaire iOS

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
            Draw.roundRing(ctx, x, y, w, h, rayon, Draw.alpha(0xFFFFFFFF, 80));
        }
    }

    public static int hauteurLigne() {
        return 8 + espaceV * 2;
    }

    /* --------------------------------------------------------------- */
    /* Dessin                                                           */
    /* --------------------------------------------------------------- */


    /* ------------------------------------------------------------------ */
    /* Cartes : les lignes empilees se fondent en UN panneau              */
    /* ------------------------------------------------------------------ */

    /* Chaque ligne se declare ici en se dessinant. A l'image suivante, les
       lignes qui se touchent (meme x, bord a bord) forment un groupe : la
       premiere dessinee peint le panneau de tout le groupe, les autres ne
       peignent rien. Le groupe se lit sur l'image PRECEDENTE : un decalage
       d'une image, invisible. */
    private static final int MAXL = 48;
    private static final int[][] cour = new int[MAXL][4];
    private static int nCour = 0;
    private static final int[][] prec = new int[MAXL][4];
    private static final int[] precGroupe = new int[MAXL];
    private static int nPrec = 0;
    private static final int[][] groupes = new int[MAXL][4];
    private static final int[] groupeProprio = new int[MAXL];

    /** Declare une zone (sans la peindre) comme faisant partie de la carte : barre, pied... */
    public static void reserver(int x, int y, int w, int h) {
        if (nCour < MAXL) { cour[nCour][0] = x; cour[nCour][1] = y; cour[nCour][2] = w; cour[nCour][3] = h; nCour++; }
    }

    /** A appeler une fois par image, avant le premier mod du HUD. */
    public static void debutImage() {
        nPrec = nCour;
        for (int i = 0; i < nPrec; i++) { prec[i][0] = cour[i][0]; prec[i][1] = cour[i][1]; prec[i][2] = cour[i][2]; prec[i][3] = cour[i][3]; precGroupe[i] = -1; }
        nCour = 0;
        int ng = 0;
        for (int i = 0; i < nPrec; i++) {
            if (precGroupe[i] >= 0) continue;
            /* Les lignes de la meme colonne, dans l'ordre d'empilement. */
            int g = ng;
            int minY = prec[i][1], maxB = prec[i][1] + prec[i][3], maxW = prec[i][2], proprio = i, compte = 1;
            precGroupe[i] = g;
            boolean change = true;
            while (change) {
                change = false;
                for (int j = 0; j < nPrec; j++) {
                    if (precGroupe[j] >= 0 || prec[j][0] != prec[i][0]) continue;
                    final int haut = prec[j][1], bas = prec[j][1] + prec[j][3];
                    if (haut <= maxB + 4 && bas >= minY - 4) {
                        precGroupe[j] = g;
                        minY = Math.min(minY, haut);
                        maxB = Math.max(maxB, bas);
                        maxW = Math.max(maxW, prec[j][2]);
                        if (j < proprio) proprio = j;
                        compte++;
                        change = true;
                    }
                }
            }
            if (compte < 2) { precGroupe[i] = -1; continue; }
            groupes[g][0] = prec[i][0]; groupes[g][1] = minY; groupes[g][2] = maxW; groupes[g][3] = maxB - minY;
            groupeProprio[g] = proprio;
            ng++;
        }
    }

    /**
     * Declare la ligne et peint son fond, seule ou au sein d'une carte.
     * @return la largeur effective (celle de la carte, si la ligne en fait partie)
     */
    private static int fondGroupe(DrawContext ctx, int x, int y, int w, int h) {
        if (nCour < MAXL) { cour[nCour][0] = x; cour[nCour][1] = y; cour[nCour][2] = w; cour[nCour][3] = h; nCour++; }
        for (int k = 0; k < nPrec; k++) {
            if (prec[k][0] != x || prec[k][1] != y || precGroupe[k] < 0) continue;
            final int g = precGroupe[k];
            if (groupeProprio[g] == k) panneau(ctx, groupes[g][0], groupes[g][1], groupes[g][2], groupes[g][3], couleurFond);
            return Math.max(w, groupes[g][2]);
        }
        panneau(ctx, x, y, w, h, couleurFond);
        return w;
    }

    /* ------------------------------------------------------------------ */
    /* Icones des lignes (9 x 9), choisies d'apres le libelle              */
    /* ------------------------------------------------------------------ */

    private static final int ICONE = 9;

    /** L'icone lisse (planche modicons.png) d'un libelle, ou null. */
    private static String iconeVive(String libelle) {
        if (libelle == null) return null;
        final String l = libelle.toLowerCase(java.util.Locale.ROOT);
        if (l.startsWith("session") || l.startsWith("fps") || l.startsWith("cps")) return "ping";
        if (l.startsWith("inventaire")) return "itemcounter";
        if (l.startsWith("ram") || l.startsWith("memoire") || l.startsWith("m\u00e9moire")) return "memory";
        if (l.startsWith("connect")) return "wifi";
        if (l.startsWith("latence") || l.startsWith("ping")) return "pulse";
        if (l.startsWith("sprint")) return "togglesprint";
        if (l.startsWith("objets")) return "gem";
        return null;
    }

    private static int iconeDe(String libelle) {
        if (libelle == null) return 0;
        final String l = libelle.toLowerCase(java.util.Locale.ROOT);
        if (l.startsWith("session") || l.startsWith("jeu")) return 1;
        if (l.startsWith("inventaire")) return 2;
        if (l.startsWith("ram") || l.startsWith("memoire") || l.startsWith("m\u00e9moire")) return 3;
        if (l.startsWith("connect")) return 4;
        if (l.startsWith("latence") || l.startsWith("ping")) return 5;
        if (l.startsWith("sprint")) return 6;
        if (l.startsWith("objets")) return 7;
        if (l.startsWith("fps") || l.startsWith("cps")) return 1;
        return 0;
    }

    private static void icone(DrawContext c, int sorte, int x, int y, int couleur) {
        switch (sorte) {
            case 1:      // barres
                Draw.rect(c, x + 1, y + 6, 2, 3, couleur); Draw.rect(c, x + 4, y + 3, 2, 6, couleur); Draw.rect(c, x + 7, y, 2, 9, couleur);
                break;
            case 2:      // coffre
                Draw.rect(c, x, y + 1, 9, 1, couleur); Draw.rect(c, x, y + 8, 9, 1, couleur);
                Draw.rect(c, x, y + 1, 1, 8, couleur); Draw.rect(c, x + 8, y + 1, 1, 8, couleur);
                Draw.rect(c, x + 4, y + 1, 1, 8, couleur); Draw.rect(c, x + 1, y, 7, 1, couleur);
                break;
            case 3:      // puce
                Draw.rect(c, x + 1, y + 2, 7, 1, couleur); Draw.rect(c, x + 1, y + 6, 7, 1, couleur);
                Draw.rect(c, x + 1, y + 2, 1, 5, couleur); Draw.rect(c, x + 7, y + 2, 1, 5, couleur);
                for (int i = 0; i < 3; i++) { Draw.rect(c, x + 2 + i * 2, y, 1, 2, couleur); Draw.rect(c, x + 2 + i * 2, y + 7, 1, 2, couleur); }
                break;
            case 4:      // wifi
                Draw.rect(c, x + 3, y + 7, 3, 2, couleur); Draw.rect(c, x + 2, y + 5, 5, 1, couleur);
                Draw.rect(c, x + 1, y + 3, 7, 1, couleur); Draw.rect(c, x, y + 1, 9, 1, couleur);
                break;
            case 5:      // pouls
                Draw.rect(c, x, y + 4, 3, 1, couleur); Draw.rect(c, x + 3, y + 1, 1, 4, couleur);
                Draw.rect(c, x + 4, y + 5, 1, 4, couleur); Draw.rect(c, x + 5, y + 4, 1, 1, couleur);
                Draw.rect(c, x + 6, y + 4, 3, 1, couleur);
                break;
            case 6:      // coureur
                Draw.rect(c, x + 5, y, 2, 2, couleur); Draw.rect(c, x + 4, y + 2, 2, 3, couleur);
                Draw.rect(c, x + 2, y + 3, 2, 1, couleur); Draw.rect(c, x + 6, y + 3, 2, 1, couleur);
                Draw.rect(c, x + 2, y + 5, 2, 1, couleur); Draw.rect(c, x + 1, y + 6, 2, 2, couleur);
                Draw.rect(c, x + 6, y + 5, 2, 1, couleur); Draw.rect(c, x + 7, y + 6, 2, 2, couleur);
                break;
            case 7:      // gemme
                Draw.rect(c, x + 4, y, 1, 1, couleur); Draw.rect(c, x + 3, y + 1, 3, 1, couleur);
                Draw.rect(c, x + 2, y + 2, 5, 1, couleur); Draw.rect(c, x + 1, y + 3, 7, 1, couleur);
                Draw.rect(c, x + 2, y + 4, 5, 1, couleur); Draw.rect(c, x + 3, y + 5, 3, 1, couleur);
                Draw.rect(c, x + 4, y + 6, 1, 1, couleur);
                break;
            default:
                break;
        }
    }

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

        if (fond) totalL = fondGroupe(ctx, x, y, totalL, totalH);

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
        return paire(ctx, x, y, libelle, valeur, couleurValeur, false);
    }

    /** Ligne de carte « Libelle : valeur ». Blanche ; `teintee` la colore toute (Sprint : ON, en vert). */
    public static int paire(DrawContext ctx, int x, int y,
                            String libelle, String valeur, int couleurValeur, boolean teintee) {
        String separateur = " : ";
        int lL = largeur(libelle);
        int lS = largeur(separateur);
        int lV = largeur(valeur);
        final int sorteIcone = iconeDe(libelle);
        final int placeIcone = sorteIcone > 0 ? ICONE + 5 : 0;

        int totalL = lL + lS + lV + espaceH * 2 + placeIcone + 4;
        int totalH = hauteurLigne();

        if (fond) totalL = fondGroupe(ctx, x, y, totalL, totalH);

        final int encre = teintee ? (couleurValeur | 0xFF000000) : couleurLibelle;
        int tx = x + espaceH;
        int ty = y + espaceV;
        if (sorteIcone > 0) {
            final String vive = iconeVive(libelle);
            if (vive == null || !fr.evergreen.mods.screen.IconesVives.dessiner(ctx, vive, tx - 1, y + (totalH - 11) / 2, 11, encre)) {
                icone(ctx, sorteIcone, tx, y + (totalH - ICONE) / 2, encre);
            }
            tx += placeIcone;
        }
        texte(ctx, libelle + separateur + valeur, tx, ty, encre);

        return totalL;
    }

    /** Hauteur d'une ligne portant une icone d'objet. */
    public static final int HAUTEUR_OBJET = 20;

    /** Ligne de carte : icone d'un objet (armure...) puis un texte. */
    public static int ligneObjet(DrawContext ctx, int x, int y, net.minecraft.item.ItemStack pile, String texte, int couleur) {
        int totalL = largeur(texte) + espaceH * 2 + 22;
        final int totalH = HAUTEUR_OBJET;
        if (fond) totalL = fondGroupe(ctx, x, y, totalL, totalH);
        try {
            final MinecraftClient c = MinecraftClient.getInstance();
            com.mojang.blaze3d.platform.GlStateManager.pushMatrix();
            net.minecraft.client.render.DiffuseLighting.enable();
            com.mojang.blaze3d.platform.GlStateManager.enableRescaleNormal();
            c.getItemRenderer().renderInGuiWithOverrides(pile, x + espaceH - 2, y + (totalH - 16) / 2);
            com.mojang.blaze3d.platform.GlStateManager.disableRescaleNormal();
            net.minecraft.client.render.DiffuseLighting.disable();
            com.mojang.blaze3d.platform.GlStateManager.disableLighting();
            com.mojang.blaze3d.platform.GlStateManager.enableBlend();
            com.mojang.blaze3d.platform.GlStateManager.blendFunc(770, 771);
            com.mojang.blaze3d.platform.GlStateManager.color(1.0f, 1.0f, 1.0f, 1.0f);
            com.mojang.blaze3d.platform.GlStateManager.popMatrix();
        } catch (Throwable ignore) {
        }
        texte(ctx, texte, x + espaceH + 18, y + (totalH - 8) / 2, couleur);
        return totalL;
    }

    /** Texte nu, sans fond — pour les mods qui composent leur propre boite. */
    public static void texte(DrawContext ctx, String s, int x, int y, int couleur) {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.textRenderer == null) return;
        /* Draw.opaque : toute la chaine de couleurs du HUD arrive ici
           sans canal alpha, donc techniquement invisible. Voir la note
           sur opaque() dans Draw. */
        /* La police lisse du client (la meme que le lecteur), mesuree par largeur() : plus de debordement. */
        if (ombre) Draw.text(ctx, s, x, y, Draw.opaque(couleur));
        else Draw.textNoShadow(ctx, s, x, y, Draw.opaque(couleur));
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

        if (fond) totalL = fondGroupe(ctx, x, y, totalL, totalH);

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
