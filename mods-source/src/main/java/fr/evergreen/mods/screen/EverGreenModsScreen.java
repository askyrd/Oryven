package fr.evergreen.mods.screen;

import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.HudRenderer;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.util.Window;

import java.util.ArrayList;
import java.util.List;

/**
 * Reglage des mods DEPUIS LE JEU.
 *
 * ------------------------------------------------------------------------
 * Pourquoi cet ecran existe
 * ------------------------------------------------------------------------
 *
 * Le bouton « Mods » du menu EverGreen affichait « Les mods se reglent dans
 * le launcher. » — c'est-a-dire : quitte ta partie, va ailleurs, reviens.
 * Pour un reglage d'affichage qu'on veut justement juger EN REGARDANT
 * l'ecran de jeu, c'est le pire des allers-retours.
 *
 * ------------------------------------------------------------------------
 * Ce qui rend la bascule immediate
 * ------------------------------------------------------------------------
 *
 * HudRenderer relit mod.isEnabled() a chaque frame et a chaque tick. Changer
 * la carte en memoire suffit donc : il n'y a rien a recharger, rien a
 * reconstruire. C'etait deja vrai avant cet ecran — ce qui manquait, c'est
 * que ModManager.reg() ne construisait meme pas les mods eteints, si bien
 * qu'il n'y avait rien a rallumer.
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
 * Quand le launcher ne repond pas — ferme, API locale non demarree, port
 * pris — la bascule reste appliquee POUR CETTE PARTIE et l'ecran le dit.
 * L'inverse (annuler ce que le joueur vient de voir prendre effet parce
 * qu'une requete a echoue) serait plus deroutant que de le perdre au
 * prochain demarrage.
 *
 * ------------------------------------------------------------------------
 * Les mods permanents
 * ------------------------------------------------------------------------
 *
 * titlescreen et tabbadge sont l'identite du launcher, pas un confort. Ils
 * apparaissent, marques « TOUJOURS » et inertes, plutot que d'etre masques :
 * un joueur qui cherche « pourquoi je ne peux pas retirer le badge du TAB »
 * doit trouver la reponse ici, pas une absence.
 *
 * (L'interface du launcher, elle, les masque completement — la difference
 * est voulue : la, l'ecran sert a REGLER, et une carte inerte au milieu de
 * cartes reglables suggere un reglage. Ici l'ecran sert aussi a consulter
 * ce que le client fait tourner.)
 *
 * ------------------------------------------------------------------------
 * Ce qui n'est pas verifiable depuis l'environnement de developpement
 * ------------------------------------------------------------------------
 *
 * Comme les autres ecrans du projet : ce fichier compile contre des
 * declarations d'API RECONSTITUEES, pas contre les vraies classes de
 * Minecraft. Les formes employees ici sont celles deja utilisees par
 * EverGreenScreen et EverGreenMultiplayerScreen — mouseClicked(int,int,int)
 * protected et void, render(int,int,float), DrawContext reconstruit
 * localement. Elles ne sont pas devinees : elles sont copiees sur du code
 * qui vit deja dans ce paquet.
 */
public class EverGreenModsScreen extends Screen {

    private static final int PAD = 24;

    /* Une ligne de la liste.
     *
     * Resserree : a 22+3 pixels, six lignes seulement tenaient a l'ecran aux
     * echelles d'interface courantes — sur quarante-trois mods, l'ecran
     * donnait l'impression qu'il n'y en avait que six. La molette repare
     * l'acces au reste (voir Molette), mais montrer davantage d'un coup evite
     * d'avoir a defiler pour decouvrir que le catalogue existe. */
    /* La grille de cartes, portee depuis l arbre 1.21.
     *
     * La liste d une ligne par mod obligeait a parcourir cinquante et une
     * entrees a la verticale pour en trouver une, et laissait les trois
     * quarts de la largeur vides. Trois cartes par rangee montrent le
     * triple a hauteur egale, et chacune porte son nom, sa description et
     * son etat — ce que la ligne devait tasser sur une seule hauteur. */
    /* Le nombre de colonnes se DEDUIT de la largeur, il n est plus fige.
     *
     * Trois etait le bon compte sur la fenetre du jour ou la grille a ete
     * ecrite. Depuis, les ecrans EverGreen visent une largeur de composition
     * constante (voir Echelle) : trois cartes y laissent des cartes de plus
     * de trois cents pixels pour un nom et deux lignes de description, et
     * la moitie d un ecran large reste vide.
     *
     * On vise donc une LARGEUR DE CARTE et on en tire le compte. Deux au
     * minimum : une colonne unique redonnerait la liste qu on a remplacee. */
    private static final int CARTE_L_VISEE = 230;

    private int colonnes() {
        int dispo = width - PAD * 2 + GAP;
        return Math.max(2, Math.min(5, dispo / (CARTE_L_VISEE + GAP)));
    }

    private static final int CARTE_H  = 62;
    private static final int GAP      = 8;
    private static final int TITRE_H  = 22;

    private static final int ROW_H   = 30;
    private static final int ROW_GAP = 3;

    /** Pastille d'etat, a droite de chaque ligne. */
    private static final int PILL_W = 94;
    private static final int PILL_H = 20;

    private final Screen parent;

    /** Zones cliquables, reconstruites a chaque rendu. */
    private final List<Hotspot> hotspots = new ArrayList<Hotspot>();

    private static final class Hotspot {
        final int x, y, w, h;
        final Runnable action;
        final String label;

        Hotspot(int x, int y, int w, int h, Runnable action, String label) {
            this.x = x; this.y = y; this.w = w; this.h = h;
            this.action = action; this.label = label;
        }
    }

    /** Premiere ligne affichee. */
    private int offset = 0;

    /* Le mod dont on regle le detail, ou null si l'on est sur la grille.
     *
     * Un IDENTIFIANT et non l'objet : la grille se reconstruit a chaque
     * rendu, et retenir une instance ferait survivre un mod retire du
     * catalogue a l'ecran qui l'affiche. */
    private String ouvert = null;

