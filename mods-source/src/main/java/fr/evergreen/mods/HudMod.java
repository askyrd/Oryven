package fr.evergreen.mods;

import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

/**
 * Base commune des mods d'affichage.
 *
 * Un mod n'a que trois obligations : se dessiner, se mettre a jour, et dire
 * son identifiant. Tout le reste est optionnel.
 *
 * DrawContext et RenderTickCounter viennent ici de fr.evergreen.mods.compat
 * et non de net.minecraft : ce sont des API introduites bien apres la
 * 1.8.9, reconstituees au-dessus des primitives de cette version pour que
 * les mods eux-memes n'aient presque rien a changer.
 */
public abstract class HudMod {

    protected int x = 10;
    protected int y = 10;
    protected int color = 0xE9F0EB;

    public abstract void render(DrawContext context, RenderTickCounter tickCounter);

    public abstract void tick();

    /* Battement d'un mod ETEINT. Par defaut rien ; une bascule qui tient
       une touche du jeu enfoncee s'en sert pour la relacher, sans quoi
       eteindre le mod laissait le joueur sprinter ou accroupi. */
    public void tickEteint() {}

    public abstract String getModId();

    /* La position etait fixee a l ecriture du mod et ne bougeait plus.
       Un compteur pose sur l interface d un serveur y restait pour
       toujours : le seul recours etait d eteindre le mod. */
    public int getX() {
        return this.x;
    }

    public int getY() {
        return this.y;
    }

    public void setPosition(int x, int y) {
        this.x = x;
        this.y = y;
    }

    /* La position d origine, relevee juste apres la construction (voir
       ModManager.reg), avant qu aucune position retenue ne s applique.

       L editeur la retrouvait en construisant un SECOND exemplaire du mod.
       Or plusieurs mods se publient dans un champ statique `instance` a la
       construction : le double ecrasait l exemplaire vivant, et le tableau
       des scores, entre autres, restait fige sur un objet que personne ne
       deplacait plus. */
    private int origineX = Integer.MIN_VALUE;
    private int origineY = Integer.MIN_VALUE;

    public void retenirOrigine() {
        if (origineX != Integer.MIN_VALUE) return;
        origineX = this.x;
        origineY = this.y;
    }

    /** {x, y} d origine, ou null si elle n a pas ete relevee. */
    public int[] origine() {
        return origineX == Integer.MIN_VALUE ? null : new int[] { origineX, origineY };
    }

    /* Largeur et hauteur de l ecran DANS LE REPERE DU HUD.
     *
     * HudRenderer dessine tous les mods dans un repere reduit a l echelle du
     * HUD (Echelle.entrer). getScaledWindowWidth/Height, eux, mesurent le
     * repere du jeu : un viseur centre sur w / 2 tombait a 35 % de l ecran
     * a l echelle de 70 %, et un voile plein ecran n en couvrait qu une
     * partie. Arrondi vers le haut, pour qu un voile atteigne le bord. */
    protected static int largeurVue(DrawContext context) {
        return (int) Math.ceil(context.getScaledWindowWidth() / ModManager.facteurEchelle());
    }

    protected static int hauteurVue(DrawContext context) {
        return (int) Math.ceil(context.getScaledWindowHeight() / ModManager.facteurEchelle());
    }

    /**
     * Plus petite coordonnee admise. Zero : la position est une adresse a
     * l ecran, et une valeur negative le ferait sortir par le haut ou la
     * gauche.
     */
    public int positionMin() {
        return 0;
    }

    /* La couleur etait, elle aussi, fixee a l ecriture du mod. Trente-
       cinq mods s en choisissent une ; aucune n etait modifiable, alors
       qu une teinte se juge en regardant l ecran de jeu — un jaune
       lisible sur la pierre disparait sur le desert. */
    public int getColor() {
        return this.color;
    }

    public void setColor(int color) {
        this.color = color;
    }

