package fr.evergreen.mods.screen;

import fr.evergreen.mods.compat.DrawContext;
import net.minecraft.client.MinecraftClient;

/**
 * Primitives de dessin pour l'ecran EverGreen.
 *
 * ------------------------------------------------------------------------
 * Ce que Minecraft sait faire, et ce qu'il faut construire
 * ------------------------------------------------------------------------
 *
 * DrawContext ne trace que des rectangles pleins et du texte. Tout le reste
 * — coins arrondis, degrades, lueurs, bordures — se compose a partir de ces
 * deux primitives.
 *
 * Regrouper ces compositions ici plutot que de les repeter dans l'ecran a
 * une raison pratique : un coin arrondi mal fait se remarque immediatement,
 * et le corriger a vingt endroits differents est le meilleur moyen d'en
 * oublier un.
 *
 * Identique a la version 1.21, a un import pres : DrawContext vient ici de
 * fr.evergreen.mods.compat (voir sa documentation) et non de
 * net.minecraft.client.gui, ce type-la n'existant pas en 1.8.9.
 *
 * ------------------------------------------------------------------------
 * Sur les coins arrondis
 * ------------------------------------------------------------------------
 *
 * Un vrai arrondi demanderait un shader ou une texture. On l'approche en
 * retirant des pixels aux quatre coins : a un rayon de deux ou trois
 * pixels, l'oeil lit un arrondi. Au-dela, il verrait un escalier — c'est
 * pourquoi le rayon reste petit partout dans cet ecran.
 */
public final class Draw {

    /* Palette Oryven, en ARGB. Identique a celle du launcher : les deux
       surfaces doivent se lire comme un seul produit, et c'est
       tests/palette-commune.test.js qui les tient — sans lui, les deux
       fichiers ne seraient lus par rien de commun.

       Les noms disent le ROLE, plus la matiere. L'ancienne palette
       s'appelait BARK / NEEDLE / MOSS / LICHEN / EMBER : des noms de foret,
       justes tant que le client s'appelait EverGreen, faux le jour du
       changement de nom. Un jeton LICHEN portant du violet aurait ete,
       trait pour trait, le defaut que ce depot traque.

       DEUX NOMS POUR UNE TEINTE, ET CE N'EST PAS UN DOUBLON. ACCENT vaut
       8,92:1 sur panneau (BG2), ACCENT_T 11,97:1. Le premier REMPLIT, le second se
       LIT. Le renommage a CROISE les suffixes a dessein : LICHEN etait le
       vert CLAIR et LICHEN_D le sourd, donc LICHEN -> ACCENT_T et
       LICHEN_D -> ACCENT. Chaque site d'appel deja ecrit garde ainsi
       exactement sa luminosite, sans qu'il ait fallu en relire cent quinze.

       Ce paragraphe a failli ne rien dire. Le script de bascule renommait
       les jetons dans TOUT le fichier, commentaires compris : on a lu ici,
       pendant une heure, « LICHEN etait le vert clair, donc
       ACCENT_T -> ACCENT_T ». L'explication du renommage s'etait appliquee
       a elle-meme et ne nommait plus rien.

       GOLD est nouveau : EMBER portait TROIS roles — l'action,
       l'avertissement et la monnaie — ce qui passait inapercu tant qu'ils
       etaient tous chauds. Un prix ne se compte pas dans la couleur d'une
       alerte.

       CYAN n'existe plus : il ne servait qu'au point de l'ancienne marque,
       et la marque est devenue Saturne (06/12/2026), dans ses propres
       couleurs. */
    public static final int BG      = 0xFF0D0D0E;
    public static final int BG2     = 0xFF111113;
    public static final int SURFACE = 0xFF17171A;
    public static final int LINE    = 0xFF26262B;
    public static final int ACCENT  = 0xFF7DB8EB;
    public static final int ACCENT_T= 0xFFA9D3F5;
    public static final int WARN    = 0xFFF0B04A;
    public static final int GOLD    = 0xFFF5C451;
    public static final int TEXT    = 0xFFF4F4F5;
    public static final int TEXT2   = 0xFFCFCFD6;
    public static final int MUTED   = 0xFF9C9CA6;

    /* ------------------------------------------------------------------ */
    /* Teintes de SENS                                                     */
    /* ------------------------------------------------------------------ */