    /* La glissiere qu'on tire, s'il y en a une. Le relachement est capte
       par mouseReleased ; sans cet etat, chaque pixel de deplacement
       enverrait une requete au launcher. */
    private String curseurSaisi = null;

    /* Saisie d'un reglage TEXTE.
     *
     * Un BROUILLON, et non la valeur elle-meme : chaque frappe retenue
     * enverrait une requete a l'API locale du launcher, soit une par
     * caractere. On compose ici, et on envoie une fois.
     *
     * Le reglage et le mod sont retenus avec, pour que la validation n'ait
     * pas a les rechercher — les retrouver par la cle supposerait que la
     * liste n'a pas change entre-temps. */
    private String texteSaisi = null;
    private String texteBrouillon = "";
    private Reglage texteReglage = null;
    private String texteMod = null;

    /* Le cadre du champ en cours, retenu au dessin : un clic au-dehors vaut
       validation, et il faut savoir ou est « dehors ». */
    private int texteX, texteY, texteW, texteH;
    private int curseurX = 0;
    private int curseurW = 0;

    /* La derniere abscisse de souris, dans le repere AGRANDI.
     *
     * Le clic sur une glissiere arrive par un Runnable, qui ne recoit pas
     * les coordonnees : les zones cliquables ne portent qu'une action. La
     * retenir au rendu est le chemin le plus court, et le rendu precede
     * toujours le clic. */
    private int derniereSourisX = 0;

    /** Message passager, en pied d'ecran. */
    private String notice = null;
    private long noticeUntil = 0;

    /* Ce que le joueur a tape. Quarante-trois mods dans une liste defilante,
       pendant une partie, avec une souris qu'on vient de liberer : chercher
       est le seul moyen raisonnable d'atteindre celui qu'on vise. */
    private String recherche = "";

    public EverGreenModsScreen(Screen parent) {
        this.parent = parent;
    }

    /* ------------------------------------------------------------------ */
    /* Cycle de vie                                                        */
    /* ------------------------------------------------------------------ */

    /**
     * Celui-ci met le jeu en PAUSE, contrairement au menu principal.
     *
     * La difference n'est pas cosmetique : cet ecran s'ouvre en pleine
     * partie. Laisser le monde tourner pendant qu'on regle ses mods
     * reviendrait a se faire tuer en consultant ses options.
     */
    @Override
    public boolean shouldPauseGame() {
        return true;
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
        hotspots.clear();
        derniereSourisX = mouseX;

        drawFond(ctx);

        if (ouvert != null) {
            drawDetail(ctx, mouseX, mouseY);
            drawPied(ctx, mouseX, mouseY);
            return;
        }

        drawEntete(ctx);
        drawListe(ctx, mouseX, mouseY);
        drawPied(ctx, mouseX, mouseY);
    }

    private void drawFond(DrawContext ctx) {
        /* Meme fond que les autres ecrans EverGreen : degrade puis vignette.
           Pas d'image — le dessin de texture n'est pas encore confirme pour
           cette version (voir l'en-tete d'EverGreenScreen). */
        Draw.vGradient(ctx, 0, 0, width, height, Draw.BG, Draw.BG2);

        /* Voile en haut de l'ecran, degrade jusqu'a l'invisible. lerp()
           interpole aussi la composante alpha, donc une teinte vers la meme
           teinte a alpha zero suffit — pas besoin d'un cas particulier.

           Draw.glow() aurait ete l'autre candidat, mais il trace des anneaux
           AUTOUR d'un rectangle, ce qui n'est pas ce qu'on veut ici, et il
           coute un contour par anneau a chacune des soixante images par
           seconde. */
        Draw.vGradient(ctx, 0, 0, width, 74,
                       Draw.alpha(Draw.ACCENT_T, 20), Draw.alpha(Draw.ACCENT_T, 0));
    }

    private void drawEntete(DrawContext ctx) {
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

        /* La barre de recherche.
         *
         * Elle n'a pas de champ a cliquer : toute frappe imprimable y va
         * directement. Avec une souris qu'on vient de liberer de la partie,
         * exiger un clic prealable est une etape de trop — mais il faut
         * alors que la barre DISE qu'elle ecoute, sinon la premiere lettre
         * tapee semble se perdre. */
        int by = PAD + 24;
        int bw = width - PAD * 2;
        Draw.roundRect(ctx, PAD, by, bw, 14, 2, Draw.alpha(Draw.BG, 170));
        Draw.outline(ctx, PAD, by, bw, 14, recherche.length() > 0 ? Draw.ACCENT_T : Draw.LINE);

        if (recherche.length() == 0) {
            Draw.text(ctx, "Tape pour chercher un mod", PAD + 6, by + 3, Draw.MUTED);
        } else {
            /* Le curseur clignotant : sans lui, on ne sait pas si la frappe
               est prise en compte ou si l'ecran a simplement fige. */
            boolean visible = (System.currentTimeMillis() / 500) % 2 == 0;
            Draw.text(ctx, recherche + (visible ? "_" : ""), PAD + 6, by + 3, Draw.TEXT);

            String aide = "Echap efface";
            Draw.text(ctx, aide, PAD + bw - 6 - Draw.width(aide), by + 3, Draw.MUTED);
        }

        Draw.rect(ctx, PAD, PAD + 42, width - PAD * 2, 1, Draw.LINE);
    }

    /** Ordonnee de la premiere ligne. Elle suit la barre de recherche. */
    private int listeY() {
        return PAD + 50;
    }

    /** Nombre de lignes qui tiennent a l'ecran. */
    private int visibles() {
        int dispo = height - listeY() - 34;   // 34 : la place du pied
        return Math.max(1, dispo / (ROW_H + ROW_GAP));
    }