    /**
     * Declare les raccourcis clavier du mod.
     *
     * Appele juste apres la construction, pendant l'initialisation du client.
     * Fabric n'accepte aucun enregistrement de touche au-dela de cette phase,
     * et l'echec est silencieux : la touche n'apparait simplement jamais dans
     * les options, sans le moindre message d'erreur.
     */
    public void registerKeys() {
    }

    public void register() {
        HudRenderer.registerMod(this);
    }

    public boolean isEnabled() {
        return ModManager.isModEnabled(getModId());
    }

    /**
     * Ce mod dessine-t-il quelque chose a l'ecran ?
     *
     * Vrai par defaut, parce que c'est le cas de la grande majorite. Sept
     * mods repondent non : ils agissent par mixin — la couleur d'un pseudo
     * dans le chat, une cape, des particules, l'ecran-titre — et n'ont ni
     * position ni couleur propres.
     *
     * Le tableau de bord s'en sert. Il annoncait dans son commentaire « les
     * mods qui dessinent quelque chose, donc qui se placent », mais ne
     * filtrait que sur l'activation : ces sept-la y apparaissaient comme des
     * blocs qu'on pouvait saisir, deplacer, teinter — sans le moindre effet.
     * Rien ne le disait ; le bloc se deplacait normalement, et seul le
     * retour en jeu revelait que rien n'avait bouge.
     *
     * Le test derive la reponse du code source — un `render` vide — plutot
     * que d'une liste ecrite a cote, qui aurait derive au premier mod ajoute.
     */
    public boolean dessine() {
        return true;
    }

    /**
     * Ce mod a-t-il une couleur que le joueur puisse choisir ?
     *
     * Vrai par defaut, et faux pour ceux dont le texte vient d'ailleurs. Le
     * tableau des scores en est le seul cas aujourd'hui : ses couleurs sont
     * celles que le SERVEUR envoie, et lui poser une teinte ne changerait
     * rien — une palette qui ne fait rien est le meme defaut que les blocs
     * fantomes du tableau de bord, en plus discret.
     */
    public boolean teintable() {
        return dessine();
    }

    /**
     * Pourquoi ce mod n a pas de palette, en une ligne montrable.
     *
     * La phrase appartient au MOD, pas a l ecran. L ecran l ecrivait en
     * dur — « Couleurs envoyees par le serveur » — ce qui etait vrai du
     * tableau des scores et faux du prochain mod non teintable, quel
     * qu il soit. Un test aurait passe, et le joueur aurait lu une
     * explication inventee.
     */
    public String raisonSansTeinte() {
        return "Couleur non reglable pour ce mod";
    }

    /**
     * La boite que ce mod occupe a l ecran, pour l attraper a la souris.
     *
     * Estimee, et assumee comme telle : rien dans l API ne dit ce qu un
     * render va dessiner. Mais l estimation appartient au MOD, pas a
     * l editeur — et c est ce qui manquait.
     *
     * L editeur supposait que la boite d un mod etait sa position, a deux
     * pixels pres. Vrai de tous ceux qui se dessinent eux-memes ; faux du
     * tableau des scores, que VANILLA place contre le bord droit et dont
     * la position stockee n est qu un ecart. Sa poignee se retrouvait au
     * milieu de l ecran pendant que le tableau vivait a droite : on tirait
     * un bloc qui n etait pas sous le curseur.
     *
     * Rend {x, y, largeur, hauteur} dans le repere du HUD.
     */
    public int[] boiteEcran(int largeurEcran, int hauteurEcran) {
        /* En coordonnees d ECRAN, echelle du HUD comprise.
         *
         * Le HUD se dessine depuis peu a une echelle qui lui est propre.
         * Si la boite restait exprimee dans le repere du mod, l editeur
         * dessinerait ses blocs a un endroit et le jeu le mod a un autre —
         * exactement ce que cet editeur existe pour eviter. On rend donc
         * ce que l oeil voit, et l editeur n a rien a savoir de l echelle. */
        final float f = ModManager.facteurEchelle();
        return new int[] {
            Math.round((getX() - 2) * f),
            Math.round((getY() - 2) * f),
            Math.round((largeur() + 4) * f),
            Math.round((hauteur() + 4) * f)
        };
    }