    /*
     * Les trois au-dessus disent une hierarchie — vif, sourd, discret. Celles
     * qui suivent disent un ETAT, et elles vivent ici parce qu'elles etaient
     * ailleurs : StyleHud portait ses propres vert, ambre et rouge, ecrits en
     * dur dans selonSeuil(). Les deux surfaces du client employaient donc
     * deux verts differents sans que rien ne le dise.
     *
     * Elles sont desaturees pour la meme raison que le reste de la palette :
     * un rouge pur sur un fond vert sombre vibre, et l'oeil le lit comme une
     * alerte permanente meme quand il ne signale qu'une durabilite a moitie.
     */

    /*
     * Les trois seuils sont ACCORDES en luminance, et ils ne l'etaient pas.
     *
     * Mesure sur la surface du HUD (needle #18211E) :
     *
     *     VERT   #7ED67E   9,26:1
     *     AMBRE  #E8B45E   8,72:1
     *     ROUGE  #E86B6B   5,29:1   <-- le moins visible des trois
     *
     * VERT et AMBRE se tenaient a sept pour cent l'un de l'autre, et ROUGE
     * etait quatre-vingt-huit pour cent plus sombre que VERT. Autrement dit
     * l'etat qu'il faut remarquer le plus etait celui qui se voyait le moins,
     * ce qui est l'inverse de ce qu'on demande a une alarme. Le hasard n'y est
     * pour rien : un rouge sature est intrinsequement sombre — le canal rouge
     * ne compte que pour un cinquieme de la luminance — et personne n'avait
     * mesure.
     *
     * ROUGE est donc eclairci jusqu'a #F2A2A2, soit 8,21:1, et 6,9 % de
     * luminance sous AMBRE — exactement l'ecart qui separe deja VERT d'AMBRE.
     * Il reste un rouge ; il cesse d'etre le plus discret.
     *
     * On ne monte PAS plus haut : a #F5ACAC on egalise les chiffres et l'oeil
     * lit un rose. Un etat se reconnait d'abord a sa teinte.
     */

    /** Tout va bien : au-dessus du seuil, plein, sain. */
    public static final int VERT    = 0xFF7ED67E;
    /** A surveiller : entre les deux seuils. */
    public static final int AMBRE   = 0xFFE8B45E;
    /** A traiter : sous le seuil bas. */
    public static final int ROUGE   = 0xFFF2A2A2;
    /** Une mesure neutre — distance, latence, position. */
    public static final int CIEL    = 0xFF7EC8D6;
    /** Un effet, une magie, une potion. */
    public static final int VIOLET  = 0xFFB48CD4;

    private Draw() {
    }

    /* ------------------------------------------------------------------ */
    /* Rectangles                                                          */
    /* ------------------------------------------------------------------ */

    /** Rectangle plein. */
    public static void rect(DrawContext ctx, int x, int y, int w, int h, int colour) {
        if (w <= 0 || h <= 0) return;
        DrawContext.fill(x, y, x + w, y + h, colour);
    }

    /**
     * Rectangle a coins adoucis.
     *
     * On dessine le corps, puis on ajoute les bandes laterales en les
     * retirant aux coins. Le resultat n'est pas un arc de cercle, mais a ce
     * rayon la difference ne se voit pas.
     */
    public static void roundRect(DrawContext ctx, int x, int y, int w, int h,
                                 int radius, int colour) {
        if (w <= 0 || h <= 0) return;
        int r = Math.min(radius, Math.min(w, h) / 2);

        // Corps central, pleine hauteur
        rect(ctx, x + r, y, w - r * 2, h, colour);
        // Flancs, hauteur reduite du rayon
        rect(ctx, x, y + r, r, h - r * 2, colour);
        rect(ctx, x + w - r, y + r, r, h - r * 2, colour);

        // Coins en vrai quart de cercle : une ligne par pixel de rayon.
        for (int i = 0; i < r; i++) {
            int inset = insetCoin(r, i);
            rect(ctx, x + inset, y + i, r - inset, 1, colour);
            rect(ctx, x + w - r, y + i, r - inset, 1, colour);
            rect(ctx, x + inset, y + h - 1 - i, r - inset, 1, colour);
            rect(ctx, x + w - r, y + h - 1 - i, r - inset, 1, colour);
        }
    }