    /**
     * Le plan de la liste : des titres de section et des mods.
     *
     * Les sections viennent du launcher, qui les affiche deja ainsi. Une
     * liste plate de quarante-quatre entrees se parcourt une par une ; six
     * groupes nommes se survolent. Quand le launcher est plus ancien et
     * n en envoie pas, on retombe sur la liste plate — ce qui a toujours
     * ete affiche.
     *
     * Une RECHERCHE en cours efface les titres : ils n auraient plus de sens
     * sur trois resultats epars, et le titre d une section vide serait du
     * bruit.
     */
    private List<Object[]> plan() {
        List<Object[]> out = new java.util.ArrayList<Object[]>();
        List<String> ids = filtres();

        if (recherche.length() > 0 || ModManager.sections().isEmpty()) {
            for (int i = 0; i < ids.size(); i++) {
                out.add(new Object[] { "mod", ids.get(i) });
            }
            return out;
        }

        java.util.Set<String> vus = new java.util.HashSet<String>();
        List<ModManager.Section> secs = ModManager.sections();
        for (int i = 0; i < secs.size(); i++) {
            ModManager.Section sec = secs.get(i);
            List<String> presents = new java.util.ArrayList<String>();
            for (int k = 0; k < sec.ids.size(); k++) {
                /* Le catalogue du launcher couvre les DEUX versions. Un mod
                   qu il nomme mais que cet arbre n enregistre pas donnerait
                   une ligne cliquable et sans effet. */
                if (ids.contains(sec.ids.get(k))) presents.add(sec.ids.get(k));
            }
            if (presents.isEmpty()) continue;
            out.add(new Object[] { "titre", sec });
            for (int k = 0; k < presents.size(); k++) {
                out.add(new Object[] { "mod", presents.get(k) });
                vus.add(presents.get(k));
            }
        }

        /* Ceux qu aucune section ne nomme : plutot les montrer a la fin que
           les faire disparaitre. */
        List<String> orphelins = new java.util.ArrayList<String>();
        for (int i = 0; i < ids.size(); i++) {
            if (!vus.contains(ids.get(i))) orphelins.add(ids.get(i));
        }
        if (!orphelins.isEmpty()) {
            out.add(new Object[] { "titre",
                new ModManager.Section("AUTRES", "", orphelins) });
            for (int i = 0; i < orphelins.size(); i++) {
                out.add(new Object[] { "mod", orphelins.get(i) });
            }
        }
        return out;
    }

    /**
     * Le plan de la GRILLE : des titres de section, et des rangees de
     * cartes.
     *
     * plan() rend une entree par mod, ce que la liste consommait une par
     * ligne. Ici on regroupe par trois — en respectant les sections, qui ne
     * se chevauchent pas : une section de quatre mods donne une rangee
     * pleine puis une rangee d un seul, plutot que de deborder sur la
     * suivante. Un mod range sous le mauvais titre serait pire qu une case
     * vide.
     */
    private List<Object[]> planGrille() {
        List<Object[]> out = new java.util.ArrayList<Object[]>();
        List<Object[]> brut = plan();
        final int cols = colonnes();

        List<String> rangee = new java.util.ArrayList<String>();
        for (int i = 0; i < brut.size(); i++) {
            Object[] e = brut.get(i);
            if ("titre".equals(e[0])) {
                if (!rangee.isEmpty()) {
                    out.add(new Object[] { "cartes", rangee });
                    rangee = new java.util.ArrayList<String>();
                }
                out.add(e);
                continue;
            }
            rangee.add((String) e[1]);
            if (rangee.size() == cols) {
                out.add(new Object[] { "cartes", rangee });
                rangee = new java.util.ArrayList<String>();
            }
        }
        if (!rangee.isEmpty()) out.add(new Object[] { "cartes", rangee });
        return out;
    }

    /** La hauteur qu une rangee occupe, titre ou cartes. */
    private static int hauteurRangee(Object[] r) {
        return "titre".equals(r[0]) ? TITRE_H : CARTE_H + GAP;
    }

    /**
     * Combien de rangees tiennent a partir de `depuis`.
     *
     * On ACCUMULE les hauteurs plutot que de diviser : une rangee de titre
     * et une rangee de cartes n ont pas la meme, et une division donnerait
     * un compte faux des que les deux se melangent.
     */
    private int rangeesQuiTiennent(List<Object[]> plan, int depuis) {
        final int dispo = height - listeY() - 34;
        int h = 0, n = 0;
        for (int i = depuis; i < plan.size(); i++) {
            int hr = hauteurRangee(plan.get(i));
            if (h + hr > dispo) break;
            h += hr; n++;
        }
        return Math.max(1, n);
    }

    private void drawListe(DrawContext ctx, int mouseX, int mouseY) {
        final List<Object[]> plan = planGrille();
        final List<String> ids = filtres();

        /* Une recherche sans resultat doit se dire. Une grille vide, sans
           un mot, laisse croire que les mods ont disparu. */
        if (ids.isEmpty()) {
            Draw.centered(ctx, "Aucun mod ne correspond a « " + recherche + " »",
                          width / 2, listeY() + 16, Draw.MUTED);
            return;
        }

        /* Bornage a chaque rendu, pas seulement au defilement : la fenetre
           peut etre redimensionnee, et un offset calcule pour une hauteur
           qui n existe plus laisserait une grille vide sous les yeux. */
        if (offset > plan.size() - 1) offset = Math.max(0, plan.size() - 1);
        if (offset < 0) offset = 0;

        final int n = rangeesQuiTiennent(plan, offset);
        final int cols = colonnes();
        final int larg = (width - PAD * 2 - GAP * (cols - 1)) / cols;

        int y = listeY();
        for (int i = offset; i < plan.size() && i < offset + n; i++) {
            Object[] r = plan.get(i);
            if ("titre".equals(r[0])) {
                ModManager.Section sec = (ModManager.Section) r[1];
                Draw.text(ctx, sec.titre.toUpperCase(), PAD, y + 6, Draw.ACCENT_T);
                if (sec.note.length() > 0) {
                    Draw.text(ctx, sec.note,
                              PAD + Draw.width(sec.titre.toUpperCase()) + 10,
                              y + 6, Draw.MUTED);
                }
                Draw.rect(ctx, PAD, y + TITRE_H - 6, width - PAD * 2, 1,
                          Draw.alpha(Draw.LINE, 120));
            } else {
                @SuppressWarnings("unchecked")
                List<String> cartes = (List<String>) r[1];
                for (int c = 0; c < cartes.size(); c++) {
                    drawCarte(ctx, cartes.get(c), PAD + c * (larg + GAP), y, larg,
                              mouseX, mouseY);
                }
            }
            y += hauteurRangee(r);
        }

        /* Reperes de defilement. Sans eux, rien ne distingue « fin de la
           liste » de « la liste s arrete la ». */
        if (plan.size() > n) {
            String pos = ids.size() + " mods  ·  rangee " + (offset + 1)
                       + " / " + plan.size();
            Draw.text(ctx, pos, width - PAD - Draw.width(pos), PAD + 12, Draw.MUTED);
        }
    }

