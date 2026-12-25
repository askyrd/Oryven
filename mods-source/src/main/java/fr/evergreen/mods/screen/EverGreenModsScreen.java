package fr.evergreen.mods.screen;

import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.HudRenderer;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.Touches;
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

    /* UNE TABLE, comme l'ecran Mods du launcher (06/12/2026).
     *
     * La grille de cartes a barre « ACTIVE » faisait un mur de quarante
     * boutons identiques : on ne voyait ni l'etat d'un coup d'oeil, ni la
     * categorie, ni la difference entre un mod eteint et un mod sans effet.
     * Le proprietaire a demande « presque la meme interface que le
     * launcher » : une ligne par mod, l'interrupteur a gauche, le nom et ce
     * qu'il fait, la categorie en colonne, et l'entree vers ses reglages a
     * droite. Au-dessus, la recherche et quatre filtres avec leurs comptes. */

    /** Le filtre choisi : « tous », « actifs », « inactifs » ou « indispo ». */
    private String filtre = "tous";

    /** La categorie choisie (titre de section du launcher), ou null pour toutes. */
    private String categorie = null;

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
    /* Le mod de la glissiere tiree, et si sa valeur a bouge depuis le clic :
       c est au relachement, et seulement alors, qu on l ecrit. */
    private String curseurMod = null;
    private boolean curseurModifie = false;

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

    /* Capture d'une touche (reglage TOUCHE des macros).
     *
     * La PROCHAINE touche enfoncee devient la valeur, Alt compris : c'est
     * pourquoi cet etat passe avant tout le reste dans keyPressed. Echap
     * annule, Suppr efface. Un clic ailleurs abandonne la capture. */
    private String toucheSaisie = null;
    private String toucheMod = null;
    private Reglage toucheReglage = null;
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

        drawEntete(ctx, mouseX, mouseY);
        drawListe(ctx, mouseX, mouseY);
        drawPied(ctx, mouseX, mouseY);
    }

    private void drawFond(DrawContext ctx) {
        /* Un aplat, comme le launcher. Le voile d'accent qui descendait du
           haut de l'ecran est parti avec les lueurs du launcher. */
        /* La video de fond des menus, voilee : la page reste lisible. */
        FondMenu.dessiner(ctx, width, height, 170);
    }

    private void drawEntete(DrawContext ctx, int mouseX, int mouseY) {
        Draw.text(ctx, "MODS", PAD, PAD, Draw.ACCENT_T);

        /* Le compte se calcule, il n'est pas ecrit en dur : une liste qui
           annonce un nombre faux est pire qu'une liste sans nombre. */
        int[] c = compte();
        Draw.text(ctx, c[0] + " actifs sur " + c[1] + " reglables  ·  Minecraft 1.8.9",
                  PAD, PAD + 13, Draw.TEXT2);

        /* La recherche. Elle n'a pas de champ a cliquer : toute frappe
           imprimable y va directement — avec une souris qu'on vient de
           liberer de la partie, exiger un clic est une etape de trop. Il faut
           alors que la barre DISE qu'elle ecoute. */
        final int by = PAD + 30;
        final int bw = Math.min(260, width - PAD * 2);
        final int bh = 20;
        Draw.roundRect(ctx, PAD, by, bw, bh, 10, Draw.alpha(0xFFBEBEC8, 40));
        Draw.outline(ctx, PAD, by, bw, bh, recherche.length() > 0 ? Draw.alpha(Draw.VERT, 200) : Draw.alpha(0xFFFFFFFF, 60));
        if (recherche.length() == 0) {
            Draw.textNoShadow(ctx, "Tape pour chercher un mod", PAD + 8, by + 6, Draw.MUTED);
        } else {
            boolean visible = (System.currentTimeMillis() / 500) % 2 == 0;
            Draw.textNoShadow(ctx, recherche + (visible ? "_" : ""), PAD + 8, by + 6, Draw.TEXT);
            String aide = "Echap efface";
            Draw.textNoShadow(ctx, aide, PAD + bw - 8 - Draw.width(aide), by + 6, Draw.MUTED);
        }

        /* Les quatre filtres, colles les uns aux autres, avec leur compte —
           ceux du launcher. Le choisi a le fond un cran plus clair. */
        final String[][] FILTRES = {
            { "tous", "Tous" }, { "actifs", "Actifs" },
            { "inactifs", "Inactifs" }, { "indispo", "Indisponibles" },
        };
        int fx = PAD + bw + 10;
        for (int i = 0; i < FILTRES.length; i++) {
            final String cle = FILTRES[i][0];
            String n = String.valueOf(selon(cle).size());
            int w = Draw.width(FILTRES[i][1]) + Draw.width(n) + 22;
            boolean choisi = cle.equals(filtre);
            boolean survol = Draw.hover(mouseX, mouseY, fx, by, w, bh);
            Draw.rect(ctx, fx, by, w, bh, choisi ? Draw.SURFACE : (survol ? Draw.BG2 : Draw.BG));
            Draw.outline(ctx, fx, by, w, bh, Draw.LINE);
            Draw.textNoShadow(ctx, FILTRES[i][1], fx + 8, by + 6, choisi ? Draw.TEXT : Draw.MUTED);
            Draw.textNoShadow(ctx, n, fx + w - 8 - Draw.width(n), by + 6,
                              choisi ? Draw.TEXT2 : Draw.alpha(Draw.MUTED, 150));
            hotspots.add(new Hotspot(fx, by, w, bh, new Runnable() {
                public void run() { filtre = cle; offset = 0; }
            }, "filtre-" + cle));
            fx += w - 1;
        }

        drawCategories(ctx, mouseX, mouseY, by + bh + 6);
    }

    /**
     * Les categories en pastilles, comme en 1.21 : elles viennent du
     * launcher, et une categorie que cet arbre ne porte pas n'apparait pas
     * (une pastille qui ne rend rien mene a une liste vide).
     */
    private void drawCategories(DrawContext ctx, int mouseX, int mouseY, int y) {
        int x = PAD;
        x = pastille(ctx, x, y, "TOUT", categorie == null, ModManager.modsConnus().size(),
            mouseX, mouseY, new Runnable() { public void run() { categorie = null; offset = 0; } });
        List<ModManager.Section> secs = ModManager.sections();
        for (int i = 0; i < secs.size(); i++) {
            ModManager.Section sec = secs.get(i);
            int n = 0;
            for (int k = 0; k < sec.ids.size(); k++) {
                if (ModManager.modsConnus().contains(sec.ids.get(k))) n++;
            }
            if (n == 0) continue;
            final String titre = sec.titre;
            if (x + Draw.width(titre.toUpperCase()) + 24 > width - PAD) break;
            x = pastille(ctx, x, y, titre.toUpperCase(), titre.equals(categorie), n, mouseX, mouseY,
                new Runnable() { public void run() { categorie = titre; offset = 0; } });
        }
    }

    private int pastille(DrawContext ctx, int x, int y, String libelle, boolean choisie,
                         int compte, int mouseX, int mouseY, Runnable action) {
        String n = String.valueOf(compte);
        final int w = Draw.width(libelle) + Draw.width(n) + 18;
        boolean survol = Draw.hover(mouseX, mouseY, x, y, w, 16);
        Draw.roundRect(ctx, x, y, w, 16, 8,
            choisie ? Draw.alpha(0xFFFFFFFF, 80)
                    : survol ? Draw.alpha(0xFFBEBEC8, 60) : Draw.alpha(0xFFBEBEC8, 30));
        Draw.outline(ctx, x, y, w, 16, choisie ? Draw.alpha(0xFFFFFFFF, 160) : Draw.alpha(0xFFFFFFFF, 50));
        Draw.textNoShadow(ctx, libelle, x + 6, y + 4, choisie ? Draw.TEXT : Draw.TEXT2);
        Draw.textNoShadow(ctx, n, x + w - 6 - Draw.width(n), y + 4, Draw.MUTED);
        hotspots.add(new Hotspot(x, y, w, 16, action, "categorie-" + libelle));
        return x + w + 4;
    }

    /** Ordonnee de l'en-tete de la table. */
    private int listeY() {
        return PAD + 78;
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

    /** Les mods dans l'ordre du plan (sections du launcher), sans les titres. */
    private List<String> lignes() {
        List<String> out = new ArrayList<String>();
        List<Object[]> p = plan();
        for (int i = 0; i < p.size(); i++) {
            if ("mod".equals(p.get(i)[0])) out.add((String) p.get(i)[1]);
        }
        return out;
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
    private int visibles() {
        int dispo = height - listeY() - 34;   // 34 : la place du pied
        return Math.max(1, (dispo + CARTE_GAP) / (CARTE_H + CARTE_GAP));
    }

    /** Nombre total de rangees pour la liste en cours. */
    private int rangees() {
        int c = colonnesGrille();
        return (lignes().size() + c - 1) / c;
    }

    /** La teinte d'un mod : celle de sa categorie. */
    private static int teinte(String id) {
        List<ModManager.Section> secs = ModManager.sections();
        for (int i = 0; i < secs.size(); i++) {
            if (secs.get(i).ids.contains(id)) return TEINTES[i % TEINTES.length];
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

    private void drawListe(DrawContext ctx, int mouseX, int mouseY) {
        final List<String> ids = lignes();
        final int x = PAD;
        final int w = width - PAD * 2;
        final int y0 = listeY();

        /* Une recherche ou un filtre sans resultat doit se dire : une grille
           vide, sans un mot, laisse croire que les mods ont disparu. */
        if (ids.isEmpty()) {
            Draw.centered(ctx, recherche.length() > 0
                ? "Aucun mod ne correspond a « " + recherche + " »."
                : "Aucun mod dans ce filtre.", x + w / 2, y0 + 40, Draw.MUTED);
            return;
        }

        final int cols = colonnesGrille();
        final int cw = (w - (cols - 1) * CARTE_GAP) / cols;
        final int n = visibles();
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
        hotspots.add(new Hotspot(x, y, w, CARTE_H, new Runnable() {
            public void run() { ouvrir(id); }
        }, id + "-detail"));
        if (reglable) {
            // Pose APRES la carte : le clic est distribue a l'envers.
            hotspots.add(new Hotspot(sx - 4, sy - 3, iw + 8, ih + 6, new Runnable() {
                public void run() { basculer(id); }
            }, id));
        }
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

        /* --- Les reperes ont leur propre ecran --- */
        if ("waypoints".equals(id)) {
            final int h = cadreLigne(ctx, PAD, y, larg, mouseX, mouseY, "Mes reperes",
                "Voir, creer, renommer, masquer, supprimer", true);
            Draw.text(ctx, "Ouvrir >", PAD + larg - 10 - Draw.width("Ouvrir >"), y + 11, Draw.TEXT);
            hotspots.add(new Hotspot(PAD, y, larg, h, new Runnable() {
                public void run() { client.setScreen(new ReperesScreen(EverGreenModsScreen.this, null)); }
            }, "Mes reperes"));
            y += h + 4;
        }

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

    /** Hauteur d une ligne de reglage, son aide comprise. */
    private static int hauteurLigne(String aide) {
        return aide != null && aide.length() > 0 ? 30 : 22;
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
        if (aide != null && aide.length() > 0) {
            /* L aide s arrete avant la commande : sans cette reserve, une
               phrase longue passerait sous l interrupteur et les deux se
               liraient en meme temps. */
            Draw.text(ctx, Draw.truncate(aide, w - 140), x + 10, y + 18, couleurAide);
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
                           final String id, final Reglage r, final String courante,
                           final HudMod mod, final Reglage lie) {
        final String clef = id + "/" + r.cle;
        final boolean saisi = clef.equals(texteSaisi);

        /* L'aide cede la place, dans cet ordre, a ce qui presse le plus : la
           capture en cours, la saisie en cours, puis un conflit de touche. */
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

        /* Avec une touche, les commandes occupent pres du double : l aide
           s arrete avant elles. */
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

        /* Le bouton de touche APRES le champ : les clics se distribuent du
           dernier dessine au premier, il passe donc avant la ligne. */
        if (lie != null) {
            boutonTouche(ctx, cx - 8 - LARG_TOUCHE - 14, y + (h - 14) / 2,
                         mouseX, mouseY, id, mod, lie);
        }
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
            : (v.length() == 0 ? "Aucune" : Touches.libelle(v));
        Draw.centered(ctx, Draw.truncate(vu, LARG_TOUCHE - 6), bx + LARG_TOUCHE / 2, by + 3,
            capte ? Draw.ACCENT_T
                  : (v.length() == 0 ? Draw.MUTED : (conflit ? Draw.AMBRE : Draw.TEXT)));
        hotspots.add(new Hotspot(bx, by, LARG_TOUCHE, 14, new Runnable() {
            public void run() { ouvrirTouche(id, r); }
        }, r.libelle + " (touche)"));

        if (v.length() > 0 && !capte) {
            final int xx = bx + LARG_TOUCHE + 2;
            final boolean sx = Draw.hover(mouseX, mouseY, xx, by, 12, 14);
            Draw.roundRect(ctx, xx, by, 12, 14, 2, Draw.alpha(sx ? Draw.SURFACE : Draw.BG, 220));
            Draw.centered(ctx, "x", xx + 6, by + 3, sx ? Draw.ROUGE : Draw.TEXT2);
            hotspots.add(new Hotspot(xx, by, 12, 14, new Runnable() {
                public void run() { poserOption(id, r, ""); }
            }, r.libelle + " (effacer)"));
        }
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
                curseurMod = id;
                curseurModifie = false;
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
        /* En memoire seulement : la valeur suit la souris, et l ecriture au
           launcher n a lieu qu au relachement (voir mouseReleased). Un
           glissement envoyait sinon une requete par cran, chacune sur le
           fil de rendu. */
        if (ModManager.appliquerOption(id, r.cle, v)) {
            curseurModifie = true;
            showNotice(r.libelle + " : " + r.etiquetteDe(ModManager.option(id, r.cle, r.defaut)));
        }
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
    private void poserOption(String id, final Reglage r, String valeur) {
        final String fid = id;
        boolean pose = ModManager.setOption(id, r.cle, valeur, new ModManager.Retour() {
            public void fait(boolean retenu) {
                if (retenu) return;
                String lu = ModManager.option(fid, r.cle, r.defaut);
                showNotice(r.libelle + " : " + r.etiquetteDe(lu)
                           + " — pour cette partie seulement (launcher injoignable).");
            }
        });
        String lu = ModManager.option(id, r.cle, r.defaut);
        showNotice(r.libelle + " : " + r.etiquetteDe(lu) + (pose ? "" : " — valeur refusee."));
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

    private void basculer(final String id) {
        final boolean vise = !ModManager.isModEnabled(id);
        /* L'ecriture part en fond ; son resultat revient par le rappel. */
        boolean applique = ModManager.setModEnabled(id, vise, new ModManager.Retour() {
            public void fait(boolean persiste) {
                if (persiste) return;
                /* Le reglage EST applique — il l'est dans la carte en
                   memoire, et le joueur le voit a l'ecran. Ce qui a echoue,
                   c'est de le retenir. Le dire tel quel evite qu'il
                   rebascule dix fois en croyant que rien ne se passe. */
                showNotice(ModManager.nomMod(id) + (vise ? " active" : " eteint")
                           + " — pour cette partie seulement (launcher injoignable).");
            }
        });

        if (applique) {
            showNotice(ModManager.nomMod(id) + (vise ? " active." : " eteint."));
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
        final boolean filtre = recherche.length() > 0 || categorie != null;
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
        /* Un clic abandonne la capture de touche : la souris n'est pas une
           touche du clavier, et attendre encore ferait prendre la prochaine
           frappe — destinee a autre chose — pour la touche voulue. */
        if (toucheSaisie != null) annulerTouche();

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
        /* La glissiere relachee : UNE ecriture, avec la valeur finale. */
        if (curseurSaisi != null && curseurMod != null && curseurModifie) {
            HudMod mod = HudRenderer.parId(curseurMod);
            if (mod != null) {
                java.util.List<Reglage> rs = mod.reglages();
                for (int i = 0; i < rs.size(); i++) {
                    Reglage r = rs.get(i);
                    if (!curseurSaisi.equals(r.cle)) continue;
                    poserOption(curseurMod, r, ModManager.option(curseurMod, r.cle, r.defaut));
                    break;
                }
            }
        }
        curseurSaisi = null;
        curseurMod = null;
        curseurModifie = false;
        super.mouseReleased(mouseX, mouseY, etat);
    }

    /**
     * Molette : la liste des mods defile.
     *
     * Sans cette surcharge, defiler() n'etait jamais appele et la liste
     * restait figee sur ce qui tenait a l'ecran (voir Molette).
     */
    /* Clavier : si le jeu n'appelle pas keyPressed (un autre mod, OptiFine...), on le fait ici.
       Une trace d'une ligne dans evergreen/ecran-mods.log dit ce qui s'est passe. */
    private boolean cleRecue = false;
    private boolean traceClavier = false;

    @Override
    public void handleKeyboard() {
        cleRecue = false;
        super.handleKeyboard();
        final boolean parSuper = cleRecue;
        try {
            if (org.lwjgl.input.Keyboard.getEventKeyState()) {
                if (!parSuper) {
                    keyPressed(org.lwjgl.input.Keyboard.getEventCharacter(), org.lwjgl.input.Keyboard.getEventKey());
                }
                if (!traceClavier) {
                    traceClavier = true;
                    final java.io.File dir = new java.io.File(this.client.runDirectory, "evergreen");
                    dir.mkdirs();
                    final java.io.FileWriter w = new java.io.FileWriter(new java.io.File(dir, "ecran-mods.log"), true);
                    try { w.write("clavier : touche " + org.lwjgl.input.Keyboard.getEventKey() + ", keyPressed appele par le jeu = " + parSuper + "\n"); } finally { w.close(); }
                }
            }
        } catch (Throwable ignore) { }
    }

    @Override
    public void handleMouse() {
        super.handleMouse();
        defiler(Molette.crans());
    }

    /** Molette : defilement de la table, ligne par ligne (trois par cran). */
    public void defiler(int crans) {
        if (crans == 0 || ouvert != null) return;
        /* visibles() dans le repere AGRANDI, celui du dessin (voir render). */
        final int largeurReelle = this.width;
        final int hauteurReelle = this.height;
        final float f = Echelle.facteur(largeurReelle);
        this.width  = Echelle.virtuel(largeurReelle, f);
        this.height = Echelle.virtuel(hauteurReelle, f);
        try {
            offset -= crans;
            if (offset < 0) offset = 0;
            int max = Math.max(0, rangees() - visibles());
            if (offset > max) offset = max;
        } finally {
            this.width  = largeurReelle;
            this.height = hauteurReelle;
        }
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
        cleRecue = true;
        /* La capture de touche avant TOUT, y compris la saisie de texte :
           elle doit pouvoir recevoir Echap, Entree ou Alt sans qu'aucun
           autre bloc ne les interprete. */
        if (toucheSaisie != null) {
            final String id = toucheMod;
            final Reglage r = toucheReglage;
            annulerTouche();
            if (touche == 1 || id == null || r == null) return;   // Echap : on renonce
            if (touche == 211) {                                   // Suppr : on efface
                poserOption(id, r, "");
                return;
            }
            final String nom = Touches.nom(touche);
            if (nom == null) {
                showNotice("Touche non prise en charge.");
                return;
            }
            /* Le caractere tape, quand la touche en porte un : sur un clavier
               AZERTY, la touche que LWJGL nomme Q est celle marquee A, et
               c'est A qu'il faut afficher. */
            String libelle = "";
            if (Touches.libelleDefaut(nom).length() == 1 && caractere > ' ' && caractere != 127) {
                libelle = String.valueOf(Character.toUpperCase(caractere));
            }
            poserOption(id, r, Touches.valeur(nom, libelle));
            return;
        }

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
            if (categorie != null) {
                categorie = null;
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
        java.util.List<String> tous = selon(filtre);
        if (categorie != null) {
            java.util.List<String> dans = new ArrayList<String>();
            List<ModManager.Section> secs = ModManager.sections();
            for (int i = 0; i < secs.size(); i++) {
                if (!secs.get(i).titre.equals(categorie)) continue;
                for (int k = 0; k < tous.size(); k++) {
                    if (secs.get(i).ids.contains(tous.get(k))) dans.add(tous.get(k));
                }
            }
            tous = dans;
        }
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

    /**
     * Les mods d'un filtre, avant recherche. « Actifs » compte aussi les
     * mods toujours actifs : ils TOURNENT, les cacher la ferait mentir.
     * « Indisponibles » ne garde que les mods sans effet.
     */
    private java.util.List<String> selon(String cle) {
        java.util.List<String> tous = ModManager.modsConnus();
        if ("tous".equals(cle)) return tous;
        java.util.List<String> gardes = new ArrayList<String>();
        for (int i = 0; i < tous.size(); i++) {
            String id = tous.get(i);
            boolean garder;
            if ("actifs".equals(cle)) garder = ModManager.isModEnabled(id);
            else if ("inactifs".equals(cle)) garder = ModManager.reglable(id) && !ModManager.isModEnabled(id);
            else garder = ModManager.indisponible(id);
            if (garder) gardes.add(id);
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
        /* Les ecritures partent en fond, en file : quarante requetes sur le
           fil de rendu figeaient l'image, launcher ferme, quarante fois le
           delai d'attente. Un seul message si l'une d'elles echoue. */
        final boolean[] signale = { false };
        ModManager.Retour perdu = new ModManager.Retour() {
            public void fait(boolean retenu) {
                if (retenu || signale[0]) return;
                signale[0] = true;
                showNotice("Bascule appliquee — pour cette partie seulement (launcher injoignable).");
            }
        };
        for (int i = 0; i < liste.size(); i++) {
            String id = liste.get(i);
            if (!ModManager.reglable(id)) continue;
            if (ModManager.isModEnabled(id) == vise) continue;
            if (ModManager.setModEnabled(id, vise, perdu)) touches++;
        }
        showNotice(touches == 0
            ? "Rien a changer."
            : touches + (vise ? " mod(s) active(s)." : " mod(s) eteint(s)."));
    }
}