    /** Decalage horizontal de la rangee i d'un coin de rayon r (cercle). */
    private static int insetCoin(int r, int i) {
        if (r > 0 && r < 64 && i >= 0 && i < r) {
            int[] t = CACHE_COIN[r];
            if (t == null) {
                t = new int[r];
                for (int k = 0; k < r; k++) t[k] = calculerInset(r, k);
                CACHE_COIN[r] = t;
            }
            return t[i];
        }
        return calculerInset(r, i);
    }

    /* Calcule une fois par rayon : appele des dizaines de fois par panneau et par image. */
    private static final int[][] CACHE_COIN = new int[64][];

    private static int calculerInset(int r, int i) {
        final double dy = r - i - 0.5;
        return r - (int) Math.round(Math.sqrt(Math.max(0, (double) r * r - dy * dy)));
    }

    /** Contour d'un pixel qui suit les coins arrondis. */
    public static void roundRing(DrawContext ctx, int x, int y, int w, int h, int radius, int colour) {
        if (w <= 0 || h <= 0) return;
        final int r = Math.min(radius, Math.min(w, h) / 2);
        rect(ctx, x + r, y, w - r * 2, 1, colour);
        rect(ctx, x + r, y + h - 1, w - r * 2, 1, colour);
        rect(ctx, x, y + r, 1, h - r * 2, colour);
        rect(ctx, x + w - 1, y + r, 1, h - r * 2, colour);
        int avant = r;
        for (int i = 0; i < r; i++) {
            final int inset = insetCoin(r, i);
            final int l = Math.max(1, avant - inset);
            rect(ctx, x + inset, y + i, l, 1, colour);
            rect(ctx, x + w - inset - l, y + i, l, 1, colour);
            rect(ctx, x + inset, y + h - 1 - i, l, 1, colour);
            rect(ctx, x + w - inset - l, y + h - 1 - i, l, 1, colour);
            avant = inset;
        }
    }

    /** Contour d'un rectangle, epaisseur d'un pixel. */
    public static void outline(DrawContext ctx, int x, int y, int w, int h, int colour) {
        rect(ctx, x, y, w, 1, colour);
        rect(ctx, x, y + h - 1, w, 1, colour);
        rect(ctx, x, y, 1, h, colour);
        rect(ctx, x + w - 1, y, 1, h, colour);
    }

    /* ------------------------------------------------------------------ */
    /* Degrades                                                            */
    /* ------------------------------------------------------------------ */

    /**
     * Degrade vertical, trace ligne par ligne.
     *
     * fillGradient existe dans DrawContext, mais interpole en espace
     * lineaire et donne une transition terne entre deux teintes proches.
     * Interpoler soi-meme coute une boucle et donne un degrade franc.
     */
    public static void vGradient(DrawContext ctx, int x, int y, int w, int h,
                                 int top, int bottom) {
        if (h <= 0) return;
        for (int i = 0; i < h; i++) {
            float t = h == 1 ? 0 : (float) i / (h - 1);
            rect(ctx, x, y + i, w, 1, lerp(top, bottom, t));
        }
    }

    /** Degrade horizontal. */
    public static void hGradient(DrawContext ctx, int x, int y, int w, int h,
                                 int left, int right) {
        if (w <= 0) return;
        for (int i = 0; i < w; i++) {
            float t = w == 1 ? 0 : (float) i / (w - 1);
            rect(ctx, x + i, y, 1, h, lerp(left, right, t));
        }
    }

    /**
     * Lueur autour d'un rectangle.
     *
     * Anneaux concentriques d'opacite decroissante. Le nombre d'anneaux
     * reste bas : chacun est un trace de plus a chaque image, et cet ecran
     * se redessine soixante fois par seconde.
     */
    public static void glow(DrawContext ctx, int x, int y, int w, int h,
                            int colour, int spread) {
        /* Une lueur, pas un cadre.
         *
         * Cette methode empilait des CONTOURS concentriques. Des traits, si
         * pales soient-ils, se lisent comme une bordure : derriere la marque
         * du menu, cela dessinait une boite bien visible qui mordait sur le
         * premier bouton. Un halo n'a pas d'arete — il faut donc des surfaces
         * degradees, pas des lignes.
         *
         * Deux degrades verticaux qui se rejoignent au milieu : transparent
         * vers la couleur en haut, la couleur vers transparent en bas. Le
         * resultat s'eteint dans le fond au lieu de le decouper. `spread`
         * garde son role — il regle l'intensite. */
        int alpha = Math.max(8, Math.min(46, spread * 12));
        int centre = (alpha << 24) | (colour & 0xFFFFFF);
        int rien   = colour & 0xFFFFFF;          // alpha nul

        int moitie = Math.max(1, h / 2);
        vGradient(ctx, x, y, w, moitie, rien, centre);
        vGradient(ctx, x, y + moitie, w, h - moitie, centre, rien);
    }