    /**
     * Deplace la BOITE de (dx, dy), et ajuste la position en consequence.
     *
     * L editeur manipule une boite ; le mod decide ce que cela veut dire
     * pour lui. Pour la plupart, boite et position bougent ensemble. Pour
     * le tableau des scores, deplacer la boite revient a creuser l ecart.
     * Dans les deux cas l editeur n a pas a le savoir.
     */
    public void deplacerBoite(int dx, int dy) {
        /* Le deplacement arrive en pixels d ECRAN ; la position se compte
           dans le repere du mod. Sans cette division, tirer un bloc de
           cent pixels l aurait deplace de cent vingt-cinq a l echelle 80. */
        final float f = ModManager.facteurEchelle();
        setPosition(getX() + Math.round(dx / f), getY() + Math.round(dy / f));
    }

    /**
     * La hauteur reellement occupee a l ecran, en pixels, MAINTENANT.
     *
     * Une ligne par defaut, parce que c est le cas de la plupart. Mais
     * certains en dessinent autant qu il y a de choses a dire : un effet
     * de potion par ligne, une piece d armure par ligne, un joueur proche
     * par ligne. Rien ne le disait, et la disposition par defaut rangeait
     * les mods tous les quinze pixels comme s ils faisaient tous une
     * ligne.
     *
     * Avec dix effets actifs, la liste des potions couvrait cent
     * cinquante pixels : elle passait par-dessus les quatre mods ranges
     * en dessous, puis par-dessus le chat. Illisible, et rien dans le
     * code ne pouvait s en apercevoir — personne ne connaissait la
     * hauteur de personne.
     */
    public int hauteur() {
        return 12;
    }

    /** La largeur reellement occupee. Meme raison. */
    public int largeur() {
        return 108;
    }

    /**
     * Ce mod peut-il etre range automatiquement en colonne ?
     *
     * Vrai par defaut. Faux de ceux que le JEU place lui-meme : le
     * tableau des scores est colle au bord droit par vanilla, et
     * l empiler a gauche reviendrait a le deplacer de la moitie de
     * l ecran — ce que personne ne demande en cliquant « ranger ».
     */
    public boolean rangeable() {
        return true;
    }

    /* ------------------------------------------------------------------ */
    /* Reglages                                                            */
    /* ------------------------------------------------------------------ */

    /**
     * Ce que ce mod laisse regler, au-dela de l'allumer et de l'eteindre.
     *
     * Vide par defaut : un mod qui n'a rien a regler n'a rien a declarer, et
     * son panneau se contente alors de son interrupteur.
     *
     * La liste est reconstruite a chaque appel plutot que memorisee. Elle ne
     * decrit QUE la forme des reglages — leurs valeurs vivent dans
     * ModManager — et la rebatir coute trois objets dans un ecran de menu.
     * La memoriser obligerait en revanche a ne jamais y mettre de libelle
     * qui depende de l'etat, ce qu'on ne peut pas garantir sur quarante-cinq
     * mods.
     */
    /**
     * Un avertissement a montrer a la place de l aide d un reglage, ou null.
     *
     * Sert aux conflits de touches des macros : la regle ne peut pas le
     * dire elle-meme, puisqu elle ne connait ni les autres reglages ni les
     * touches du jeu. L ecran l affiche en ambre, a la place de l aide.
     */
    public String avertissement(String cle) {
        return null;
    }

    public java.util.List<Reglage> reglages() {
        return java.util.Collections.emptyList();
    }

