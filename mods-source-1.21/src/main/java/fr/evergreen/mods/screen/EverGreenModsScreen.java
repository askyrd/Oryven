package fr.evergreen.mods.screen;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.HudRenderer;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.Touches;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.text.Text;

import java.util.ArrayList;
import java.util.List;

/**
 * Reglage des mods DEPUIS LE JEU.
 *
 * ------------------------------------------------------------------------
 * Pourquoi cet ecran existe
 * ------------------------------------------------------------------------
 *
 * Le bouton « Mods » du menu EverGreen ouvrait le launcher. Pour un reglage
 * d'affichage qu'on veut justement juger EN REGARDANT l'ecran de jeu, c'est
 * l'aller-retour le plus couteux : quitter la partie, changer, revenir,
 * constater, recommencer.
 *
 * ------------------------------------------------------------------------
 * Pourquoi une GRILLE, et non plus une liste
 * ------------------------------------------------------------------------
 *
 * Quarante-cinq lignes, meme groupees, se parcourent une par une : on lit
 * chaque nom jusqu'a trouver le bon. Une grille de cartes se BALAYE — l'oeil
 * saute aux etats colores, et trois colonnes font tenir quinze mods la ou la
 * liste en montrait sept.
 *
 * Les categories deviennent des filtres plutot que des titres. Un titre de
 * section oblige a faire defiler pour atteindre la suivante ; un filtre y va
 * directement, et dit combien de mods il porte avant meme qu'on clique.
 *
 * ------------------------------------------------------------------------
 * Ce qui rend la bascule immediate
 * ------------------------------------------------------------------------
 *
 * HudRenderer relit `isEnabled()` a chaque image et a chaque battement.
 * Changer la carte en memoire suffit donc : rien a recharger, rien a
 * reconstruire. Ce qui manquait, c'est que `ModManager.reg()` ne construisait
 * meme pas les mods eteints — il n'y avait rien a rallumer.
 *
 * ------------------------------------------------------------------------
 * Ce qui rend la bascule durable, et ce qui arrive quand ca rate
 * ------------------------------------------------------------------------
 *
 * La persistance passe par le launcher : le jeu demande, le launcher ecrit.
 * Les deux processus lisent le meme config.json, et deux ecrivains sur un
 * fichier dont le launcher garde une copie en memoire feraient perdre au
 * joueur, sans un mot, ce qu'il vient de regler dans l'autre.
 *
 * Quand le launcher ne repond pas, la bascule reste appliquee POUR CETTE
 * PARTIE et l'ecran le dit. L'inverse — annuler ce que le joueur vient de
 * voir prendre effet — serait plus deroutant que de le perdre au prochain
 * demarrage.
 */
public class EverGreenModsScreen extends Screen {

    private static final int PAD = 24;

    /* Une TABLE, comme le launcher : un mod par ligne, l'interrupteur a gauche,
       sa categorie et l'entree vers ses reglages a droite. La grille de cartes
       cachait la moitie de ce qu'on veut savoir (a quoi sert le mod, ou il
       se range) derriere une barre ACTIVE / DESACTIVE. */

    private final Screen parent;

    private final List<Hotspot> hotspots = new ArrayList<>();

    private record Hotspot(int x, int y, int w, int h, Runnable action) {
    }

    /** Premiere RANGEE affichee. */
    private int offset = 0;

    /* Le mod dont on regle le detail, ou null si l'on est sur la grille.

       Un IDENTIFIANT et non l'objet : la grille se reconstruit a chaque
       rendu, et retenir une instance ferait survivre a l'ecran un mod retire
       du catalogue. */
    private String ouvert = null;

    /* La glissiere qu'on tire, s'il y en a une. Sans cet etat, chaque pixel
       de deplacement enverrait une requete au launcher. */
    private String curseurSaisi = null;

    /* Saisie d'un reglage TEXTE.
     *
     * Un BROUILLON, et non la valeur elle-meme : chaque frappe retenue
     * enverrait une requete a l'API locale du launcher, soit une par
     * caractere. On compose ici, et on envoie une fois. */
    private String texteSaisi = null;

    /* Capture d'une touche (reglage TOUCHE des macros).
     *
     * La PROCHAINE touche enfoncee devient la valeur, Alt compris : c'est
     * pourquoi cet etat passe avant tout le reste dans keyPressed. Echap
     * annule, Suppr efface. Un clic ailleurs abandonne la capture. */
    private String toucheSaisie = null;
    private String toucheMod = null;
    private Reglage toucheReglage = null;
    private String texteBrouillon = "";
    private Reglage texteReglage = null;
    private String texteMod = null;

    /* Le cadre du champ en cours, retenu au dessin : un clic au-dehors vaut
       validation, et il faut savoir ou est « dehors ». */
    private int texteX, texteY, texteW, texteH;
    private int curseurX = 0;
    private int curseurW = 0;

    /* La derniere abscisse de souris, dans le repere AGRANDI. Le clic sur une
       glissiere arrive par un Runnable, qui ne recoit pas les coordonnees :
       les zones cliquables ne portent qu'une action. La retenir au rendu est
       le chemin le plus court, et le rendu precede toujours le clic. */
    private int derniereSourisX = 0;

    /* Ce qui est affiche, calcule une fois par changement de filtre.

       La liste etait refiltree a chaque image : quarante-cinq comparaisons
       et autant de chaines normalisees, soixante fois par seconde, pour un
       resultat qui ne change que lorsqu'on tape. Du travail jete dans un
       ecran qu'on ouvre justement pour regler les performances. */
    private List<String> visibles = null;
    private String cacheCategorie = null;
    private String cacheRecherche = null;

    private String notice = null;
    private long noticeUntil = 0;

    /* Ce que le joueur a tape. Avec quarante-cinq mods et une souris qu'on
       vient de liberer de la partie, chercher reste le chemin le plus court
       vers celui qu'on vise. */
    private String recherche = "";

    /** Categorie choisie, ou null pour tout. */
    private String categorie = null;

    public EverGreenModsScreen(Screen parent) {
        super(Text.literal("Mods Oryven"));
        this.parent = parent;
    }

    /**
     * Celui-ci met le jeu en PAUSE, contrairement au menu principal.
     *
     * La difference n'est pas cosmetique : cet ecran s'ouvre en pleine
     * partie. Laisser le monde tourner pendant qu'on regle ses mods
     * reviendrait a se faire tuer en consultant ses options.
     */
    @Override
    public boolean shouldPause() {
        return true;
    }