    /* ------------------------------------------------------------------ */
    /* Couleurs                                                            */
    /* ------------------------------------------------------------------ */

    /** Interpolation entre deux couleurs ARGB. */
    public static int lerp(int a, int b, float t) {
        t = Math.max(0f, Math.min(1f, t));
        int aa = (a >> 24) & 0xFF, ar = (a >> 16) & 0xFF, ag = (a >> 8) & 0xFF, ab = a & 0xFF;
        int ba = (b >> 24) & 0xFF, br = (b >> 16) & 0xFF, bg = (b >> 8) & 0xFF, bb = b & 0xFF;
        return (Math.round(aa + (ba - aa) * t) << 24)
             | (Math.round(ar + (br - ar) * t) << 16)
             | (Math.round(ag + (bg - ag) * t) << 8)
             | Math.round(ab + (bb - ab) * t);
    }

    /** Meme couleur, opacite imposee (0 a 255). */
    public static int alpha(int colour, int a) {
        return ((a & 0xFF) << 24) | (colour & 0xFFFFFF);
    }

    /* ------------------------------------------------------------------ */
    /* Texte                                                               */
    /* ------------------------------------------------------------------ */


    /**
     * Force l'opacite d'une couleur dont le canal alpha est nul.
     *
     * ------------------------------------------------------------------
     * Pourquoi c'est necessaire
     * ------------------------------------------------------------------
     *
     * Toute la chaine de couleurs du HUD est ecrite SANS canal alpha, et
     * pas par accident : HudMod part de 0xE9F0EB, les mods posent
     * `Draw.ACCENT_T & 0xFFFFFF` — en le retirant explicitement — et
     * ModManager borne la couleur choisie par le joueur a 0xFFFFFF. Une
     * telle valeur vaut « alpha = 0 », c'est-a-dire INVISIBLE.
     *
     * En 1.8.9 cela passe : le FontRenderer de cette version contient
     * `if ((color & 0xFC000000) == 0) color |= 0xFF000000;` et rattrape
     * donc le defaut tout seul. C'est pour cela que personne ne l'a
     * jamais vu.
     *
     * Rien ne garantit ce rattrapage sur les versions recentes, et l'arbre
     * 1.21 n'a jamais ete execute par qui que ce soit — il ne compilait
     * nulle part jusqu'a hier. Plutot que de parier sur le comportement
     * d'une version, on garantit l'opacite ici.
     *
     * Le seuil est celui de Mojang — alpha < 4 — et non « alpha == 0 » :
     * une couleur a alpha 1 ou 2 ne se voit pas davantage, et aucun appel
     * ne demande volontairement un texte invisible. Un fondu reel, lui,
     * utilise des alphas bien plus hauts et traverse ceci sans changement.
     */
    public static int opaque(int couleur) {
        return (couleur & 0xFC000000) == 0 ? (couleur | 0xFF000000) : couleur;
    }

    /* ------------------------------------------------------------------ */
    /* Texte : police lisse (Police), police du jeu en secours             */
    /* ------------------------------------------------------------------ */

    /** Ombre douce sous le texte : un demi-point, au tiers d'opacite. */
    private static final int OMBRE = 0x55000000;

    public static void text(DrawContext ctx, String s, int x, int y, int colour) {
        if (s == null) return;
        if (Police.prete()) {
            Police.dessiner(s, x + 0.5f, y + 0.5f, OMBRE, 1f);
            Police.dessiner(s, x, y, opaque(colour), 1f);
            return;
        }
        MinecraftClient c = MinecraftClient.getInstance();
        if (c == null || c.textRenderer == null) return;
        ctx.drawText(c.textRenderer, s, x, y, opaque(colour), true);
    }

    public static void textNoShadow(DrawContext ctx, String s, int x, int y, int colour) {
        if (s == null) return;
        if (Police.prete()) {
            Police.dessiner(s, x, y, opaque(colour), 1f);
            return;
        }
        MinecraftClient c = MinecraftClient.getInstance();
        if (c == null || c.textRenderer == null) return;
        ctx.drawText(c.textRenderer, s, x, y, opaque(colour), false);
    }