    /**
     * Une carte : le nom, ce que le mod fait, et son etat sur toute la
     * largeur du bas.
     *
     * La barre d etat prend toute la largeur parce que c est elle qu on
     * vise ; une pastille de soixante pixels demandait de la chercher. Mais
     * la carte ENTIERE reste cliquable : viser quoi que ce soit a la souris
     * en pleine partie est une exigence inutile.
     */
    private void drawCarte(DrawContext ctx, final String id, int x, int y, int w,
                           int mouseX, int mouseY) {
        final boolean actif = ModManager.isModEnabled(id);
        final boolean reglable = ModManager.reglable(id);
        final boolean survol = Draw.hover(mouseX, mouseY, x, y, w, CARTE_H);

        Draw.roundRect(ctx, x, y, w, CARTE_H, 2,
            Draw.alpha(survol && reglable ? Draw.SURFACE : Draw.BG2, survol ? 230 : 190));
        Draw.outline(ctx, x, y, w, CARTE_H,
            actif ? Draw.alpha(Draw.ACCENT_T, 160) : Draw.alpha(Draw.LINE, 120));

        Draw.text(ctx, Draw.truncate(ModManager.nomMod(id), w - 16), x + 8, y + 8,
                  actif ? Draw.TEXT : Draw.TEXT2);

        /* La description sur deux lignes au plus : le nom seul obligeait a
           deviner ce que « Tab Editor » ou « Hit Delay » font. */
        String desc = ModManager.descMod(id);
        if (desc.length() > 0) {
            List<String> lignes = couper(desc, w - 16, 2);
            int ly = y + 21;
            for (int i = 0; i < lignes.size(); i++) {
                Draw.text(ctx, lignes.get(i), x + 8, ly, Draw.MUTED);
                ly += 10;
            }
        }

        final int bh = 15;
        final int by = y + CARTE_H - bh - 4;
        final int bx = x + 4;
        final int bw = w - 8;

        if (!reglable) {
            /* Marque plutot que masquee : un joueur qui cherche pourquoi il
               ne peut pas retirer le badge du TAB doit trouver la reponse
               ici, pas une absence. Et les DEUX raisons se distinguent —
               « TOUJOURS » dit qu il tourne quoi qu il arrive, ce qui serait
               le mensonge exactement inverse sur un mod inerte. */
            Draw.roundRect(ctx, bx, by, bw, bh, 2, Draw.alpha(Draw.LINE, 70));
            Draw.centered(ctx, ModManager.indisponible(id) ? "SANS EFFET" : "TOUJOURS",
                          bx + bw / 2, by + 3, Draw.MUTED);
            /* Inerte a basculer, pas a consulter : c'est precisement sur ces
               mods-la qu'on vient chercher POURQUOI, et la reponse est dans
               le detail. */
            hotspots.add(new Hotspot(x, y, w, CARTE_H - bh - 6, new Runnable() {
                public void run() { ouvrir(id); }
            }, id + "-detail"));
            return;
        }

        Draw.roundRect(ctx, bx, by, bw, bh, 2,
            actif ? Draw.alpha(Draw.ACCENT_T, 90) : Draw.alpha(Draw.BG, 200));
        Draw.outline(ctx, bx, by, bw, bh, actif ? Draw.ACCENT_T : Draw.LINE);
        Draw.centered(ctx, actif ? "ACTIVE" : "DESACTIVE", bx + bw / 2, by + 3,
                      actif ? Draw.TEXT : Draw.MUTED);

        /* Deux gestes, deux resultats, et une frontiere visible : la BARRE
           du bas bascule, le reste de la carte ouvre le detail.

           La carte entiere basculait. C'etait suffisant tant qu'il n'y avait
           rien d'autre a faire d'un mod ; maintenant qu'il porte ses propres
           reglages, il faut pouvoir y entrer — et le joueur l'a demande
           explicitement : « quand je clique sur le mod, ses parametres,
           comme sur Lunar ». */
        hotspots.add(new Hotspot(x, y, w, CARTE_H - bh - 6, new Runnable() {
            public void run() { ouvrir(id); }
        }, id + "-detail"));

        hotspots.add(new Hotspot(bx, by, bw, bh, new Runnable() {
            public void run() { basculer(id); }
        }, id));
    }

    /** Ouvre le detail d'un mod. */
    private void ouvrir(String id) {
        ouvert = id;
        curseurSaisi = null;
    }

    /* ------------------------------------------------------------------ */
    /* Le detail d un mod                                                  */
    /* ------------------------------------------------------------------ */

