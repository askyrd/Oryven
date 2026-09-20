package fr.evergreen.mods.screen;

import fr.evergreen.mods.ModManager;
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
    private static final int ROW_H = 30;
    private static final int ROW_GAP = 3;
    private static final int PILL_W = 94;
    private static final int PILL_H = 20;

    private final Screen parent;

    private final List<Hotspot> hotspots = new ArrayList<>();

    private record Hotspot(int x, int y, int w, int h, Runnable action) {
    }

    /** Premiere ligne affichee. */
    private int offset = 0;

    /* La liste affichee, calculee UNE FOIS par changement de recherche.

       Elle etait refiltree a chaque image : quarante-cinq comparaisons et
       autant de chaines normalisees, soixante fois par seconde, pour un
       resultat qui ne change que lorsqu on tape. Rien de dramatique a cette
       echelle — mais c est du travail jete dans un ecran qui s ouvre
       justement pour regler les performances. */
    private List<Object[]> lignes = null;
    private String ligneesPour = null;

    private String notice = null;
    private long noticeUntil = 0;

    /* Ce que le joueur a tape. Avec quarante-trois mods, une souris qu'on
       vient de liberer de la partie et une dizaine de lignes visibles,
       chercher est le seul moyen raisonnable d'atteindre celui qu'on vise. */
    private String recherche = "";

    public EverGreenModsScreen(Screen parent) {
        super(Text.literal("Mods EverGreen"));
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

        Draw.vGradient(ctx, 0, 0, width, height, Draw.BARK, Draw.NEEDLE);
        drawEntete(ctx);
        drawListe(ctx, mouseX, mouseY);
        drawPied(ctx, mouseX, mouseY);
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
         * exiger un clic prealable est une etape de trop — mais il faut alors
         * qu'elle DISE qu'elle ecoute, sinon la premiere lettre tapee semble
         * se perdre. */
        int by = PAD + 24;
        int bw = width - PAD * 2;
        Draw.roundRect(ctx, PAD, by, bw, 14, 2, Draw.alpha(Draw.BARK, 170));
        Draw.outline(ctx, PAD, by, bw, 14,
                     recherche.isEmpty() ? Draw.RULE : Draw.LICHEN);

        if (recherche.isEmpty()) {
            Draw.text(ctx, "Tape pour chercher un mod", PAD + 6, by + 3, Draw.MUTE);
        } else {
            boolean visible = (System.currentTimeMillis() / 500) % 2 == 0;
            Draw.text(ctx, recherche + (visible ? "_" : ""), PAD + 6, by + 3, Draw.FROST);
            String aide = "Echap efface";
            Draw.text(ctx, aide, PAD + bw - 6 - Draw.width(aide), by + 3, Draw.MUTE);
        }

        Draw.rect(ctx, PAD, PAD + 42, width - PAD * 2, 1, Draw.RULE);
    }

    private int listeY() {
        return PAD + 50;
    }

    private int visibles() {
        int dispo = height - listeY() - 34;   // 34 : la place du pied
        return Math.max(1, dispo / (ROW_H + ROW_GAP));
    }

    private void drawListe(DrawContext ctx, int mouseX, int mouseY) {
        final List<Object[]> plan = plan();
        final int n = visibles();

        /* Une recherche sans resultat doit se dire. Une liste vide, sans un
           mot, laisse croire que les mods ont disparu. */
        if (plan.isEmpty()) {
            Draw.centered(ctx, "Aucun mod ne correspond a « " + recherche + " »",
                          width / 2, listeY() + 16, Draw.MUTE);
            return;
        }

        /* Bornage a chaque rendu, pas seulement au defilement : la fenetre
           peut etre redimensionnee, et un offset calcule pour une hauteur qui
           n existe plus laisserait une liste vide sous les yeux du joueur. */
        int max = Math.max(0, plan.size() - n);
        if (offset > max) offset = max;
        if (offset < 0) offset = 0;

        int y = listeY();
        for (int i = offset; i < plan.size() && i < offset + n; i++) {
            Object[] ligne = plan.get(i);
            if ("titre".equals(ligne[0])) {
                ModManager.Section sec = (ModManager.Section) ligne[1];
                Draw.text(ctx, sec.titre().toUpperCase(), PAD, y + 8, Draw.LICHEN);
                if (!sec.note().isEmpty()) {
                    String note = sec.note();
                    Draw.text(ctx, note, PAD + Draw.width(sec.titre().toUpperCase()) + 10,
                              y + 8, Draw.MUTE);
                }
                Draw.rect(ctx, PAD, y + ROW_H - 6, width - PAD * 2, 1,
                          Draw.alpha(Draw.RULE, 120));
            } else {
                drawLigne(ctx, (String) ligne[1], y, mouseX, mouseY);
            }
            y += ROW_H + ROW_GAP;
        }

        /* Reperes de defilement. Sans eux, rien ne distingue « fin de la
           liste » de « la liste s arrete la ». */
        if (plan.size() > n) {
            String pos = (offset + 1) + "-" + Math.min(plan.size(), offset + n)
                       + " / " + plan.size();
            Draw.text(ctx, pos, width - PAD - Draw.width(pos), PAD + 12, Draw.MUTE);
        }
    }

    private void drawLigne(DrawContext ctx, final String id, int y, int mouseX, int mouseY) {
        final int x = PAD;
        final int w = width - PAD * 2;
        final boolean actif = ModManager.isModEnabled(id);
        final boolean reglable = ModManager.reglable(id);
        final boolean survol = reglable && Draw.hover(mouseX, mouseY, x, y, w, ROW_H);

        Draw.roundRect(ctx, x, y, w, ROW_H, 2,
            survol ? Draw.alpha(Draw.MOSS, 235) : Draw.alpha(Draw.NEEDLE, 190));
        if (survol) Draw.outline(ctx, x, y, w, ROW_H, Draw.RULE);

        /* Lisere d'etat a gauche : la couleur d'une ligne entiere se lit de
           loin, la seule pastille a droite demande de chercher. */
        Draw.rect(ctx, x, y, 2, ROW_H, actif ? Draw.LICHEN : Draw.RULE);

        String nom = Draw.truncate(ModManager.nomMod(id), w - PILL_W - 24);
        String desc = ModManager.descMod(id);

        /* Le nom seul obligeait a deviner ce que « Tab Editor » ou « Hit
           Delay » font, ou a ouvrir le launcher pour le lire. La phrase est
           deja ecrite au catalogue — elle voyage maintenant avec le nom. */
        if (desc.isEmpty()) {
            Draw.text(ctx, nom, x + 10, y + (ROW_H - 8) / 2, actif ? Draw.FROST : Draw.HAZE);
        } else {
            Draw.text(ctx, nom, x + 10, y + 6, actif ? Draw.FROST : Draw.HAZE);
            Draw.text(ctx, Draw.truncate(desc, w - PILL_W - 24), x + 10, y + 17, Draw.MUTE);
        }

        int px = x + w - PILL_W - 6;
        int py = y + (ROW_H - PILL_H) / 2;

        if (!reglable) {
            /* Marque plutot que masque : un joueur qui cherche pourquoi il ne
               peut pas retirer le badge du TAB doit trouver la reponse ici,
               pas une absence.

               DEUX raisons de ne pas etre reglable, et elles n'ont rien a
               voir. « TOUJOURS » dit qu'il tourne quoi qu'il arrive ; le
               porter sur un mod inerte serait un mensonge exactement inverse
               — il ne tourne jamais. */
            Draw.roundRect(ctx, px, py, PILL_W, PILL_H, 2, Draw.alpha(Draw.RULE, 90));
            Draw.centered(ctx, ModManager.indisponible(id) ? "SANS EFFET" : "TOUJOURS",
                px + PILL_W / 2, py + 3, Draw.MUTE);
            return;
        }

        Draw.roundRect(ctx, px, py, PILL_W, PILL_H, 2,
            actif ? Draw.alpha(Draw.LICHEN, 70) : Draw.alpha(Draw.BARK, 200));
        Draw.outline(ctx, px, py, PILL_W, PILL_H, actif ? Draw.LICHEN : Draw.RULE);
        Draw.centered(ctx, actif ? "ACTIF" : "ETEINT",
                      px + PILL_W / 2, py + 3, actif ? Draw.FROST : Draw.MUTE);

        /* Toute la ligne est cliquable, pas seulement la pastille : viser
           soixante pixels de large a la souris pendant une partie est une
           exigence inutile. */
        hotspots.add(new Hotspot(x, y, w, ROW_H, () -> basculer(id)));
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
         * est visible : eteindre quarante mods qu'on ne voit pas obligerait a
         * les rallumer un par un pour comprendre ce qui a disparu. */
        final boolean filtre = !recherche.isEmpty();
        final int gw = filtre ? 96 : 76;
        if (notice == null) {
            int gx = PAD;
            for (int k = 0; k < 2; k++) {
                final boolean vise = k == 0;
                final int bx = gx;
                boolean sv = Draw.hover(mouseX, mouseY, bx, by, gw, 16);
                Draw.roundRect(ctx, bx, by, gw, 16, 2,
                    sv ? Draw.alpha(Draw.MOSS, 235) : Draw.alpha(Draw.NEEDLE, 190));
                Draw.outline(ctx, bx, by, gw, 16,
                    sv ? Draw.RULE : Draw.alpha(Draw.RULE, 120));
                Draw.centered(ctx,
                    (vise ? "TOUT ACTIVER" : "TOUT ETEINDRE") + (filtre ? " (VU)" : ""),
                    bx + gw / 2, by + 4, sv ? Draw.FROST : Draw.HAZE);
                hotspots.add(new Hotspot(bx, by, gw, 16, () -> basculerVisibles(vise)));
                gx += gw + 6;
            }

            /* La DISPOSITION se regle en regardant l ecran de jeu, pas une
               liste : le bouton ouvre l editeur, ou chaque mod se prend a la
               souris et se pose ou on veut. */
            final int dw = 92;
            boolean sd = Draw.hover(mouseX, mouseY, gx, by, dw, 16);
            Draw.roundRect(ctx, gx, by, dw, 16, 2,
                sd ? Draw.alpha(Draw.MOSS, 235) : Draw.alpha(Draw.NEEDLE, 190));
            Draw.outline(ctx, gx, by, dw, 16, sd ? Draw.LICHEN : Draw.alpha(Draw.RULE, 120));
            Draw.centered(ctx, "DISPOSITION", gx + dw / 2, by + 4, sd ? Draw.FROST : Draw.HAZE);
            hotspots.add(new Hotspot(gx, by, dw, 16,
                () -> this.client.setScreen(new EverGreenHudScreen(this))));
        }

        final int bw = 74;
        final int bx = width - PAD - bw;
        boolean survol = Draw.hover(mouseX, mouseY, bx, by, bw, 16);
        Draw.roundRect(ctx, bx, by, bw, 16, 2,
            survol ? Draw.alpha(Draw.MOSS, 235) : Draw.alpha(Draw.NEEDLE, 190));
        Draw.outline(ctx, bx, by, bw, 16, survol ? Draw.LICHEN : Draw.RULE);
        Draw.centered(ctx, "RETOUR", bx + bw / 2, by + 4,
                      survol ? Draw.FROST : Draw.HAZE);
        hotspots.add(new Hotspot(bx, by, bw, 16, () -> this.client.setScreen(parent)));
    }

    private void showNotice(String texte) {
        notice = texte;
        noticeUntil = System.currentTimeMillis() + 4000;
    }

    /* ------------------------------------------------------------------ */
    /* Interaction                                                         */
    /* ------------------------------------------------------------------ */

    @Override
    public boolean mouseClicked(net.minecraft.client.gui.Click click, boolean doubleClic) {
        /* Les coordonnees arrivent dans le repere REEL, alors que les zones
           cliquables ont ete calculees dans le repere agrandi du rendu. */
        final float f = Echelle.facteur(this.width);
        final double mx = click.x() / f;
        final double my = click.y() / f;

        if (click.button() != 0) return super.mouseClicked(click, doubleClic);

        /* Parcours en ordre inverse : les zones ajoutees en dernier sont
           dessinees par-dessus, elles doivent donc recevoir le clic en
           premier si deux se chevauchaient. */
        for (int i = hotspots.size() - 1; i >= 0; i--) {
            Hotspot h = hotspots.get(i);
            if (!Draw.hover(mx, my, h.x(), h.y(), h.w(), h.h())) continue;
            try {
                h.action().run();
            } catch (Exception e) {
                showNotice("Action indisponible.");
            }
            return true;
        }
        return super.mouseClicked(click, doubleClic);
    }

    @Override
    public boolean mouseScrolled(double mx, double my, double h, double v) {
        offset -= (int) Math.signum(v);
        return true;
    }

    /* Les evenements clavier sont eux aussi passes a des enregistrements en
       1.21.11 : KeyInput porte le code, CharInput le caractere. Garder les
       anciennes signatures aurait ete pire qu'une erreur de compilation —
       sans @Override, les methodes existeraient, ne seraient jamais
       appelees, et l'ecran cesserait de repondre au clavier sans un mot. */
    @Override
    public boolean keyPressed(net.minecraft.client.input.KeyInput entree) {
        final int key = entree.getKeycode();
        if (key == 256) {                       // Echap
            /* Echap efface d'abord la recherche, et ne quitte qu'ensuite.
               Sortir alors qu'un filtre masque quarante mods obligerait a
               rouvrir l'ecran pour comprendre pourquoi la liste paraissait
               vide. */
            if (!recherche.isEmpty()) {
                recherche = "";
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
        if (entree.isValidChar() && recherche.length() < 24) {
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
     * Les mods que la recherche laisse passer.
     *
     * Le NOM et l'IDENTIFIANT sont tous deux interroges : le joueur lit
     * « Etiquettes » a l'ecran mais peut avoir retenu « nametag » du
     * launcher, et ne devrait pas avoir a deviner lequel des deux compte.
     */
    /**
     * Le plan de la liste : des titres de section et des mods.
     *
     * Les sections viennent du launcher, qui les affiche deja ainsi. Une
     * liste plate de quarante-cinq entrees se parcourt une par une ; six
     * groupes nommes se survolent. Quand le launcher est plus ancien et
     * n en envoie pas, on retombe sur la liste plate — ce qui a toujours
     * ete affiche.
     *
     * Une RECHERCHE en cours efface les sections : elles n auraient plus de
     * sens sur trois resultats epars, et le titre d une section vide serait
     * du bruit.
     */
    private List<Object[]> plan() {
        if (lignes != null && recherche.equals(ligneesPour)) return lignes;

        List<Object[]> out = new ArrayList<>();

        if (!recherche.isEmpty()) {
            String q = plat(recherche);
            for (String id : ModManager.modsConnus()) {
                if (plat(ModManager.nomMod(id)).contains(q)
                    || plat(ModManager.descMod(id)).contains(q)
                    || plat(id).contains(q)) {
                    out.add(new Object[] { "mod", id });
                }
            }
        } else {
            List<ModManager.Section> sections = ModManager.sections();
            if (sections.isEmpty()) {
                for (String id : ModManager.modsConnus()) out.add(new Object[] { "mod", id });
            } else {
                java.util.Set<String> vus = new java.util.HashSet<>();
                for (ModManager.Section sec : sections) {
                    List<String> presents = new ArrayList<>();
                    for (String id : sec.ids()) {
                        /* Le catalogue du launcher couvre les DEUX versions.
                           Un mod qu il nomme mais que cet arbre n enregistre
                           pas ne doit pas apparaitre : la ligne serait
                           cliquable et sans effet. */
                        if (ModManager.modsConnus().contains(id)) presents.add(id);
                    }
                    if (presents.isEmpty()) continue;
                    out.add(new Object[] { "titre", sec });
                    for (String id : presents) {
                        out.add(new Object[] { "mod", id });
                        vus.add(id);
                    }
                }
                /* Et ceux qu aucune section ne nomme : plutot les montrer a
                   la fin que les faire disparaitre. */
                List<String> orphelins = new ArrayList<>();
                for (String id : ModManager.modsConnus()) if (!vus.contains(id)) orphelins.add(id);
                if (!orphelins.isEmpty()) {
                    out.add(new Object[] { "titre",
                        new ModManager.Section("AUTRES", "", orphelins) });
                    for (String id : orphelins) out.add(new Object[] { "mod", id });
                }
            }
        }

        lignes = out;
        ligneesPour = recherche;
        return out;
    }

    /** Bascule tout ce que la liste montre ACTUELLEMENT. */
    private void basculerVisibles(boolean vise) {
        int touches = 0;
        for (Object[] ligne : plan()) {
            if (!"mod".equals(ligne[0])) continue;   // un titre ne se bascule pas
            final String id = (String) ligne[1];
            if (!ModManager.reglable(id)) continue;
            if (ModManager.isModEnabled(id) == vise) continue;
            if (ModManager.setModEnabled(id, vise)) touches++;
        }
        showNotice(touches == 0
            ? "Rien a changer."
            : touches + (vise ? " mod(s) active(s)." : " mod(s) eteint(s)."));
    }
}