    public static void centered(DrawContext ctx, String s, int cx, int y, int colour) {
        text(ctx, s, cx - width(s) / 2, y, colour);
    }

    public static int width(String s) {
        if (s == null) return 0;
        if (Police.prete()) return (int) Math.ceil(Police.largeur(s, 1f));
        MinecraftClient c = MinecraftClient.getInstance();
        if (c == null || c.textRenderer == null) return 0;
        return c.textRenderer.getStringWidth(s);
    }

    /**
     * Texte agrandi d'un facteur `k` (titres). Avec la police lisse, la
     * grande planche le garde net ; sinon, la police du jeu est etiree.
     */
    public static void grand(DrawContext ctx, String s, int x, int y, float k, int colour) {
        if (s == null) return;
        if (Police.prete()) {
            Police.dessiner(s, x + 0.5f * k, y + 0.5f * k, OMBRE, k);
            Police.dessiner(s, x, y, opaque(colour), k);
            return;
        }
        MinecraftClient c = MinecraftClient.getInstance();
        if (c == null || c.textRenderer == null) return;
        com.mojang.blaze3d.platform.GlStateManager.pushMatrix();
        com.mojang.blaze3d.platform.GlStateManager.translate((float) x, (float) y, 0f);
        com.mojang.blaze3d.platform.GlStateManager.scale(k, k, 1f);
        ctx.drawText(c.textRenderer, s, 0, 0, opaque(colour), true);
        com.mojang.blaze3d.platform.GlStateManager.popMatrix();
    }

    /** Largeur d'un texte agrandi d'un facteur `k`. */
    public static int largeurGrand(String s, float k) {
        if (s == null) return 0;
        if (Police.prete()) return (int) Math.ceil(Police.largeur(s, k));
        return Math.round(width(s) * k);
    }

    /**
     * Tronque un texte a une largeur donnee, en ajoutant des points de
     * suspension.
     *
     * Sans cela, un titre d'actualite long deborderait de son panneau et se
     * superposerait au contenu voisin — le genre de defaut qui n'apparait
     * qu'avec de vraies donnees.
     */
    public static String truncate(String s, int maxWidth) {
        if (s == null) return "";
        if (width(s) <= maxWidth) return s;

        final String ellipsis = "...";
        int room = maxWidth - width(ellipsis);
        if (room <= 0) return ellipsis;

        StringBuilder out = new StringBuilder();
        for (char ch : s.toCharArray()) {
            if (width(out.toString() + ch) > room) break;
            out.append(ch);
        }
        return out + ellipsis;
    }

    /** Le point (mx, my) est-il dans le rectangle ? */
    public static boolean hover(double mx, double my, int x, int y, int w, int h) {
        return mx >= x && mx < x + w && my >= y && my < y + h;
    }

    /* ------------------------------------------------------------------ */
    /* Identite                                                            */
    /* ------------------------------------------------------------------ */

    /**
     * La marque Oryven : Saturne et son satellite, traces au rectangle.
     *
     * Pas une texture. Le launcher porte son icone en PNG, mais la deposer
     * dans le dossier de jeu pour la relire ici ferait dependre un ornement
     * de huit pixels d'une copie de fichier qui peut manquer — et quand elle
     * manque, il ne reste rien. Quinze rectangles ne peuvent pas manquer.
     *
     * Le motif est decrit en segments pleins plutot qu'en bitmap : a cette
     * taille, une matrice de bits serait illisible dans le source et
     * impossible a ajuster.
     *
     * CE QU'IL REMPLACE : un conifere. Il etait juste tant que le client
     * s'appelait EverGreen. Un sapin dans un client qui s'appelle Oryven
     * serait exactement le genre de reste qui survit a un changement de nom
     * parce que personne ne redessine deux fois un ornement de huit pixels.
     *
     * DEUX segments par ligne, et non un : l'anneau est CREUX. C'est ce qui
     * le distingue d'une pastille, et c'est a peu pres tout ce que huit
     * pixels peuvent dire de l'anneau du logo.
     */
    private static void marque(DrawContext ctx, int x, int y, int taille) {
        if (taille < 6) return;
        final int u = Math.max(1, taille / 8);      // le pixel de la marque
        final int planete = 0xFFD9BC86;              // bandes beige de Saturne
        final int ombre   = 0xFFB08A55;              // la bande ocre du bas
        final int anneau  = 0xFFF0E2BF;              // l'anneau creme

        /* Saturne sur une grille de huit : la planete en disque, une bande
           sombre en bas, l'anneau qui la traverse en penchant (plus bas a
           gauche, plus haut a droite) et le satellite en haut a droite.
           { ligne, depart, largeur, couleur }. */
        final int[][] motif = {
            { 1, 3, 2, planete },
            { 2, 2, 4, planete },
            { 3, 2, 4, planete }, { 3, 7, 1, anneau },
            { 4, 0, 8, anneau },
            { 5, 0, 1, anneau },  { 5, 2, 4, ombre },
            { 6, 3, 2, ombre },
            { 0, 7, 1, anneau },
        };
        for (int i = 0; i < motif.length; i++) {
            rect(ctx, x + motif[i][1] * u, y + motif[i][0] * u,
                 motif[i][2] * u, u, motif[i][3]);
        }
    }