    /* ------------------------------------------------------------------ */
    /* Rendu                                                               */
    /* ------------------------------------------------------------------ */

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
            /* Restaure AVANT de sortir du repere : le reste du jeu lit ces
               deux champs, et les lui laisser fausses ferait deriver tout ce
               qui suit. Dans un finally, pour que ce soit vrai meme si le
               rendu leve. */
            this.width = largeurReelle;
            this.height = hauteurReelle;
            Echelle.sortir(ctx, f);
        }
    }

    private void dessiner(DrawContext ctx, int mouseX, int mouseY) {
        hotspots.clear();
        derniereSourisX = mouseX;

        /* La video de fond des menus, voilee : la page reste lisible. */
        FondMenu.dessiner(ctx, width, height, 170);

        if (ouvert != null) {
            drawDetail(ctx, mouseX, mouseY);
            drawPied(ctx, mouseX, mouseY);
            return;
        }

        drawEntete(ctx, mouseX, mouseY);
        drawGrille(ctx, mouseX, mouseY);
        drawPied(ctx, mouseX, mouseY);
    }

    /* ------------------------------------------------------------------ */
    /* Le detail d un mod                                                  */
    /* ------------------------------------------------------------------ */

    /**
     * Ce qu'un mod fait, et ce qu'on peut y changer.
     *
     * L'ecran savait allumer et eteindre, et rien d'autre : le compteur de
     * clics comptait le bouton gauche, l'horloge affichait les secondes, le
     * zoom multipliait par quatre, et changer l'un des trois demandait de
     * recompiler le jar.
     *
     * Les reglages ne sont pas enumeres ici. C'est le MOD qui les declare
     * (voir Reglage), et cet ecran dessine ce qu'on lui donne : un mod qui
     * gagne un reglage le voit apparaitre sans qu'une ligne d'ici ne change.
     */
    private void drawDetail(DrawContext ctx, int mouseX, int mouseY) {
        final String id = ouvert;
        final HudMod mod = HudRenderer.parId(id);

        final int rw = Draw.width("< MODS") + 16;
        boolean sr = Draw.hover(mouseX, mouseY, PAD, PAD - 2, rw, 16);
        Draw.roundRect(ctx, PAD, PAD - 2, rw, 16, 2,
            sr ? Draw.alpha(Draw.SURFACE, 235) : Draw.alpha(Draw.BG2, 190));
        Draw.outline(ctx, PAD, PAD - 2, rw, 16, sr ? Draw.ACCENT_T : Draw.alpha(Draw.LINE, 120));
        Draw.centered(ctx, "< MODS", PAD + rw / 2, PAD + 2, sr ? Draw.TEXT : Draw.TEXT2);
        hotspots.add(new Hotspot(PAD, PAD - 2, rw, 16, () -> ouvert = null));

        Draw.text(ctx, ModManager.nomMod(id), PAD + rw + 12, PAD + 2, Draw.TEXT);

        String desc = ModManager.descMod(id);
        if (!desc.isEmpty()) {
            Draw.text(ctx, Draw.truncate(desc, width - PAD * 2), PAD, PAD + 20, Draw.MUTED);
        }
        Draw.rect(ctx, PAD, PAD + 34, width - PAD * 2, 1, Draw.LINE);

        int y = PAD + 44;
        final int larg = width - PAD * 2;

        y = ligneBascule(ctx, PAD, y, larg, mouseX, mouseY,
                         "Mod actif",
                         ModManager.reglable(id)
                             ? "Eteint, il ne dessine rien et ne coute rien"
                             : (ModManager.indisponible(id)
                                 ? "Sans effet — il reste visible pour que la question se pose"
                                 : "Toujours actif : c'est l'identite du client"),
                         ModManager.isModEnabled(id),
                         ModManager.reglable(id),
                         () -> basculer(id));

        /* Les reperes ont leur propre ecran. */
        if ("waypoints".equals(id)) {
            final int h = cadreLigne(ctx, PAD, y, larg, mouseX, mouseY, "Mes reperes",
                "Voir, creer, renommer, masquer, supprimer", true);
            Draw.text(ctx, "Ouvrir >", PAD + larg - 10 - Draw.width("Ouvrir >"), y + 11, Draw.TEXT);
            hotspots.add(new Hotspot(PAD, y, larg, h,
                () -> this.client.setScreen(new ReperesScreen(this, null))));
            y += h + 4;
        }

        List<Reglage> rs = mod == null ? List.of() : mod.reglages();

        if (rs.isEmpty()) {
            Draw.text(ctx, "Aucun autre reglage pour ce mod.", PAD, y + 8, Draw.MUTED);
            Draw.text(ctx, "Sa place et sa teinte se changent dans la disposition du HUD.",
                      PAD, y + 20, Draw.alpha(Draw.MUTED, 160));
            return;
        }

        for (int i = 0; i < rs.size(); i++) {
            final Reglage r = rs.get(i);
            /* La liste ne deborde pas sur le pied : un reglage dessine sous
               les boutons serait cliquable sans etre visible. */
            if (y + hauteurLigne(r.aide) > height - 46) {
                Draw.text(ctx, "Fenetre trop basse pour le reste.", PAD, y + 4, Draw.MUTED);
                break;
            }
            final String courante = ModManager.option(id, r.cle, r.defaut);

            if (r.type == Reglage.BASCULE) {
                y = ligneBascule(ctx, PAD, y, larg, mouseX, mouseY,
                                 r.libelle, r.aide, "1".equals(courante), true,
                                 () -> poserOption(id, r,
                                     "1".equals(ModManager.option(id, r.cle, r.defaut))
                                         ? "0" : "1"));
            } else if (r.type == Reglage.CHOIX) {
                y = ligneChoix(ctx, PAD, y, larg, mouseX, mouseY, id, r, courante);
            } else if (r.type == Reglage.TEXTE) {
                /* Une TOUCHE declaree juste apres un TEXTE partage sa ligne :
                   la macro et sa touche se lisent ensemble, et dix-sept
                   lignes ne tiendraient pas dans la fenetre. */
                final Reglage lie = i + 1 < rs.size()
                    && rs.get(i + 1).type == Reglage.TOUCHE ? rs.get(i + 1) : null;
                y = ligneTexte(ctx, PAD, y, larg, mouseX, mouseY, id, r, courante, mod, lie);
                if (lie != null) i++;
            } else if (r.type == Reglage.TOUCHE) {
                y = ligneTouche(ctx, PAD, y, larg, mouseX, mouseY, id, mod, r);
            } else {
                y = ligneCurseur(ctx, PAD, y, larg, mouseX, mouseY, id, r, courante);
            }
        }
    }

    /** Hauteur d'une ligne de reglage, son aide comprise. */
    private static int hauteurLigne(String aide) {
        return aide != null && !aide.isEmpty() ? 30 : 22;
    }

    /** Le cadre commun : le libelle a gauche, son aide dessous. */
    private int cadreLigne(DrawContext ctx, int x, int y, int w, int mouseX, int mouseY,
                           String libelle, String aide, boolean cliquable) {
        return cadreLigne(ctx, x, y, w, mouseX, mouseY, libelle, aide, cliquable, Draw.MUTED);
    }

    private int cadreLigne(DrawContext ctx, int x, int y, int w, int mouseX, int mouseY,
                           String libelle, String aide, boolean cliquable, int couleurAide) {
        final int h = hauteurLigne(aide);
        boolean survol = cliquable && Draw.hover(mouseX, mouseY, x, y, w, h);

        Draw.roundRect(ctx, x, y, w, h, 2,
            Draw.alpha(survol ? Draw.SURFACE : Draw.BG2, survol ? 225 : 150));
        Draw.text(ctx, libelle, x + 10, y + 6, Draw.TEXT);
        if (aide != null && !aide.isEmpty()) {
            /* L'aide s'arrete avant la commande : sans cette reserve, une
               phrase longue passerait sous l'interrupteur et les deux se
               liraient en meme temps. */
            Draw.text(ctx, Draw.truncate(aide, w - 140), x + 10, y + 18, couleurAide);
        }
        return h;
    }

    private int ligneBascule(DrawContext ctx, int x, int y, int w, int mouseX, int mouseY,
                             String libelle, String aide, boolean actif, boolean cliquable,
                             Runnable action) {
        final int h = cadreLigne(ctx, x, y, w, mouseX, mouseY, libelle, aide, cliquable);

        /* Un interrupteur dessine, pas un mot. « OUI » et « NON » se LISENT ;
           un interrupteur se voit — et c'est ce qu'on cherche en parcourant
           une liste de reglages du regard. */
        final int iw = 26, ih = 12;
        final int ix = x + w - 10 - iw;
        final int iy = y + (h - ih) / 2;

        Draw.roundRect(ctx, ix, iy, iw, ih, 5,
            actif ? Draw.alpha(Draw.ACCENT_T, 200)
                  : Draw.alpha(cliquable ? Draw.BG : Draw.LINE, 190));
        Draw.outline(ctx, ix, iy, iw, ih, actif ? Draw.ACCENT_T : Draw.alpha(Draw.LINE, 150));
        Draw.roundRect(ctx, actif ? ix + iw - ih + 1 : ix + 1, iy + 1, ih - 2, ih - 2, 4,
            actif ? 0xFF0E1512 : (cliquable ? Draw.TEXT2 : Draw.alpha(Draw.TEXT2, 90)));

        if (cliquable) hotspots.add(new Hotspot(x, y, w, h, action));
        return y + h + 4;
    }

    private int ligneChoix(DrawContext ctx, int x, int y, int w, int mouseX, int mouseY,
                           final String id, final Reglage r, final String courante) {
        final int h = cadreLigne(ctx, x, y, w, mouseX, mouseY, r.libelle, r.aide, true);

        final String etiq = r.etiquetteDe(courante);
        final int pw = Math.max(54, Draw.width(etiq) + 18);
        final int px = x + w - 10 - pw;
        final int py = y + (h - 14) / 2;
        boolean sv = Draw.hover(mouseX, mouseY, x, y, w, h);

        Draw.roundRect(ctx, px, py, pw, 14, 2, Draw.alpha(Draw.BG, 200));
        Draw.outline(ctx, px, py, pw, 14, sv ? Draw.ACCENT_T : Draw.alpha(Draw.LINE, 140));
        Draw.centered(ctx, etiq, px + pw / 2, py + 3, Draw.TEXT);

        /* Un clic avance d'un cran, et la liste boucle. Pas de menu
           deroulant : ces listes font deux a quatre valeurs, et un menu
           demanderait de gerer son ouverture, sa fermeture et le clic
           au-dehors — trois etats de plus pour choisir entre deux mots. */
        hotspots.add(new Hotspot(x, y, w, h, () -> poserOption(id, r, r.suivante(courante))));
        return y + h + 4;
    }

    /**
     * Une ligne de texte modifiable.
     *
     * C'est le seul reglage de cet ecran qui demande un CLAVIER, donc le seul
     * qui ait un etat « en cours de saisie ». Tout le reste se regle d'un
     * clic et n'a rien a retenir.
     *
     * Pendant la saisie, l'aide est remplacee par ce que font les deux
     * touches utiles : une phrase d'aide qu'on a deja lue vaut moins, a cet
     * instant, que de savoir comment sortir du champ.
     */
    private int ligneTexte(DrawContext ctx, int x, int y, int w, int mouseX, int mouseY,
                           final String id, final Reglage r, final String courante,
                           final HudMod mod, final Reglage lie) {
        final String clef = id + "/" + r.cle;
        final boolean saisi = clef.equals(texteSaisi);

        /* L'aide cede la place, dans cet ordre, a ce qui presse le plus : la
           saisie en cours, la capture en cours, puis un conflit de touche. */
        String aide = r.aide;
        int couleurAide = Draw.MUTED;
        if (lie != null) {
            final String avert = mod == null ? null : mod.avertissement(lie.cle);
            if ((id + "/" + lie.cle).equals(toucheSaisie)) {
                aide = AIDE_CAPTURE;
                couleurAide = Draw.ACCENT_T;
            } else if (avert != null) {
                aide = avert;
                couleurAide = Draw.AMBRE;
            }
        }
        if (saisi) {
            aide = "Entree pour valider  ·  Echap pour annuler";
            couleurAide = Draw.MUTED;
        }
        /* Avec une touche, les commandes occupent pres du double : l'aide
           s'arrete avant elles. */
        if (lie != null && aide != null) aide = Draw.truncate(aide, w - 250);

        final int h = cadreLigne(ctx, x, y, w, mouseX, mouseY, r.libelle, aide, true, couleurAide);

        final String valeur = saisi ? texteBrouillon : courante;

        final int cw = lie == null ? 160 : 132;
        final int cx = x + w - 10 - cw;
        final int cy = y + (h - 14) / 2;
        final boolean survol = Draw.hover(mouseX, mouseY, x, y, w, h);

        if (saisi) {
            texteX = cx; texteY = cy; texteW = cw; texteH = 14;
        }

        Draw.roundRect(ctx, cx, cy, cw, 14, 2, Draw.alpha(Draw.BG, 210));
        Draw.outline(ctx, cx, cy, cw, 14,
            saisi ? Draw.ACCENT_T : (survol ? Draw.ACCENT : Draw.alpha(Draw.LINE, 140)));

        final boolean vide = valeur.isEmpty();

        /* « (vide) » plutot qu'un cadre blanc : un emplacement libre est une
           valeur legitime, et un cadre vide se lit comme un defaut
           d'affichage. */
        String vu = vide ? "(vide)" : valeur;

        /* Le curseur clignote. Immobile, il se confond avec un caractere de
           la valeur — et l'on ne sait plus si le champ ecoute. */
        if (saisi && (System.currentTimeMillis() / 500) % 2 == 0) vu = vu + "_";

        Draw.text(ctx, Draw.truncate(vu, cw - 8), cx + 4, cy + 3,
                  vide && !saisi ? Draw.MUTED : Draw.TEXT);

        /* Le bouton de touche AVANT la ligne : ici les clics vont au premier
           cadre trouve, et la ligne entiere couvre le bouton. */
        if (lie != null) {
            boutonTouche(ctx, cx - 8 - LARG_TOUCHE - 14, y + (h - 14) / 2,
                         mouseX, mouseY, id, mod, lie);
        }
        hotspots.add(new Hotspot(x, y, w, h, () -> ouvrirSaisie(id, r)));
        return y + h + 4;
    }

    private static final String AIDE_CAPTURE =
        "Appuie sur une touche  ·  Suppr efface  ·  Echap annule";
    private static final int LARG_TOUCHE = 74;

    /** Une TOUCHE seule sur sa ligne (sans macro devant elle). */
    private int ligneTouche(DrawContext ctx, int x, int y, int w, int mouseX, int mouseY,
                            final String id, final HudMod mod, final Reglage r) {
        String aide = r.aide;
        int couleurAide = Draw.MUTED;
        final String avert = mod == null ? null : mod.avertissement(r.cle);
        if ((id + "/" + r.cle).equals(toucheSaisie)) {
            aide = AIDE_CAPTURE;
            couleurAide = Draw.ACCENT_T;
        } else if (avert != null) {
            aide = avert;
            couleurAide = Draw.AMBRE;
        }
        final int h = cadreLigne(ctx, x, y, w, mouseX, mouseY, r.libelle, aide, true, couleurAide);
        boutonTouche(ctx, x + w - 10 - LARG_TOUCHE - 14, y + (h - 14) / 2,
                     mouseX, mouseY, id, mod, r);
        return y + h + 4;
    }

    /**
     * Le bouton qui montre la touche assignee et la capture au clic, suivi
     * d'une croix qui l'efface.
     */
    private void boutonTouche(DrawContext ctx, int bx, int by, int mouseX, int mouseY,
                              final String id, final HudMod mod, final Reglage r) {
        final boolean capte = (id + "/" + r.cle).equals(toucheSaisie);
        final String v = ModManager.option(id, r.cle, r.defaut);
        final boolean conflit = mod != null && mod.avertissement(r.cle) != null;
        final boolean survol = Draw.hover(mouseX, mouseY, bx, by, LARG_TOUCHE, 14);

        Draw.roundRect(ctx, bx, by, LARG_TOUCHE, 14, 2, Draw.alpha(Draw.BG, 220));
        Draw.outline(ctx, bx, by, LARG_TOUCHE, 14,
            capte ? Draw.ACCENT_T
                  : (conflit ? Draw.AMBRE
                             : (survol ? Draw.ACCENT : Draw.alpha(Draw.LINE, 140))));
        final String vu = capte
            ? ((System.currentTimeMillis() / 400) % 2 == 0 ? "> ? <" : ">   <")
            : (v.isEmpty() ? "Aucune" : Touches.libelle(v));
        Draw.centered(ctx, Draw.truncate(vu, LARG_TOUCHE - 6), bx + LARG_TOUCHE / 2, by + 3,
            capte ? Draw.ACCENT_T
                  : (v.isEmpty() ? Draw.MUTED : (conflit ? Draw.AMBRE : Draw.TEXT)));

        /* La croix d'abord, pour la meme raison que le bouton avant la
           ligne : le premier cadre trouve recoit le clic. */
        if (!v.isEmpty() && !capte) {
            final int xx = bx + LARG_TOUCHE + 2;
            final boolean sx = Draw.hover(mouseX, mouseY, xx, by, 12, 14);
            Draw.roundRect(ctx, xx, by, 12, 14, 2, Draw.alpha(sx ? Draw.SURFACE : Draw.BG, 220));
            Draw.centered(ctx, "x", xx + 6, by + 3, sx ? Draw.ROUGE : Draw.TEXT2);
            hotspots.add(new Hotspot(xx, by, 12, 14, () -> poserOption(id, r, "")));
        }
        hotspots.add(new Hotspot(bx, by, LARG_TOUCHE, 14, () -> ouvrirTouche(id, r)));
    }

    private void ouvrirTouche(String id, Reglage r) {
        if (texteSaisi != null) validerSaisie();
        toucheSaisie = id + "/" + r.cle;
        toucheMod = id;
        toucheReglage = r;
    }

    private void annulerTouche() {
        toucheSaisie = null;
        toucheMod = null;
        toucheReglage = null;
    }

    private void ouvrirSaisie(String id, Reglage r) {
        /* Deja ouvert sur CE champ : rien a faire.
         *
         * Sans ce retour, un clic dans le champ en cours validait puis
         * reouvrait — donc une requete a l'API locale du launcher a chaque
         * clic, pour une valeur inchangee. */
        final String clef = id + "/" + r.cle;
        if (clef.equals(texteSaisi)) return;

        /* Un AUTRE champ deja ouvert est VALIDE, pas abandonne : on vient de
           cliquer ailleurs, pas sur « annuler ». */
        if (texteSaisi != null) validerSaisie();

        texteSaisi = clef;
        texteMod = id;
        texteReglage = r;
        texteBrouillon = ModManager.option(id, r.cle, r.defaut);
    }

    private void validerSaisie() {
        final String id = texteMod;
        final Reglage r = texteReglage;
        final String v = texteBrouillon;
        annulerSaisie();

        /* `poserOption` passe par `normaliser` : la ligne est nettoyee et
           bornee la, pas ici. Un second nettoyage a cet endroit serait une
           deuxieme regle a tenir a jour, et c'est precisement ce que
           `normaliser` existe pour eviter. */
        if (id != null && r != null) poserOption(id, r, v);
    }

    private void annulerSaisie() {
        texteSaisi = null;
        texteBrouillon = "";
        texteReglage = null;
        texteMod = null;
    }

    private int ligneCurseur(DrawContext ctx, int x, int y, int w, int mouseX, int mouseY,
                             final String id, final Reglage r, String courante) {
        final int h = cadreLigne(ctx, x, y, w, mouseX, mouseY, r.libelle, r.aide, false);

        int valeur;
        try {
            valeur = Integer.parseInt(courante);
        } catch (NumberFormatException e) {
            valeur = r.min;
        }

        final String texte = String.valueOf(valeur);
        final int tw = 28;
        final int gw = 86;
        final int gx = x + w - 10 - tw - 8 - gw;
        final int gy = y + (h - 4) / 2;

        Draw.text(ctx, texte, x + w - 10 - tw + (tw - Draw.width(texte)) / 2,
                  y + (h - 8) / 2, Draw.WARN);

        Draw.roundRect(ctx, gx, gy, gw, 4, 2, Draw.alpha(Draw.BG, 220));
        final float part = r.max == r.min ? 0f : (valeur - r.min) / (float) (r.max - r.min);
        Draw.roundRect(ctx, gx, gy, Math.round(gw * part), 4, 2, Draw.alpha(Draw.ACCENT_T, 190));

        final int px = gx + Math.round((gw - 8) * part);
        boolean sv = Draw.hover(mouseX, mouseY, gx - 6, y, gw + 12, h);
        Draw.roundRect(ctx, px, gy - 3, 8, 10, 2, sv ? Draw.TEXT : Draw.TEXT2);

        /* Toute la bande est cliquable, pas seulement la poignee : viser huit
           pixels a la souris, en pleine partie, serait une exigence inutile.
           Le clic pose la valeur, le glissement la suit (voir mouseDragged). */
        final int fgx = gx, fgw = gw;
        hotspots.add(new Hotspot(gx - 6, y, gw + 12, h, () -> {
            curseurSaisi = r.cle;
            curseurX = fgx;
            curseurW = fgw;
            poserCurseur(id, r, derniereSourisX);
        }));
        return y + h + 4;
    }

    /** Traduit une abscisse de souris en valeur, et la pose. */
    private void poserCurseur(String id, Reglage r, int sourisX) {
        if (curseurW <= 0) return;
        float part = (sourisX - curseurX) / (float) curseurW;
        if (part < 0f) part = 0f;
        if (part > 1f) part = 1f;
        int brute = r.min + Math.round(part * (r.max - r.min));

        /* On n'ecrit QUE si la valeur change reellement. Sans ce test, un
           glissement de cent pixels enverrait cent requetes au launcher pour
           une dizaine de crans distincts. */
        String v = r.normaliser(String.valueOf(brute));
        if (v == null || v.equals(ModManager.option(id, r.cle, r.defaut))) return;
        poserOption(id, r, v);
    }

    /**
     * Pose une valeur, et dit honnetement si elle a pu etre retenue.
     *
     * Meme contrat que la bascule : le reglage prend effet IMMEDIATEMENT — le
     * joueur le voit — et la persistance passe par le launcher. Quand il ne
     * repond pas, le reglage vaut pour cette partie et on le dit, plutot que
     * de l'annuler sous les yeux de quelqu'un qui vient de le voir prendre
     * effet.
     */
    private void poserOption(String id, Reglage r, String valeur) {
        boolean retenu = ModManager.setOption(id, r.cle, valeur);
        String lu = ModManager.option(id, r.cle, r.defaut);
        showNotice(r.libelle + " : " + r.etiquetteDe(lu)
                   + (retenu ? "" : " — pour cette partie seulement (launcher injoignable)."));
    }

    /** Ouvre le detail d'un mod. */
    private void ouvrir(String id) {
        ouvert = id;
        curseurSaisi = null;
    }

    private void drawEntete(DrawContext ctx, int mouseX, int mouseY) {
        Draw.text(ctx, "MODS", PAD, PAD, Draw.TEXT);

        /* Le compte se calcule, il n'est pas ecrit en dur : une liste qui
           annonce un nombre faux est pire qu'une liste sans nombre. */
        int actifs = 0;
        int reglables = 0;
        for (String id : ModManager.modsConnus()) {
            if (ModManager.isModEnabled(id)) actifs++;
            if (ModManager.reglable(id)) reglables++;
        }
        Draw.text(ctx, actifs + " actifs sur " + ModManager.modsConnus().size()
                       + "  ·  " + reglables + " reglables ici",
                  PAD, PAD + 12, Draw.TEXT2);

        /* La recherche, a droite : les filtres de categorie prennent la
           gauche, qui se lit en premier. */
        final int cw = Math.min(200, width / 3);
        final int cx = width - PAD - cw;
        final int cy = PAD + 24;
        Draw.roundRect(ctx, cx, cy, cw, 14, 2, Draw.alpha(Draw.BG, 170));
        Draw.outline(ctx, cx, cy, cw, 14, recherche.isEmpty() ? Draw.LINE : Draw.ACCENT_T);

        if (recherche.isEmpty()) {
            Draw.text(ctx, "Tape pour chercher", cx + 6, cy + 3, Draw.MUTED);
        } else {
            boolean curseur = (System.currentTimeMillis() / 500) % 2 == 0;
            Draw.text(ctx, Draw.truncate(recherche + (curseur ? "_" : ""), cw - 12),
                      cx + 6, cy + 3, Draw.TEXT);
        }

        drawFiltres(ctx, mouseX, mouseY, cx - 8);

        Draw.rect(ctx, PAD, PAD + 44, width - PAD * 2, 1, Draw.LINE);
    }

    /**
     * Les categories, en pastilles.
     *
     * Elles viennent du launcher, qui range deja les mods ainsi. Une
     * categorie que CET arbre ne porte pas — le catalogue couvre les deux
     * versions — n'apparait pas : une pastille qui ne rend rien est un
     * chemin vers une grille vide.
     */
    private void drawFiltres(DrawContext ctx, int mouseX, int mouseY, int limite) {
        int x = PAD;
        final int y = PAD + 24;

        x = pastille(ctx, x, y, "TOUT", categorie == null,
                     ModManager.modsConnus().size(), mouseX, mouseY,
                     () -> { categorie = null; offset = 0; });

        for (ModManager.Section sec : ModManager.sections()) {
            int n = 0;
            for (String id : sec.ids()) if (ModManager.modsConnus().contains(id)) n++;
            if (n == 0) continue;

            final String titre = sec.titre();
            final int l = Draw.width(titre.toUpperCase()) + 24;
            if (x + l > limite) break;   // on ne deborde pas sur la recherche

            x = pastille(ctx, x, y, titre.toUpperCase(),
                         titre.equals(categorie), n, mouseX, mouseY,
                         () -> { categorie = titre; offset = 0; });
        }
    }

    private int pastille(DrawContext ctx, int x, int y, String libelle, boolean choisie,
                         int compte, int mouseX, int mouseY, Runnable action) {
        final int w = Draw.width(libelle) + 22;
        boolean survol = Draw.hover(mouseX, mouseY, x, y, w, 14);

        Draw.roundRect(ctx, x, y, w, 14, 2,
            choisie ? Draw.alpha(Draw.ACCENT_T, 70)
                    : survol ? Draw.alpha(Draw.SURFACE, 200) : Draw.alpha(Draw.BG, 170));
        Draw.outline(ctx, x, y, w, 14, choisie ? Draw.ACCENT_T : Draw.alpha(Draw.LINE, 140));
        Draw.text(ctx, libelle, x + 6, y + 3, choisie ? Draw.TEXT : Draw.TEXT2);

        /* Le compte sur la pastille : il dit ce qu'on va trouver avant de
           cliquer, ce qu'un titre de section ne faisait pas. */
        String n = String.valueOf(compte);
        Draw.text(ctx, n, x + w - 4 - Draw.width(n), y + 3, Draw.MUTED);

        hotspots.add(new Hotspot(x, y, w, 14, action));
        return x + w + 4;
    }

    private int listeY() {
        return PAD + 52;
    }

    /* ------------------------------------------------------------------ */
    /* La grille de cartes, facon Lunar                                     */
    /* ------------------------------------------------------------------ */

    private static final int CARTE_MIN = 190;
    private static final int CARTE_H = 52;
    private static final int CARTE_GAP = 8;

    private static final int[] TEINTES = {
        Draw.ACCENT, Draw.VERT, Draw.AMBRE, Draw.CIEL, Draw.VIOLET, Draw.ROUGE,
    };

    /** Nombre de colonnes de la grille. */
    private int colonnesGrille() {
        int w = width - PAD * 2;
        /* Au plus cinq cartes par rangee : plus grandes, plus lisibles. */
        return Math.max(1, Math.min(5, (w + CARTE_GAP) / (CARTE_MIN + CARTE_GAP)));
    }

    /** Nombre de rangees de cartes qui tiennent a l'ecran. */
    private int rangeesVisibles() {
        int dispo = height - listeY() - 34;   // 34 : la place du pied
        return Math.max(1, (dispo + CARTE_GAP) / (CARTE_H + CARTE_GAP));
    }

    /** La teinte d'un mod : celle de sa categorie. */
    private static int teinte(String id) {
        List<ModManager.Section> secs = ModManager.sections();
        for (int i = 0; i < secs.size(); i++) {
            if (secs.get(i).ids().contains(id)) return TEINTES[i % TEINTES.length];
        }
        return Draw.MUTED;
    }

    /** Les initiales d'un mod, pour son icone : « Armor Status » -> « AS ». */
    private static String initiales(String nom) {
        StringBuilder sb = new StringBuilder();
        String[] mots = nom.trim().split("\\s+");
        for (int i = 0; i < mots.length && sb.length() < 2; i++) {
            if (mots[i].length() > 0 && Character.isLetterOrDigit(mots[i].charAt(0))) {
                sb.append(Character.toUpperCase(mots[i].charAt(0)));
            }
        }
        if (sb.length() == 0 && nom.length() > 0) sb.append(Character.toUpperCase(nom.charAt(0)));
        return sb.toString();
    }

    private void drawGrille(DrawContext ctx, int mouseX, int mouseY) {
        final List<String> ids = visibles();
        final int x = PAD;
        final int w = width - PAD * 2;
        final int y0 = listeY();

        /* Une recherche ou un filtre sans resultat doit se dire : une grille
           vide, sans un mot, laisse croire que les mods ont disparu. */
        if (ids.isEmpty()) {
            Draw.centered(ctx, !recherche.isEmpty()
                ? "Aucun mod ne correspond a « " + recherche + " »."
                : "Aucun mod dans cette categorie.", x + w / 2, y0 + 40, Draw.MUTED);
            return;
        }

        final int cols = colonnesGrille();
        final int cw = (w - (cols - 1) * CARTE_GAP) / cols;
        final int n = rangeesVisibles();
        final int total = (ids.size() + cols - 1) / cols;
        if (offset > Math.max(0, total - n)) offset = Math.max(0, total - n);
        if (offset < 0) offset = 0;

        for (int r = offset; r < total && r < offset + n; r++) {
            for (int c = 0; c < cols; c++) {
                int i = r * cols + c;
                if (i >= ids.size()) break;
                drawCarte(ctx, ids.get(i), x + c * (cw + CARTE_GAP),
                          y0 + (r - offset) * (CARTE_H + CARTE_GAP), cw, mouseX, mouseY);
            }
        }

        /* Reperes de defilement : sans eux, rien ne distingue « fin de la
           grille » de « la grille s'arrete la ». */
        if (total > n) {
            String pos = "rangees " + (offset + 1) + "-" + Math.min(total, offset + n)
                       + " sur " + total + "  ·  molette";
            Draw.textNoShadow(ctx, pos, x + w - Draw.width(pos), PAD + 13, Draw.MUTED);
        }
    }

    /**
     * Une carte : l'icone du mod, son nom, ce qu'il fait, et en bas la barre
     * d'etat qui BASCULE (verte allumee, rouge eteinte). Le reste de la carte
     * ouvre ses reglages — « quand je clique sur le mod, ses parametres,
     * comme sur Lunar ».
     */
    private void drawCarte(DrawContext ctx, final String id, int x, int y, int w,
                           int mouseX, int mouseY) {
        final boolean actif = ModManager.isModEnabled(id);
        final boolean reglable = ModManager.reglable(id);
        final boolean survol = Draw.hover(mouseX, mouseY, x, y, w, CARTE_H);
        final int teinte = teinte(id);
        final boolean allume = actif || !reglable;

        /* Carte de verre : grise au repos, lavee de vert quand le mod tourne. */
        final int fond = allume
            ? Draw.alpha(Draw.VERT, survol ? 70 : 48)
            : Draw.alpha(0xFFBEBEC8, survol ? 52 : 34);
        Draw.roundRect(ctx, x, y, w, CARTE_H, 8, fond);
        Draw.outline(ctx, x, y, w, CARTE_H, allume
            ? Draw.alpha(Draw.VERT, survol ? 190 : 120) : Draw.alpha(0xFFFFFFFF, survol ? 90 : 48));
        Draw.rect(ctx, x + 8, y + 1, w - 16, 1, Draw.alpha(0xFFFFFFFF, allume ? 70 : 50));

        /* La tuile de l'icone, arrondie. */
        final int ic = 40;
        final int ix = x + 7;
        final int iy = y + (CARTE_H - ic) / 2;
        Draw.roundRect(ctx, ix, iy, ic, ic, 8, allume ? Draw.alpha(Draw.VERT, 60) : Draw.alpha(0xFFFFFFFF, 30));
        Draw.outline(ctx, ix, iy, ic, ic, Draw.alpha(0xFFFFFFFF, allume ? 70 : 40));
        final int teinteIcone = allume ? 0xFFFFFFFF : Draw.alpha(0xFFFFFFFF, 190);
        if (!IconesMods.dessiner(ctx, id, ix + (ic - 32) / 2, iy + (ic - 32) / 2, 4, teinteIcone)) {
            String ini = initiales(ModManager.nomMod(id));
            float k = 2.0f;
            Draw.grand(ctx, ini, ix + (ic - Draw.largeurGrand(ini, k)) / 2, iy + 13, k, teinteIcone);
        }

        /* L'interrupteur, a droite : vert allume, gris eteint. */
        final int iw = 30, ih = 16;
        final int sx = x + w - 8 - iw;
        final int sy = y + 9;
        final int tx = ix + ic + 8;
        final int tl = sx - tx - 6;
        Draw.text(ctx, Draw.truncate(ModManager.nomMod(id), tl), tx, y + 11, 0xFFFFFFFF);
        String desc = ModManager.descMod(id);
        if (desc.length() > 0) {
            Draw.textNoShadow(ctx, Draw.truncate(desc, w - (tx - x) - 8), tx, y + 28, Draw.alpha(0xFFFFFFFF, 175));
        }
        if (reglable) {
            Draw.roundRect(ctx, sx, sy, iw, ih, 8, actif ? 0xFF34C759 : Draw.alpha(0xFF78788C, 200));
            Draw.roundRect(ctx, actif ? sx + iw - ih + 1 : sx + 1, sy + 1, ih - 2, ih - 2, 7, 0xFFFFFFFF);
        } else {
            final boolean inerte = ModManager.indisponible(id);
            final String etat = inerte ? "SANS EFFET" : "TOUJOURS ACTIF";
            Draw.textNoShadow(ctx, etat, x + w - 8 - Draw.width(etat), y + 5,
                              inerte ? Draw.WARN : Draw.alpha(0xFFFFFFFF, 150));
        }
        if (survol && reglable) {
            String r = "Regler";
            Draw.textNoShadow(ctx, r, x + w - 8 - Draw.width(r), y + CARTE_H - 12, Draw.alpha(0xFFFFFFFF, 190));
        }
        /* Ici le PREMIER hotspot touche gagne : l'interrupteur se pose AVANT la carte. */
        if (reglable) {
            hotspots.add(new Hotspot(sx - 4, sy - 3, iw + 8, ih + 6, () -> basculer(id)));
        }
        hotspots.add(new Hotspot(x, y, w, CARTE_H, () -> ouvrir(id)));
    }

    /**
     * Coupe un texte en lignes qui tiennent dans une largeur.
     *
     * Aux ESPACES, jamais au milieu d'un mot : « Coordonnees, biome et
     * direct- / ion » se lit plus mal qu'une ligne tronquee. La derniere
     * ligne est tronquee avec des points de suspension plutot que coupee
     * net, pour qu'on sache qu'il en manque.
     */
    private static List<String> couper(String texte, int largeur, int maxLignes) {
        List<String> out = new ArrayList<>();
        StringBuilder courante = new StringBuilder();

        for (String mot : texte.split(" ")) {
            String essai = courante.length() == 0 ? mot : courante + " " + mot;
            if (Draw.width(essai) <= largeur) {
                courante.setLength(0);
                courante.append(essai);
            } else {
                if (courante.length() > 0) out.add(courante.toString());
                courante.setLength(0);
                courante.append(mot);
                if (out.size() == maxLignes - 1) break;
            }
        }
        if (courante.length() > 0 && out.size() < maxLignes) {
            out.add(Draw.truncate(courante.toString(), largeur));
        }
        return out;
    }

    private void basculer(String id) {
        boolean vise = !ModManager.isModEnabled(id);
        boolean persiste = ModManager.setModEnabled(id, vise);

        if (persiste) {
            showNotice(ModManager.nomMod(id) + (vise ? " active." : " eteint."));
        } else {
            /* Le reglage EST applique — il l'est dans la carte en memoire, et
               le joueur le voit a l'ecran. Ce qui a echoue, c'est de le
               retenir. Le dire tel quel evite qu'il rebascule dix fois en
               croyant que rien ne se passe. */
            showNotice(ModManager.nomMod(id) + (vise ? " active" : " eteint")
                       + " — pour cette partie seulement (launcher injoignable).");
        }
    }

    private void drawPied(DrawContext ctx, int mouseX, int mouseY) {
        final int by = height - 26;
        Draw.rect(ctx, PAD, by - 8, width - PAD * 2, 1, Draw.LINE);

        if (notice != null) {
            if (System.currentTimeMillis() > noticeUntil) {
                notice = null;
            } else {
                Draw.text(ctx, Draw.truncate(notice, width - PAD * 2 - 90),
                          PAD, by + 4, Draw.WARN);
            }
        }

        /* Bascule groupee, portee au RESULTAT AFFICHE.
         *
         * « Tout eteindre » sur une grille filtree ne doit toucher que ce
         * qui est visible : eteindre quarante mods qu'on ne voit pas
         * obligerait a les rallumer un par un pour comprendre ce qui a
         * disparu. */
        final boolean filtre = !recherche.isEmpty() || categorie != null;
        final int gw = filtre ? 96 : 76;
        if (notice == null) {
            int gx = PAD;
            for (int k = 0; k < 2; k++) {
                final boolean vise = k == 0;
                final int bx = gx;
                boolean sv = Draw.hover(mouseX, mouseY, bx, by, gw, 16);
                Draw.roundRect(ctx, bx, by, gw, 16, 2,
                    sv ? Draw.alpha(Draw.SURFACE, 235) : Draw.alpha(Draw.BG2, 190));
                Draw.outline(ctx, bx, by, gw, 16,
                    sv ? Draw.LINE : Draw.alpha(Draw.LINE, 120));
                Draw.centered(ctx,
                    (vise ? "TOUT ACTIVER" : "TOUT ETEINDRE") + (filtre ? " (VU)" : ""),
                    bx + gw / 2, by + 4, sv ? Draw.TEXT : Draw.TEXT2);
                hotspots.add(new Hotspot(bx, by, gw, 16, () -> basculerVisibles(vise)));
                gx += gw + 6;
            }

            /* « DISPOSITION » seul ne disait pas de quoi.

               Le joueur a reclame deux fois « le bouton Edit HUD layout
               comme sur Lunar » alors qu'il l'avait sous les yeux. Un
               libelle qu'on ne relie pas a ce qu'il ouvre vaut un bouton
               absent — il porte donc maintenant le titre exact de l'ecran
               auquel il mene.

               Et la largeur suit le texte au lieu d'etre figee a 92 : le
               libelle a grandi, un bouton trop etroit l'aurait tronque au
               milieu d'un mot. */
            final int dw = Draw.width("DISPOSITION DU HUD") + 16;
            boolean sd = Draw.hover(mouseX, mouseY, gx, by, dw, 16);
            Draw.roundRect(ctx, gx, by, dw, 16, 2,
                sd ? Draw.alpha(Draw.SURFACE, 235) : Draw.alpha(Draw.BG2, 190));
            Draw.outline(ctx, gx, by, dw, 16, sd ? Draw.ACCENT_T : Draw.alpha(Draw.LINE, 120));
            Draw.centered(ctx, "DISPOSITION DU HUD", gx + dw / 2, by + 4, sd ? Draw.TEXT : Draw.TEXT2);
            hotspots.add(new Hotspot(gx, by, dw, 16,
                () -> this.client.setScreen(new EverGreenHudScreen(this))));
        }

        final int bw = 74;
        final int bx = width - PAD - bw;
        boolean survol = Draw.hover(mouseX, mouseY, bx, by, bw, 16);
        Draw.roundRect(ctx, bx, by, bw, 16, 2,
            survol ? Draw.alpha(Draw.SURFACE, 235) : Draw.alpha(Draw.BG2, 190));
        Draw.outline(ctx, bx, by, bw, 16, survol ? Draw.ACCENT_T : Draw.LINE);
        Draw.centered(ctx, "RETOUR", bx + bw / 2, by + 4,
                      survol ? Draw.TEXT : Draw.TEXT2);
        hotspots.add(new Hotspot(bx, by, bw, 16, () -> this.client.setScreen(parent)));
    }

    private void showNotice(String texte) {
        notice = texte;
        noticeUntil = System.currentTimeMillis() + 4000;
    }

    /* ------------------------------------------------------------------ */
    /* Entrees                                                             */
    /* ------------------------------------------------------------------ */

    @Override
    public boolean mouseClicked(net.minecraft.client.gui.Click click, boolean doubleClic) {
        final float f = Echelle.facteur(this.width);
        final double mx = click.x() / f;
        final double my = click.y() / f;

        if (click.button() != 0) return super.mouseClicked(click, doubleClic);

        /* Un clic HORS du champ en cours vaut validation.
         *
         * C'est la convention de tous les champs de texte, et l'inverse —
         * perdre la saisie — serait le pire des deux : on ne retrouve pas une
         * ligne qu'on vient d'ecrire. Valide AVANT la distribution, pour que
         * le clic qui suit agisse sur une valeur deja enregistree. */
        if (texteSaisi != null
            && !Draw.hover((int) mx, (int) my, texteX, texteY, texteW, texteH)) {
            validerSaisie();
        }
        /* Un clic abandonne la capture de touche : la souris n'est pas une
           touche du clavier, et attendre encore ferait prendre la prochaine
           frappe — destinee a autre chose — pour la touche voulue. */
        if (toucheSaisie != null) annulerTouche();

        for (Hotspot h : hotspots) {
            if (mx >= h.x() && mx <= h.x() + h.w() && my >= h.y() && my <= h.y() + h.h()) {
                try {
                    h.action().run();
                } catch (Throwable t) {
                    // Un bouton fautif ne doit pas fermer le menu ni figer le
                    // jeu : le joueur doit pouvoir revenir a sa partie.
                    fr.evergreen.mods.EverGreenModsEntrypoint.LOGGER.warn(
                        "Action de l'ecran Mods en echec.", t);
                    showNotice("Action impossible.");
                }
                return true;
            }
        }
        return super.mouseClicked(click, doubleClic);
    }

    @Override
    public boolean mouseScrolled(double mx, double my, double h, double v) {
        /* Rien a faire defiler dans le detail : ses reglages tiennent a
           l'ecran, et un offset change la en douce deplacerait la grille
           qu'on retrouverait en revenant. */
        if (ouvert != null) return true;
        offset -= (int) Math.signum(v);
        return true;
    }

    /**
     * Le glissement d'une glissiere de reglage.
     *
     * `Click` porte le bouton et la position en 1.21.11 ; le deplacement
     * arrive en plus, en coordonnees du repere REEL. Sans la division par le
     * facteur, la valeur posee serait celle d'un point qu'on ne vise pas.
     */
    @Override
    public boolean mouseDragged(net.minecraft.client.gui.Click click,
                                double deltaX, double deltaY) {
        if (curseurSaisi == null || ouvert == null) {
            return super.mouseDragged(click, deltaX, deltaY);
        }
        final float f = Echelle.facteur(this.width);
        final int mouseX = (int) (click.x() / f);

        HudMod mod = HudRenderer.parId(ouvert);
        if (mod == null) return true;
        for (Reglage r : mod.reglages()) {
            if (curseurSaisi.equals(r.cle)) {
                poserCurseur(ouvert, r, mouseX);
                return true;
            }
        }
        return true;
    }

    @Override
    public boolean mouseReleased(net.minecraft.client.gui.Click click) {
        curseurSaisi = null;
        return super.mouseReleased(click);
    }

    /* Les evenements clavier sont eux aussi passes a des enregistrements en
       1.21.11 : KeyInput porte le code, CharInput le caractere. Garder les
       anciennes signatures aurait ete pire qu'une erreur de compilation —
       sans @Override, les methodes existeraient, ne seraient jamais
       appelees, et l'ecran cesserait de repondre au clavier sans un mot. */
    @Override
    public boolean keyPressed(net.minecraft.client.input.KeyInput entree) {
        final int key = entree.getKeycode();

        /* La capture de touche avant TOUT, y compris la saisie de texte :
           elle doit pouvoir recevoir Echap, Entree ou Alt sans qu'aucun
           autre bloc ne les interprete. */
        if (toucheSaisie != null) {
            final String id = toucheMod;
            final Reglage r = toucheReglage;
            annulerTouche();
            if (key == 256 || id == null || r == null) return true;   // Echap : on renonce
            if (key == 261) {                                          // Suppr : on efface
                poserOption(id, r, "");
                return true;
            }
            final String nom = Touches.nom(key);
            if (nom == null) {
                showNotice("Touche non prise en charge.");
                return true;
            }
            /* Le nom que GLFW donne a la touche dans la disposition du
               clavier : sur un AZERTY, la touche que GLFW numerote Q est
               celle marquee A, et c'est A qu'il faut afficher. */
            String libelle = "";
            try {
                final String local = org.lwjgl.glfw.GLFW.glfwGetKeyName(key, entree.scancode());
                if (local != null && Touches.libelleDefaut(nom).length() == 1) {
                    libelle = local.toUpperCase(java.util.Locale.ROOT);
                }
            } catch (Throwable ignore) {
            }
            poserOption(id, r, Touches.valeur(nom, libelle));
            return true;
        }

        /* La saisie d'abord, et elle consomme TOUT.
         *
         * Sans ce bloc en premier, Echap fermerait le detail au lieu
         * d'annuler la saisie. */
        if (texteSaisi != null) {
            if (key == 256) {                   // Echap : on renonce
                annulerSaisie();
                return true;
            }
            if (key == 257 || key == 335) {     // Entree, et celle du pave
                validerSaisie();
                return true;
            }
            if (key == 259) {                   // Retour arriere
                if (!texteBrouillon.isEmpty()) {
                    texteBrouillon = texteBrouillon.substring(
                        0, texteBrouillon.length() - 1);
                }
                return true;
            }
            /* Les autres touches sont avalees : le caractere lui-meme arrive
               par charTyped, et laisser passer ici ferait agir un raccourci
               de l'ecran pendant qu'on ecrit. */
            return true;
        }

        if (key == 256) {                       // Echap
            /* Du plus profond au plus large : le detail, puis les filtres,
               puis l'ecran. Quitter directement depuis le detail ferait
               perdre la grille et son filtre d'un seul geste. */
            if (ouvert != null) {
                ouvert = null;
                curseurSaisi = null;
                return true;
            }
            /* Echap rend d'abord les filtres, et ne quitte qu'ensuite.
               Sortir alors qu'un filtre masque quarante mods obligerait a
               rouvrir l'ecran pour comprendre pourquoi la grille paraissait
               vide. */
            if (!recherche.isEmpty()) {
                recherche = "";
                offset = 0;
                return true;
            }
            if (categorie != null) {
                categorie = null;
                offset = 0;
                return true;
            }
            this.client.setScreen(parent);
            return true;
        }
        if (key == 259) {                       // Retour arriere
            if (!recherche.isEmpty()) {
                recherche = recherche.substring(0, recherche.length() - 1);
                offset = 0;
            }
            return true;
        }
        return super.keyPressed(entree);
    }

    @Override
    public boolean charTyped(net.minecraft.client.input.CharInput entree) {
        /* `isValidChar` ecarte ce qui ne s'affiche pas — touches mortes,
           caracteres de controle — sans qu'on ait a tenir la liste. */
        if (!entree.isValidChar()) return super.charTyped(entree);

        /* La saisie d'un reglage passe avant tout le reste.
         *
         * La borne vient du reglage, pas d'une constante d'ici : c'est lui
         * qui sait ce que l'API locale acceptera d'enregistrer. */
        if (texteSaisi != null) {
            if (texteReglage != null
                && texteBrouillon.length() < texteReglage.maxLongueur) {
                texteBrouillon += entree.asString();
            }
            return true;
        }

        /* Et la frappe n'alimente la recherche que sur la GRILLE.
         *
         * Elle l'alimentait aussi depuis le DETAIL : taper une lettre y
         * construisait un filtre invisible, qu'on retrouvait en revenant a la
         * grille sans comprendre pourquoi elle paraissait vide. L'arbre 1.8.9
         * s'en garde depuis longtemps, et le commentaire qui l'explique s'y
         * trouve — celui-ci ne l'avait jamais recu. */
        if (ouvert == null && recherche.length() < 24) {
            recherche += entree.asString().toLowerCase();
            offset = 0;
            return true;
        }
        return super.charTyped(entree);
    }

    /* ------------------------------------------------------------------ */

    /** Sans accents ni casse : « Etiquettes » doit repondre a « etiquette ». */
    private static String plat(String s) {
        if (s == null) return "";
        String bas = s.toLowerCase();
        StringBuilder out = new StringBuilder(bas.length());
        for (int i = 0; i < bas.length(); i++) {
            char c = bas.charAt(i);
            switch (c) {
                case 'é', 'è', 'ê', 'ë' -> out.append('e');
                case 'à', 'â', 'ä' -> out.append('a');
                case 'î', 'ï' -> out.append('i');
                case 'ô', 'ö' -> out.append('o');
                case 'û', 'ü', 'ù' -> out.append('u');
                case 'ç' -> out.append('c');
                default -> out.append(c);
            }
        }
        return out.toString();
    }

    /**
     * Les mods affiches, dans l'ordre du catalogue.
     *
     * Calcule une fois par changement de filtre, pas a chaque image. Le
     * cache retient les DEUX filtres : n'en retenir qu'un laisserait la
     * grille figee au changement de l'autre — le genre de panne qu'on met
     * dix minutes a attribuer au cache plutot qu'au filtre.
     */
    private List<String> visibles() {
        /* DEUX CHAMPS et non une clef concatenee : concatener demande un
           separateur, et tout separateur peut un jour apparaitre dans une
           des deux valeurs — deux filtres differents donneraient alors la
           meme clef, et la grille resterait figee sans raison visible. */
        if (visibles != null
            && java.util.Objects.equals(cacheCategorie, categorie)
            && recherche.equals(cacheRecherche)) {
            return visibles;
        }

        List<String> depart = new ArrayList<>();
        if (categorie == null) {
            depart.addAll(ModManager.modsConnus());
        } else {
            for (ModManager.Section sec : ModManager.sections()) {
                if (!sec.titre().equals(categorie)) continue;
                for (String id : sec.ids()) {
                    /* Le catalogue du launcher couvre les DEUX versions. Un
                       mod qu'il nomme mais que cet arbre n'enregistre pas
                       donnerait une carte cliquable et sans effet. */
                    if (ModManager.modsConnus().contains(id)) depart.add(id);
                }
            }
        }

        List<String> out;
        if (recherche.isEmpty()) {
            out = depart;
        } else {
            final String q = plat(recherche);
            out = new ArrayList<>();
            for (String id : depart) {
                if (plat(ModManager.nomMod(id)).contains(q)
                    || plat(ModManager.descMod(id)).contains(q)
                    || plat(id).contains(q)) {
                    out.add(id);
                }
            }
        }

        visibles = out;
        cacheCategorie = categorie;
        cacheRecherche = recherche;
        return out;
    }

    /** Bascule tout ce que la grille montre ACTUELLEMENT. */
    private void basculerVisibles(boolean vise) {
        int touches = 0;
        for (String id : visibles()) {
            if (!ModManager.reglable(id)) continue;
            if (ModManager.isModEnabled(id) == vise) continue;
            if (ModManager.setModEnabled(id, vise)) touches++;
        }
        showNotice(touches == 0
            ? "Rien a changer."
            : touches + (vise ? " mod(s) active(s)." : " mod(s) eteint(s)."));
    }
}