    /**
     * La valeur d'un reglage de CE mod, en booleen.
     *
     * Passe par ModManager, qui la valide contre la declaration ci-dessus :
     * une valeur hors bornes dans config.json rend le defaut plutot que de
     * se propager jusqu'au rendu.
     */
    protected boolean opt(String cle, boolean defaut) {
        return "1".equals(ModManager.option(getModId(), cle, defaut ? "1" : "0"));
    }

    /** La valeur d'un reglage de CE mod, en entier. */
    protected int opt(String cle, int defaut) {
        try {
            return Integer.parseInt(ModManager.option(getModId(), cle, String.valueOf(defaut)));
        } catch (NumberFormatException e) {
            /* Inatteignable en principe : ModManager normalise. Le defaut
               plutot qu'une exception, parce que ceci est appele depuis le
               rendu — une exception y couterait l'image entiere. */
            return defaut;
        }
    }

    /** La valeur d'un reglage de CE mod, telle quelle. */
    protected String opt(String cle, String defaut) {
        return ModManager.option(getModId(), cle, defaut);
    }

    /* HudMod n'a plus de « drawText ».
     *
     * Il a existe, et il dessinait du texte NU : ni fond, ni garde sur le
     * canal alpha, et une ombre forcee au lieu du reglage commun. Cinq mods
     * de la 1.21 s'en servaient pour leurs lignes de HUD et disparaissaient
     * donc sur la neige, le desert et le ciel.
     *
     * Une fois ces cinq-la corriges, il ne restait AUCUN appelant — dans ni
     * l'un ni l'autre arbre. Le garder aurait laisse sur la classe de base
     * un helper sans usage dont le seul effet possible etait de reproduire
     * le defaut au prochain mod ecrit.
     *
     * Ce qu'il faut appeler a sa place :
     *
     *   drawString / drawPair / drawLines  — une ligne de HUD ordinaire,
     *       avec le fond commun. C'est le cas de trente mods sur trente-et-un.
     *
     *   StyleHud.texte(...)  — du texte SANS fond, pour un mod qui compose
     *       sa propre boite : Keystrokes dessine ses touches, l'inventaire
     *       son panneau, et un second fond par-dessus serait un defaut.
     *       Cette voie-la porte le garde sur l'alpha et suit le reglage
     *       d'ombre, ce que drawText ne faisait ni l'un ni l'autre.
     */

    /**
     * Une ligne de HUD, a la position et dans la couleur du mod.
     *
     * Passe desormais par StyleHud : fond, remplissage, crochets eventuels.
     * C'est ici, et nulle part ailleurs, que l'apparence de TOUS les
     * affichages se decide — les mods appellent cette methode sans rien
     * savoir du fond, et changer le style ne demande donc pas de rouvrir
     * quarante fichiers.
     *
     * Avant, cette methode dessinait du texte nu. Sur une scene claire il
     * disparaissait, et vingt mods actifs donnaient vingt lignes flottantes
     * sans rapport visuel entre elles.
     */
    protected void drawString(DrawContext context, String text) {
        StyleHud.ligne(context, this.x, this.y, text, this.color);
    }

    /**
     * Libelle sourd puis valeur vive : « FPS 143 ».
     *
     * A preferer a drawString quand l'affichage porte un nom ET un nombre.
     * Dans « FPS 143 » c'est le nombre qu'on lit ; les afficher de la meme
     * facon oblige l'oeil a trier a chaque coup d'oeil.
     */
    protected void drawPair(DrawContext context, String label, String value) {
        StyleHud.paire(context, this.x, this.y, label, value, this.color);
    }

    /**
     * Plusieurs lignes empilees, sous un seul appel.
     *
     * L'interligne vient de StyleHud, donc il reste le meme partout : trois
     * mods empilaient auparavant leurs lignes avec trois ecarts differents.
     */
    protected void drawLines(DrawContext context, String[] lines) {
        int y = this.y;
        for (String l : lines) {
            if (l == null || l.length() == 0) continue;
            StyleHud.ligne(context, this.x, y, l, this.color);
            y += StyleHud.hauteurLigne() + 1;
        }
    }
}