    /**
     * La pastille de compte : le visage du joueur, son pseudo, la marque.
     *
     * ------------------------------------------------------------------------
     * Ce qu'elle remplace
     * ------------------------------------------------------------------------
     *
     * Un carre vert de huit pixels, pose a gauche du pseudo, et rien d'autre.
     * Il etait cense evoquer une tete ; il evoquait un carre vert. Deux
     * ecrans le dessinaient chacun de leur cote, avec deux alignements
     * differents.
     *
     * Le visage vient du skin que le launcher depose (voir SkinEverGreen).
     * Quand il manque — compte hors ligne, reseau coupe au dernier
     * lancement — on retombe sur le carre, qui est ce qu'il y avait avant :
     * un repli, pas une panne.
     *
     * @return la largeur occupee par la pastille
     */
    public static int pastilleCompte(DrawContext ctx, int x, int y, int h,
                                     String pseudo, boolean avecMarque) {
        if (pseudo == null) pseudo = "";

        int w = largeurPastilleCompte(pseudo, avecMarque);

        roundRect(ctx, x, y, w, h, 3, alpha(BG2, 225));
        outline(ctx, x, y, w, h, LINE);

        int cx = x + PASTILLE_MARGE;
        final int FACE = PASTILLE_FACE;
        final int ESPACE = PASTILLE_ESPACE;
        int faceY = y + (h - FACE) / 2;
        if (!fr.evergreen.mods.SkinEverGreen.tete(cx, faceY, FACE)) {
            /* Pas de skin depose : le carre d'avant, et un contour pour
               qu'il se lise comme un emplacement vide plutot que comme une
               decoration voulue. */
            rect(ctx, cx + 4, faceY + 4, 8, 8, ACCENT_T);
            outline(ctx, cx, faceY, FACE, FACE, alpha(LINE, 160));
        }

        /* Le texte se centre sur la HAUTEUR de la boite, pas sur le visage :
           les deux ecrans qui dessinaient cette pastille alignaient le carre
           sur 28 et le texte sur 29, ce qui se voit. */
        int ligne = y + (h - 8) / 2;
        text(ctx, pseudo, cx + FACE + ESPACE, ligne, TEXT);

        if (avecMarque) {
            marque(ctx, x + w - PASTILLE_MARGE - 8, y + (h - 8) / 2, 8);
        }
        return w;
    }

    private static final int PASTILLE_MARGE  = 8;
    private static final int PASTILLE_FACE   = 16;   // deux fois huit : le visage reste net
    private static final int PASTILLE_ESPACE = 7;

    /**
     * La largeur qu'occupera la pastille, sans la dessiner.
     *
     * Necessaire aux ecrans qui la posent contre le bord DROIT : ils doivent
     * connaitre sa largeur avant de choisir son coin gauche. Le calcul vit
     * ici, et pas chez eux — c'etait precisement la cause du debordement du
     * pseudo : deux ecrans, deux formules, et aucune des deux n'employait
     * les marges reellement dessinees.
     */
    public static int largeurPastilleCompte(String pseudo, boolean avecMarque) {
        if (pseudo == null) pseudo = "";
        int contenu = PASTILLE_FACE + PASTILLE_ESPACE + width(pseudo)
                    + (avecMarque ? PASTILLE_ESPACE + 8 : 0);
        return contenu + PASTILLE_MARGE * 2;
    }
}