    /**
     * Ce qu'un mod fait, et ce qu'on peut y changer.
     *
     * ------------------------------------------------------------------------
     * Ce qui manquait
     * ------------------------------------------------------------------------
     *
     * L'ecran savait allumer et eteindre, et rien d'autre. Le compteur de
     * clics comptait le bouton gauche, l'horloge affichait les secondes, le
     * zoom multipliait par quatre : chacun de ces choix etait ecrit dans le
     * code, et en changer un demandait de recompiler le jar.
     *
     * Les reglages ne sont pas enumeres ici. C'est le MOD qui les declare
     * (voir Reglage), et cet ecran dessine ce qu'on lui donne : un mod qui
     * gagne un reglage le voit apparaitre sans qu'une ligne d'ici ne change,
     * et un mod qui n'en a aucun montre son interrupteur et le DIT, plutot
     * que de laisser un panneau vide qu'on prendrait pour une panne.
     */
    private void drawDetail(DrawContext ctx, int mouseX, int mouseY) {
        final String id = ouvert;
        final HudMod mod = HudRenderer.parId(id);

        /* --- Entete : le retour, puis le nom --- */
        final int rw = Draw.width("< MODS") + 16;
        boolean sr = Draw.hover(mouseX, mouseY, PAD, PAD - 2, rw, 16);
        Draw.roundRect(ctx, PAD, PAD - 2, rw, 16, 2,
            sr ? Draw.alpha(Draw.SURFACE, 235) : Draw.alpha(Draw.BG2, 190));
        Draw.outline(ctx, PAD, PAD - 2, rw, 16, sr ? Draw.ACCENT_T : Draw.alpha(Draw.LINE, 120));
        Draw.centered(ctx, "< MODS", PAD + rw / 2, PAD + 2, sr ? Draw.TEXT : Draw.TEXT2);
        hotspots.add(new Hotspot(PAD, PAD - 2, rw, 16, new Runnable() {
            public void run() { ouvert = null; }
        }, "retour-grille"));

        Draw.text(ctx, ModManager.nomMod(id), PAD + rw + 12, PAD + 2, Draw.TEXT);

        String desc = ModManager.descMod(id);
        if (desc.length() > 0) {
            Draw.text(ctx, Draw.truncate(desc, width - PAD * 2), PAD, PAD + 20, Draw.MUTED);
        }
        Draw.rect(ctx, PAD, PAD + 34, width - PAD * 2, 1, Draw.LINE);

        int y = PAD + 44;
        final int larg = width - PAD * 2;

        /* --- L'interrupteur d'abord : c'est le reglage principal --- */
        y = ligneBascule(ctx, PAD, y, larg, mouseX, mouseY,
                         "Mod actif",
                         ModManager.reglable(id)
                             ? "Eteint, il ne dessine rien et ne coute rien"
                             : (ModManager.indisponible(id)
                                 ? "Sans effet — il reste visible pour que la question se pose"
                                 : "Toujours actif : c'est l'identite du client"),
                         ModManager.isModEnabled(id),
                         ModManager.reglable(id),
                         new Runnable() { public void run() { basculer(id); } });

        /* --- Puis ce que le mod declare --- */
        java.util.List<Reglage> rs = mod == null
            ? java.util.Collections.<Reglage>emptyList() : mod.reglages();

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
                                 new Runnable() {
                                     public void run() {
                                         poserOption(id, r, "1".equals(
                                             ModManager.option(id, r.cle, r.defaut)) ? "0" : "1");
                                     }
                                 });
            } else if (r.type == Reglage.CHOIX) {
                y = ligneChoix(ctx, PAD, y, larg, mouseX, mouseY, id, r, courante);
            } else if (r.type == Reglage.TEXTE) {
                y = ligneTexte(ctx, PAD, y, larg, mouseX, mouseY, id, r, courante);
            } else {
                y = ligneCurseur(ctx, PAD, y, larg, mouseX, mouseY, id, r, courante);
            }
        }
    }

    /** Hauteur d une ligne de reglage, son aide comprise. */
    private static int hauteurLigne(String aide) {
        return aide != null && aide.length() > 0 ? 30 : 22;
    }

    /** Le cadre commun : le libelle a gauche, son aide dessous. */
    private int cadreLigne(DrawContext ctx, int x, int y, int w, int mouseX, int mouseY,
                           String libelle, String aide, boolean cliquable) {
        final int h = hauteurLigne(aide);
        boolean survol = cliquable && Draw.hover(mouseX, mouseY, x, y, w, h);

        Draw.roundRect(ctx, x, y, w, h, 2,
            Draw.alpha(survol ? Draw.SURFACE : Draw.BG2, survol ? 225 : 150));
        Draw.text(ctx, libelle, x + 10, y + 6, Draw.TEXT);
        if (aide != null && aide.length() > 0) {
            /* L aide s arrete avant la commande : sans cette reserve, une
               phrase longue passerait sous l interrupteur et les deux se
               liraient en meme temps. */
            Draw.text(ctx, Draw.truncate(aide, w - 140), x + 10, y + 18, Draw.MUTED);
        }
        return h;
    }

    private int ligneBascule(DrawContext ctx, int x, int y, int w, int mouseX, int mouseY,
                             String libelle, String aide, boolean actif, boolean cliquable,
                             final Runnable action) {
        final int h = cadreLigne(ctx, x, y, w, mouseX, mouseY, libelle, aide, cliquable);

        /* Un interrupteur dessine, pas un mot. « OUI » et « NON » se LISENT ;
           un interrupteur se voit — et c est ce qu on cherche en parcourant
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

        if (cliquable) hotspots.add(new Hotspot(x, y, w, h, action, libelle));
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

        /* Un clic avance d un cran, et la liste boucle. Pas de menu
           deroulant : ces listes font deux a quatre valeurs, et un menu
           demanderait de gerer son ouverture, sa fermeture et le clic
           au-dehors — trois etats de plus pour choisir entre « gauche » et
           « droit ». */
        hotspots.add(new Hotspot(x, y, w, h, new Runnable() {
            public void run() { poserOption(id, r, r.suivante(courante)); }
        }, r.libelle));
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
     * touches utiles. Une phrase d'aide qu'on a deja lue vaut moins, a cet
     * instant, que de savoir comment sortir du champ.
     */
    private int ligneTexte(DrawContext ctx, int x, int y, int w, int mouseX, int mouseY,
                           final String id, final Reglage r, final String courante) {
        final String clef = id + "/" + r.cle;
        final boolean saisi = clef.equals(texteSaisi);

        final int h = cadreLigne(ctx, x, y, w, mouseX, mouseY, r.libelle,
            saisi ? "Entree pour valider  ·  Echap pour annuler" : r.aide, true);

        final String valeur = saisi ? texteBrouillon : courante;

        final int cw = 160;
        final int cx = x + w - 10 - cw;
        final int cy = y + (h - 14) / 2;
        final boolean survol = Draw.hover(mouseX, mouseY, x, y, w, h);

        if (saisi) {
            texteX = cx; texteY = cy; texteW = cw; texteH = 14;
        }

        Draw.roundRect(ctx, cx, cy, cw, 14, 2, Draw.alpha(Draw.BG, 210));
        Draw.outline(ctx, cx, cy, cw, 14,
            saisi ? Draw.ACCENT_T : (survol ? Draw.ACCENT : Draw.alpha(Draw.LINE, 140)));

        final boolean vide = valeur.length() == 0;

        /* « (vide) » plutot qu'un cadre blanc : un emplacement libre est une
           valeur legitime, et un cadre vide se lit comme un defaut
           d'affichage. */
        String vu = vide ? "(vide)" : valeur;

        /* Le curseur clignote. Immobile, il se confond avec un caractere de
           la valeur — et l'on ne sait plus si le champ ecoute. */
        if (saisi && (System.currentTimeMillis() / 500) % 2 == 0) vu = vu + "_";

        Draw.text(ctx, Draw.truncate(vu, cw - 8), cx + 4, cy + 3,
                  vide && !saisi ? Draw.MUTED : Draw.TEXT);

        hotspots.add(new Hotspot(x, y, w, h, new Runnable() {
            public void run() { ouvrirSaisie(id, r); }
        }, r.libelle));
        return y + h + 4;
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
        final int gw = 86;                       // la glissiere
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
        hotspots.add(new Hotspot(gx - 6, y, gw + 12, h, new Runnable() {
            public void run() {
                curseurSaisi = r.cle;
                curseurX = fgx;
                curseurW = fgw;
                poserCurseur(id, r, derniereSourisX);
            }
        }, r.libelle));
        return y + h + 4;
    }

    /** Traduit une abscisse de souris en valeur, et la pose. */
    private void poserCurseur(String id, Reglage r, int sourisX) {
        if (curseurW <= 0) return;
        float part = (sourisX - curseurX) / (float) curseurW;
        if (part < 0f) part = 0f;
        if (part > 1f) part = 1f;
        int brute = r.min + Math.round(part * (r.max - r.min));

        /* On n ecrit QUE si la valeur change reellement. Sans ce test, un
           glissement de cent pixels enverrait cent requetes au launcher pour
           une dizaine de crans distincts. */
        String v = r.normaliser(String.valueOf(brute));
        if (v == null) return;
        if (v.equals(ModManager.option(id, r.cle, r.defaut))) return;
        poserOption(id, r, v);
    }

    /**
     * Pose une valeur, et dit honnetement si elle a pu etre retenue.
     *
     * Meme contrat que la bascule : le reglage prend effet IMMEDIATEMENT —
     * le joueur le voit — et la persistance passe par le launcher. Quand il
     * ne repond pas, le reglage vaut pour cette partie et on le dit, plutot
     * que de l annuler sous les yeux de quelqu un qui vient de le voir
     * prendre effet.
     */
    private void poserOption(String id, Reglage r, String valeur) {
        boolean retenu = ModManager.setOption(id, r.cle, valeur);
        String lu = ModManager.option(id, r.cle, r.defaut);
        showNotice(r.libelle + " : " + r.etiquetteDe(lu)
                   + (retenu ? "" : " — pour cette partie seulement (launcher injoignable)."));
    }

    /**
     * Coupe aux ESPACES, jamais au milieu d un mot : « direct- / ion » se
     * lit plus mal qu une ligne tronquee. La derniere porte des points de
     * suspension, pour qu on sache qu il en manque.
     */
    private static List<String> couper(String texte, int largeur, int maxLignes) {
        List<String> out = new java.util.ArrayList<String>();
        StringBuilder courante = new StringBuilder();

        String[] mots = texte.split(" ");
        for (int i = 0; i < mots.length; i++) {
            String essai = courante.length() == 0 ? mots[i] : courante + " " + mots[i];
            if (Draw.width(essai) <= largeur) {
                courante.setLength(0);
                courante.append(essai);
            } else {
                if (courante.length() > 0) out.add(courante.toString());
                courante.setLength(0);
                courante.append(mots[i]);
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
            /* Le reglage EST applique — il l'est dans la carte en memoire,
               et le joueur le voit a l'ecran. Ce qui a echoue, c'est de le
               retenir. Le dire tel quel evite qu'il rebascule dix fois en
               croyant que rien ne se passe. */
            showNotice(ModManager.nomMod(id) + (vise ? " active" : " eteint")
                       + " — pour cette partie seulement (launcher injoignable).");
        }
    }

    private void drawPied(DrawContext ctx, int mouseX, int mouseY) {
        final MinecraftClient mc = this.client;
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
         * « Tout eteindre » sur une liste filtree ne doit toucher que ce qui
         * est visible : eteindre quarante mods qu'on ne voit pas obligerait
         * a les rallumer un par un pour comprendre ce qui a disparu. Le
         * libelle le dit quand un filtre est en place. */
        final boolean filtre = recherche.length() > 0;
        final int gw = filtre ? 96 : 76;
        int gx = PAD + (notice != null ? 0 : 0);
        /* Poses a gauche, sous la liste : la sortie reste seule a droite,
           ou le geste de fermeture se trouve deja. */
        if (notice == null) {
            for (int k = 0; k < 2; k++) {
                final boolean vise = k == 0;
                final int x = gx;
                boolean sv = Draw.hover(mouseX, mouseY, x, by, gw, 16);
                Draw.roundRect(ctx, x, by, gw, 16, 2,
                    sv ? Draw.alpha(Draw.SURFACE, 235) : Draw.alpha(Draw.BG2, 190));
                Draw.outline(ctx, x, by, gw, 16, sv ? Draw.LINE : Draw.alpha(Draw.LINE, 120));
                Draw.centered(ctx,
                    (vise ? "TOUT ACTIVER" : "TOUT ETEINDRE") + (filtre ? " (VU)" : ""),
                    x + gw / 2, by + 4, sv ? Draw.TEXT : Draw.TEXT2);

                hotspots.add(new Hotspot(x, by, gw, 16, new Runnable() {
                    public void run() { basculerVisibles(vise); }
                }, "groupe" + k));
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
            final int dx = gx;
            boolean sd = Draw.hover(mouseX, mouseY, dx, by, dw, 16);
            Draw.roundRect(ctx, dx, by, dw, 16, 2,
                sd ? Draw.alpha(Draw.SURFACE, 235) : Draw.alpha(Draw.BG2, 190));
            Draw.outline(ctx, dx, by, dw, 16, sd ? Draw.ACCENT_T : Draw.alpha(Draw.LINE, 120));
            Draw.centered(ctx, "DISPOSITION DU HUD", dx + dw / 2, by + 4,
                          sd ? Draw.TEXT : Draw.TEXT2);
            hotspots.add(new Hotspot(dx, by, dw, 16, new Runnable() {
                public void run() {
                    client.setScreen(new EverGreenHudScreen(EverGreenModsScreen.this));
                }
            }, "disposition"));
        }

        final int bw = 74;
        final int bx = width - PAD - bw;
        boolean survol = Draw.hover(mouseX, mouseY, bx, by, bw, 16);

        Draw.roundRect(ctx, bx, by, bw, 16, 2,
            survol ? Draw.alpha(Draw.SURFACE, 235) : Draw.alpha(Draw.BG2, 205));
        Draw.outline(ctx, bx, by, bw, 16, survol ? Draw.ACCENT : Draw.LINE);
        Draw.centered(ctx, "Retour", bx + bw / 2, by + 4,
                      survol ? Draw.TEXT : Draw.TEXT2);

        hotspots.add(new Hotspot(bx, by, bw, 16, new Runnable() {
            public void run() { mc.setScreen(parent); }
        }, "Retour"));
    }

    private void showNotice(String message) {
        notice = message;
        noticeUntil = System.currentTimeMillis() + 3600;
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
        if (button != 0) {
            super.mouseClicked(mouseXReel, mouseYReel, button);
            return;
        }

        /* Un clic HORS du champ en cours vaut validation.
         *
         * C'est la convention de tous les champs de texte, et l'inverse —
         * perdre la saisie — serait le pire des deux : on ne retrouve pas une
         * ligne qu'on vient d'ecrire. Valide AVANT la distribution, pour que
         * le clic qui suit agisse sur une valeur deja enregistree. */
        if (texteSaisi != null
            && !Draw.hover(mouseX, mouseY, texteX, texteY, texteW, texteH)) {
            validerSaisie();
        }

        // Ordre inverse : ce qui est dessine par-dessus recoit le clic
        // d'abord.
        for (int i = hotspots.size() - 1; i >= 0; i--) {
            Hotspot h = hotspots.get(i);
            if (!Draw.hover(mouseX, mouseY, h.x, h.y, h.w, h.h)) continue;

            try {
                h.action.run();
            } catch (Exception e) {
                // Un bouton fautif ne doit ni fermer l'ecran ni figer le jeu.
                EverGreenModsEntrypoint.LOGGER.warn(
                    "Action « " + h.label + " » en echec.");
                showNotice("Action indisponible.");
            }
            return;
        }
        super.mouseClicked(mouseXReel, mouseYReel, button);
    }


    /**
     * Le glissement d'une glissiere.
     *
     * Les signatures sont celles de la 1.8.9 : `mouseDragged` recoit en plus
     * la duree depuis le clic, et `mouseReleased` un etat plutot qu'un
     * bouton. Memes formes que dans EverGreenHudScreen, relevees au javap
     * sur le jar mappe — une signature approchee compilerait sans @Override
     * et ne serait jamais appelee.
     */
    @Override
    protected void mouseDragged(int mouseXReel, int mouseYReel, int button, long depuis) {
        if (curseurSaisi == null || ouvert == null) {
            super.mouseDragged(mouseXReel, mouseYReel, button, depuis);
            return;
        }
        final float f = Echelle.facteur(this.width);
        final int mouseX = Echelle.virtuel(mouseXReel, f);

        HudMod mod = HudRenderer.parId(ouvert);
        if (mod == null) return;
        java.util.List<Reglage> rs = mod.reglages();
        for (int i = 0; i < rs.size(); i++) {
            if (curseurSaisi.equals(rs.get(i).cle)) {
                poserCurseur(ouvert, rs.get(i), mouseX);
                return;
            }
        }
    }

    @Override
    protected void mouseReleased(int mouseX, int mouseY, int etat) {
        curseurSaisi = null;
        super.mouseReleased(mouseX, mouseY, etat);
    }

    /**
     * Molette : la liste des mods defile.
     *
     * Sans cette surcharge, defiler() n'etait jamais appele et la liste
     * restait figee sur ce qui tenait a l'ecran (voir Molette).
     */
    @Override
    public void handleMouse() {
        super.handleMouse();
        defiler(Molette.crans());
    }

    /** Molette : defilement de la grille, en RANGEES. */
    public void defiler(int crans) {
        if (crans == 0 || ouvert != null) return;
        offset -= crans;
        if (offset < 0) offset = 0;

        /* La borne se compte en rangees du plan, pas en mods.
         *
         * Elle valait « nombre de mods moins ce qui tient a l ecran », ce qui
         * etait juste tant qu une ligne portait un mod. La grille en met
         * trois par rangee et intercale des titres : la borne depassait donc
         * de loin la fin reelle, et la molette continuait de tourner dans le
         * vide avant que le rendu ne rattrape l offset a l image suivante. */
        List<Object[]> plan = planGrille();
        int max = Math.max(0, plan.size() - rangeesQuiTiennent(plan, 0));
        if (offset > max) offset = max;
    }

    /**
     * Echap revient au menu EverGreen, jamais a l'ecran nul.
     *
     * Le defaut de Screen en 1.8.9 est setScreen(null) : l'ecran disparait,
     * puis le jeu en recree un au battement suivant — et le menu d'origine
     * apparait entre les deux. Revenir explicitement au parent evite ce
     * passage par le vide.
     */
    @Override
    protected void keyPressed(char caractere, int touche) {
        /* La saisie d'abord, et elle consomme TOUT.
         *
         * Sans ce bloc en premier, Echap fermerait le detail au lieu
         * d'annuler la saisie, et chaque lettre tapee irait alimenter la
         * recherche de la grille — un filtre invisible qu'on retrouverait
         * en revenant. */
        if (texteSaisi != null) {
            if (touche == 1) {                   // Echap : on renonce
                annulerSaisie();
                return;
            }
            if (touche == 28 || touche == 156) { // Entree, et celle du pave
                validerSaisie();
                return;
            }
            if (touche == 14) {                  // Retour arriere
                if (texteBrouillon.length() > 0) {
                    texteBrouillon = texteBrouillon.substring(
                        0, texteBrouillon.length() - 1);
                }
                return;
            }
            /* La borne vient du reglage, pas d'une constante d'ici : c'est
               lui qui sait ce que l'API locale acceptera d'enregistrer. */
            if (caractere >= ' ' && caractere != 127
                && texteReglage != null
                && texteBrouillon.length() < texteReglage.maxLongueur) {
                texteBrouillon += caractere;
            }
            return;
        }

        if (touche == 1) {                       // Echap
            /* Du plus profond au plus large : le detail, puis la recherche,
               puis l'ecran. Quitter directement depuis le detail ferait
               perdre la grille et son filtre d'un seul geste. */
            if (ouvert != null) {
                ouvert = null;
                curseurSaisi = null;
                return;
            }
            /* Echap efface d'abord la recherche, et ne quitte qu'ensuite.
               Sortir de l'ecran alors qu'un filtre masque quarante mods
               obligerait a le rouvrir pour comprendre pourquoi la liste
               paraissait vide. */
            if (recherche.length() > 0) {
                recherche = "";
                offset = 0;
                return;
            }
            this.client.setScreen(parent);
            return;
        }

        if (touche == 14) {                      // Retour arriere
            if (recherche.length() > 0) {
                recherche = recherche.substring(0, recherche.length() - 1);
                offset = 0;
            }
            return;
        }

        /* Toute frappe imprimable alimente la recherche : pas de champ a
           cliquer d'abord. Avec quarante-trois mods et une souris qu'on
           vient de liberer de la partie, exiger un clic prealable est une
           etape de trop. */
        /* Et la frappe n'alimente la recherche que sur la GRILLE : dans le
           detail, il n'y a pas de liste a filtrer, et taper une lettre y
           construirait un filtre invisible qu'on retrouverait en revenant. */
        if (ouvert == null
            && caractere >= ' ' && caractere != 127 && recherche.length() < 24) {
            recherche += Character.toLowerCase(caractere);
            offset = 0;
            return;
        }

        super.keyPressed(caractere, touche);
    }

    /* ------------------------------------------------------------------ */

    /** Sans accents ni casse : « Etiquette » doit repondre a « etiquette ». */
    private static String plat(String s) {
        if (s == null) return "";
        String bas = s.toLowerCase();
        StringBuilder out = new StringBuilder(bas.length());
        for (int i = 0; i < bas.length(); i++) {
            char c = bas.charAt(i);
            switch (c) {
                case 'a': case 'e': case 'i': case 'o': case 'u': case 'y': case 'c':
                    out.append(c); break;
                case '\u00e9': case '\u00e8': case '\u00ea': case '\u00eb': out.append('e'); break;
                case '\u00e0': case '\u00e2': case '\u00e4': out.append('a'); break;
                case '\u00ee': case '\u00ef': out.append('i'); break;
                case '\u00f4': case '\u00f6': out.append('o'); break;
                case '\u00fb': case '\u00fc': case '\u00f9': out.append('u'); break;
                case '\u00e7': out.append('c'); break;
                default: out.append(c);
            }
        }
        return out.toString();
    }

    /**
     * Les mods que la recherche laisse passer.
     *
     * Le NOM et l'IDENTIFIANT sont tous deux interroges : le joueur lit
     * « Etiquettes » a l'ecran mais peut avoir retenu « nametag » du
     * launcher, et ne devrait pas avoir a deviner lequel des deux compte.
     */
    private java.util.List<String> filtres() {
        java.util.List<String> tous = ModManager.modsConnus();
        if (recherche.length() == 0) return tous;

        String q = plat(recherche);
        java.util.List<String> gardes = new ArrayList<String>();
        for (int i = 0; i < tous.size(); i++) {
            String id = tous.get(i);
            if (plat(ModManager.nomMod(id)).indexOf(q) >= 0 || plat(id).indexOf(q) >= 0) {
                gardes.add(id);
            }
        }
        return gardes;
    }

    /** Combien de mods reglables sont actifs, sur le total reglable. */
    private int[] compte() {
        java.util.List<String> tous = ModManager.modsConnus();
        int actifs = 0;
        int reglables = 0;
        for (int i = 0; i < tous.size(); i++) {
            String id = tous.get(i);
            if (!ModManager.reglable(id)) continue;
            reglables++;
            if (ModManager.isModEnabled(id)) actifs++;
        }
        return new int[] { actifs, reglables };
    }

    /**
     * Bascule tout ce que la liste montre ACTUELLEMENT.
     *
     * Portee volontairement limitee au resultat filtre : « tout eteindre »
     * sur une recherche visible eteindrait quarante mods qu'on ne voit pas,
     * et il faudrait les rallumer un par un pour comprendre ce qui a
     * disparu. Ce que le bouton touche est ce que le joueur a sous les yeux.
     */
    private void basculerVisibles(boolean vise) {
        java.util.List<String> liste = filtres();
        int touches = 0;
        for (int i = 0; i < liste.size(); i++) {
            String id = liste.get(i);
            if (!ModManager.reglable(id)) continue;
            if (ModManager.isModEnabled(id) == vise) continue;
            if (ModManager.setModEnabled(id, vise)) touches++;
        }
        showNotice(touches == 0
            ? "Rien a changer."
            : touches + (vise ? " mod(s) active(s)." : " mod(s) eteint(s)."));
    }
}
