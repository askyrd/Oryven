package fr.evergreen.mods.screen;

import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.ModManager;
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
    private static final int COLONNES = 3;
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
            dessiner(Echelle.virtuel(mouseX, f), Echelle.virtuel(mouseY, f), delta);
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
    private void dessiner(int mouseX, int mouseY, float delta) {
        DrawContext ctx = new DrawContext(new Window(this.client));
        hotspots.clear();

        drawFond(ctx);
        drawEntete(ctx);
        drawListe(ctx, mouseX, mouseY);
        drawPied(ctx, mouseX, mouseY);
    }

    private void drawFond(DrawContext ctx) {
        /* Meme fond que les autres ecrans EverGreen : degrade puis vignette.
           Pas d'image — le dessin de texture n'est pas encore confirme pour
           cette version (voir l'en-tete d'EverGreenScreen). */
        Draw.vGradient(ctx, 0, 0, width, height, Draw.BARK, Draw.NEEDLE);

        /* Voile en haut de l'ecran, degrade jusqu'a l'invisible. lerp()
           interpole aussi la composante alpha, donc une teinte vers la meme
           teinte a alpha zero suffit — pas besoin d'un cas particulier.

           Draw.glow() aurait ete l'autre candidat, mais il trace des anneaux
           AUTOUR d'un rectangle, ce qui n'est pas ce qu'on veut ici, et il
           coute un contour par anneau a chacune des soixante images par
           seconde. */
        Draw.vGradient(ctx, 0, 0, width, 74,
                       Draw.alpha(Draw.LICHEN, 20), Draw.alpha(Draw.LICHEN, 0));
    }

    private void drawEntete(DrawContext ctx) {
        Draw.text(ctx, "MODS", PAD, PAD, Draw.FROST);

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
                  PAD, PAD + 12, Draw.HAZE);

        /* La barre de recherche.
         *
         * Elle n'a pas de champ a cliquer : toute frappe imprimable y va
         * directement. Avec une souris qu'on vient de liberer de la partie,
         * exiger un clic prealable est une etape de trop — mais il faut
         * alors que la barre DISE qu'elle ecoute, sinon la premiere lettre
         * tapee semble se perdre. */
        int by = PAD + 24;
        int bw = width - PAD * 2;
        Draw.roundRect(ctx, PAD, by, bw, 14, 2, Draw.alpha(Draw.BARK, 170));
        Draw.outline(ctx, PAD, by, bw, 14, recherche.length() > 0 ? Draw.LICHEN : Draw.RULE);

        if (recherche.length() == 0) {
            Draw.text(ctx, "Tape pour chercher un mod", PAD + 6, by + 3, Draw.MUTE);
        } else {
            /* Le curseur clignotant : sans lui, on ne sait pas si la frappe
               est prise en compte ou si l'ecran a simplement fige. */
            boolean visible = (System.currentTimeMillis() / 500) % 2 == 0;
            Draw.text(ctx, recherche + (visible ? "_" : ""), PAD + 6, by + 3, Draw.FROST);

            String aide = "Echap efface";
            Draw.text(ctx, aide, PAD + bw - 6 - Draw.width(aide), by + 3, Draw.MUTE);
        }

        Draw.rect(ctx, PAD, PAD + 42, width - PAD * 2, 1, Draw.RULE);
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
            if (rangee.size() == COLONNES) {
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
                          width / 2, listeY() + 16, Draw.MUTE);
            return;
        }

        /* Bornage a chaque rendu, pas seulement au defilement : la fenetre
           peut etre redimensionnee, et un offset calcule pour une hauteur
           qui n existe plus laisserait une grille vide sous les yeux. */
        if (offset > plan.size() - 1) offset = Math.max(0, plan.size() - 1);
        if (offset < 0) offset = 0;

        final int n = rangeesQuiTiennent(plan, offset);
        final int larg = (width - PAD * 2 - GAP * (COLONNES - 1)) / COLONNES;

        int y = listeY();
        for (int i = offset; i < plan.size() && i < offset + n; i++) {
            Object[] r = plan.get(i);
            if ("titre".equals(r[0])) {
                ModManager.Section sec = (ModManager.Section) r[1];
                Draw.text(ctx, sec.titre.toUpperCase(), PAD, y + 6, Draw.LICHEN);
                if (sec.note.length() > 0) {
                    Draw.text(ctx, sec.note,
                              PAD + Draw.width(sec.titre.toUpperCase()) + 10,
                              y + 6, Draw.MUTE);
                }
                Draw.rect(ctx, PAD, y + TITRE_H - 6, width - PAD * 2, 1,
                          Draw.alpha(Draw.RULE, 120));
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
            Draw.text(ctx, pos, width - PAD - Draw.width(pos), PAD + 12, Draw.MUTE);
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
            Draw.alpha(survol && reglable ? Draw.MOSS : Draw.NEEDLE, survol ? 230 : 190));
        Draw.outline(ctx, x, y, w, CARTE_H,
            actif ? Draw.alpha(Draw.LICHEN, 160) : Draw.alpha(Draw.RULE, 120));

        Draw.text(ctx, Draw.truncate(ModManager.nomMod(id), w - 16), x + 8, y + 8,
                  actif ? Draw.FROST : Draw.HAZE);

        /* La description sur deux lignes au plus : le nom seul obligeait a
           deviner ce que « Tab Editor » ou « Hit Delay » font. */
        String desc = ModManager.descMod(id);
        if (desc.length() > 0) {
            List<String> lignes = couper(desc, w - 16, 2);
            int ly = y + 21;
            for (int i = 0; i < lignes.size(); i++) {
                Draw.text(ctx, lignes.get(i), x + 8, ly, Draw.MUTE);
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
            Draw.roundRect(ctx, bx, by, bw, bh, 2, Draw.alpha(Draw.RULE, 70));
            Draw.centered(ctx, ModManager.indisponible(id) ? "SANS EFFET" : "TOUJOURS",
                          bx + bw / 2, by + 3, Draw.MUTE);
            return;
        }

        Draw.roundRect(ctx, bx, by, bw, bh, 2,
            actif ? Draw.alpha(Draw.LICHEN, 90) : Draw.alpha(Draw.BARK, 200));
        Draw.outline(ctx, bx, by, bw, bh, actif ? Draw.LICHEN : Draw.RULE);
        Draw.centered(ctx, actif ? "ACTIVE" : "DESACTIVE", bx + bw / 2, by + 3,
                      actif ? Draw.FROST : Draw.MUTE);

        hotspots.add(new Hotspot(x, y, w, CARTE_H, new Runnable() {
            public void run() { basculer(id); }
        }, id));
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

        Draw.rect(ctx, PAD, by - 8, width - PAD * 2, 1, Draw.RULE);

        if (notice != null) {
            if (System.currentTimeMillis() > noticeUntil) {
                notice = null;
            } else {
                Draw.text(ctx, Draw.truncate(notice, width - PAD * 2 - 90),
                          PAD, by + 4, Draw.EMBER);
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
                    sv ? Draw.alpha(Draw.MOSS, 235) : Draw.alpha(Draw.NEEDLE, 190));
                Draw.outline(ctx, x, by, gw, 16, sv ? Draw.RULE : Draw.alpha(Draw.RULE, 120));
                Draw.centered(ctx,
                    (vise ? "TOUT ACTIVER" : "TOUT ETEINDRE") + (filtre ? " (VU)" : ""),
                    x + gw / 2, by + 4, sv ? Draw.FROST : Draw.HAZE);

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
                sd ? Draw.alpha(Draw.MOSS, 235) : Draw.alpha(Draw.NEEDLE, 190));
            Draw.outline(ctx, dx, by, dw, 16, sd ? Draw.LICHEN : Draw.alpha(Draw.RULE, 120));
            Draw.centered(ctx, "DISPOSITION DU HUD", dx + dw / 2, by + 4,
                          sd ? Draw.FROST : Draw.HAZE);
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
            survol ? Draw.alpha(Draw.MOSS, 235) : Draw.alpha(Draw.NEEDLE, 205));
        Draw.outline(ctx, bx, by, bw, 16, survol ? Draw.LICHEN_D : Draw.RULE);
        Draw.centered(ctx, "Retour", bx + bw / 2, by + 4,
                      survol ? Draw.FROST : Draw.HAZE);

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
        if (crans == 0) return;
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
        if (touche == 1) {                       // Echap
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
        if (caractere >= ' ' && caractere != 127 && recherche.length() < 24) {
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
