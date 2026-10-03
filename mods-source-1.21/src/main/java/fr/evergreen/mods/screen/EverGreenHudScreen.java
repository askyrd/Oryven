package fr.evergreen.mods.screen;

import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.HudRenderer;
import fr.evergreen.mods.ModManager;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.text.Text;

import java.util.ArrayList;
import java.util.List;

/**
 * Placer soi-meme ce que les mods affichent.
 *
 * ------------------------------------------------------------------------
 * Ce qui manquait
 * ------------------------------------------------------------------------
 *
 * Chaque mod d'affichage portait deja un `x` et un `y` — choisis a
 * l'ecriture du mod, et jamais modifiables. Sur un serveur qui met son
 * propre affichage a gauche, le compteur de FPS se posait dessus, et le seul
 * recours etait d'eteindre le mod.
 *
 * ------------------------------------------------------------------------
 * Pourquoi l'ecran dessine les VRAIS mods
 * ------------------------------------------------------------------------
 *
 * Il aurait ete plus simple d'afficher des rectangles nommes. Mais on place
 * un affichage pour ce qu'il MESURE : un compteur de FPS occupe trois fois
 * moins de largeur qu'une ligne de coordonnees, et une liste de potions
 * grandit avec le nombre d'effets. Un rectangle generique aurait donne une
 * disposition juste dans l'editeur et fausse en jeu.
 *
 * On appelle donc `render` de chaque mod, exactement comme le HUD. Un mod
 * fautif est rattrape et signale plutot que d'emporter l'ecran — c'est la
 * meme prudence que HudRenderer, et elle compte double ici : on ouvre cet
 * ecran pour reparer une disposition, pas pour perdre la partie.
 *
 * ------------------------------------------------------------------------
 * Ce qui est retenu, et quand
 * ------------------------------------------------------------------------
 *
 * Le deplacement est applique immediatement — il suit la souris — et n'est
 * ECRIT qu'au relachement. Ecrire a chaque pixel enverrait une centaine de
 * requetes au launcher pour un seul glissement.
 *
 * Si le launcher ne repond pas, la position vaut pour cette partie et
 * l'ecran le dit. L'inverse — faire sauter le bloc a sa place d'origine —
 * serait plus deroutant que de le perdre au prochain demarrage.
 */
public class EverGreenHudScreen extends Screen {

    private static final int PAD = 16;

    /** Pas de la grille d'accrochage, en pixels de HUD. */
    private static final int GRILLE = 5;

    /**
     * Les teintes proposees.
     *
     * Douze, pas une roue chromatique : sur un HUD, ce qui compte est
     * qu une information se distingue des autres et du decor, pas qu on
     * puisse viser un ton exact. Douze couleurs franches se choisissent
     * d un clic ; un selecteur continu demanderait de viser au pixel avec
     * une souris qu on vient de liberer de la partie.
     *
     * Le blanc casse ouvre la liste parce que c est le defaut de HudMod, et
     * qu y revenir doit etre le geste le plus court.
     */
    private static final int[] PALETTE = {
        0xE9F0EB, 0xFFFFFF, 0xA8B7B0, 0x7BC96F,
        0x00FF00, 0x00FFFF, 0x55AAFF, 0xFF55FF,
        0xFFFF55, 0xFFAA00, 0xFF5555, 0xAA00FF,
    };

    private final Screen parent;

    /* Le mod en cours de deplacement, et l'ecart entre le coin du bloc et le
       point ou la souris l'a saisi : sans lui, le bloc saute pour coller son
       coin sous le curseur au premier mouvement. */
    private HudMod saisi = null;
    private int ecartX = 0;
    private int ecartY = 0;

    private boolean grille = true;

    /* Le bloc dont on regle la couleur. Selectionne par un clic SANS
       deplacement : un glissement deplace, un clic choisit. Sans cette
       distinction, il faudrait un second ecran pour une seule ligne de
       reglage. */
    private HudMod choisi = null;
    private boolean aBouge = false;

    /* Les zones cliquables de la palette. L editeur n en avait pas : les
       blocs se prennent directement a la souris. */
    private final List<Hotspot> hotspots = new ArrayList<>();

    private record Hotspot(int x, int y, int w, int h, Runnable action) {
    }

    private String notice = null;
    private long noticeUntil = 0;

    public EverGreenHudScreen(Screen parent) {
        super(Text.literal("Disposition du HUD"));
        this.parent = parent;
    }

    @Override
    public boolean shouldPause() {
        return true;
    }

    /* ------------------------------------------------------------------ */

    /**
     * Les mods qui dessinent quelque chose, donc qui se placent.
     *
     * Ce commentaire disait deja cela — mais le filtre ne testait que
     * l'activation. Sept mods agissent par mixin et ne dessinent rien :
     * la couleur d'un pseudo dans le chat, une cape, des particules, un effet
     * d'elimination, une infobulle, l'ecran-titre. Ils apparaissaient ici
     * comme des blocs qu'on pouvait saisir, trainer, teinter — sans le
     * moindre effet, et sans que rien ne le dise. Le bloc suivait la souris
     * normalement ; seul le retour en jeu revelait que rien n'avait bouge.
     *
     * `dessine()` repond a leur place, et le test derive la reponse du code
     * source plutot que d'une liste ecrite ici, qui aurait derive au premier
     * mod ajoute.
     */
    private List<HudMod> placables() {
        List<HudMod> out = new ArrayList<>();
        for (HudMod m : HudRenderer.tous()) {
            if (!m.isEnabled()) continue;          // eteint : rien a placer
            if (!m.dessine()) continue;            // sans dessin : rien a placer non plus
            out.add(m);
        }
        return out;
    }

    /**
     * La boite occupee par un mod — c'est LUI qui la donne.
     *
     * Estimee, et assumee comme telle : rien dans l'API ne dit ce qu'un
     * `render` va dessiner. Une boite trop juste rendrait certains mods
     * insaisissables ; c'est le seul defaut qu'on ne veut pas ici.
     *
     * Ce calcul etait fait ICI, et supposait que la boite d'un mod etait sa
     * position a deux pixels pres. Vrai de tous ceux qui se dessinent
     * eux-memes ; faux du tableau des scores, que vanilla place contre le
     * bord droit et dont la position stockee n'est qu'un ecart. Sa poignee
     * se retrouvait au milieu de l'ecran pendant que le tableau vivait a
     * droite — on tirait un bloc qui n'etait pas sous le curseur.
     *
     * L'editeur ne suppose donc plus rien : il demande.
     */
    private int[] boite(HudMod m) {
        return m.boiteEcran(width, height);
    }

    @Override
    public void render(DrawContext ctx, int mouseX, int mouseY, float delta) {
        /* PAS d'Echelle ici, contrairement aux autres ecrans.
         *
         * Le HUD se dessine dans le repere du jeu : l'y mettre a une autre
         * echelle placerait les blocs a un endroit dans l'editeur et a un
         * autre en partie — exactement ce que cet ecran existe pour eviter. */
        renderBackground(ctx, mouseX, mouseY, delta);

        hotspots.clear();
        dessinerGrille(ctx);

        for (HudMod m : placables()) {
            int[] b = boite(m);
            boolean survol = m == saisi
                || (saisi == null && Draw.hover(mouseX, mouseY, b[0], b[1], b[2], b[3]));

            Draw.roundRect(ctx, b[0], b[1], b[2], b[3], 2,
                Draw.alpha(survol ? Draw.MOSS : Draw.NEEDLE, survol ? 200 : 120));
            Draw.outline(ctx, b[0], b[1], b[2], b[3], survol ? Draw.LICHEN : Draw.RULE);

            /* Le mod dessine LUI-MEME, par le meme chemin qu'en partie. */
            try {
                m.render(ctx, null);
            } catch (Throwable t) {
                /* `render` recoit ici un compteur nul : un mod qui s'en sert
                   levera, et c'est acceptable — on montre alors son nom a la
                   place, plutot que de perdre l'editeur entier. */
                Draw.text(ctx, ModManager.nomMod(m.getModId()), b[0] + 4, b[1] + 3, Draw.HAZE);
            }
        }

        dessinerAide(ctx, mouseX, mouseY);
    }

    private void dessinerGrille(DrawContext ctx) {
        if (!grille) return;
        /* Une grille discrete : elle sert a aligner, pas a decorer. Au-dela
           d'une ligne tous les vingt pixels elle devient un quadrillage qui
           gene la lecture des blocs. */
        for (int x = 0; x < width; x += GRILLE * 4) {
            Draw.rect(ctx, x, 0, 1, height, Draw.alpha(Draw.RULE, 25));
        }
        for (int y = 0; y < height; y += GRILLE * 4) {
            Draw.rect(ctx, 0, y, width, 1, Draw.alpha(Draw.RULE, 25));
        }
    }

    private void dessinerAide(DrawContext ctx, int mouseX, int mouseY) {
        final int h = 44;
        final int y = height - h - PAD;

        Draw.panel(ctx, PAD, y, 300, h, Draw.NEEDLE, Draw.RULE);
        Draw.text(ctx, "DISPOSITION DU HUD", PAD + 10, y + 8, Draw.FROST);

        String ligne = notice != null && System.currentTimeMillis() < noticeUntil
            ? notice
            : "Glisse un bloc pour le deplacer  ·  " + placables().size() + " affiches";
        Draw.text(ctx, Draw.truncate(ligne, 280), PAD + 10, y + 20,
                  notice != null && System.currentTimeMillis() < noticeUntil
                      ? Draw.EMBER : Draw.HAZE);

        Draw.text(ctx, "G : grille " + (grille ? "active" : "eteinte")
                       + "  ·  A : ranger  ·  - / + : echelle  ·  R : remettre  ·  Echap",
                  PAD + 10, y + 31, Draw.MUTE);

        dessinerPalette(ctx, mouseX, mouseY, y);
    }

    /**
     * La palette du bloc selectionne.
     *
     * Elle n apparait qu apres un clic sur un bloc : l afficher en
     * permanence demanderait de deviner a quoi elle s applique.
     */
    private void dessinerPalette(DrawContext ctx, int mouseX, int mouseY, int yAide) {
        if (choisi == null) return;

        final int larg = PALETTE.length * 16 + 16;
        final int x = PAD + 312;
        final int y = yAide;

        Draw.panel(ctx, x, y, larg, 44, Draw.NEEDLE, Draw.RULE);
        Draw.text(ctx, Draw.truncate(ModManager.nomMod(choisi.getModId()), larg - 20),
                  x + 10, y + 8, Draw.FROST);

        /* Un mod dont la couleur ne lui appartient pas n'a pas de palette.
           Le cadre et son nom restent — sans eux, le clic sur le bloc
           n'aurait aucune reponse et on le croirait ignore — mais on dit ou
           va chercher la couleur plutot que d'offrir seize pastilles qui ne
           changent rien. C'est le meme defaut que les blocs fantomes d'a
           cote, en plus discret.

           La raison vient du mod, pas d'ici : le tableau des scores repond
           « le serveur », un autre repondra autre chose, et une phrase
           ecrite en dur mentirait des le deuxieme. */
        if (!choisi.teintable()) {
            Draw.text(ctx, Draw.truncate(choisi.raisonSansTeinte(), larg - 20),
                      x + 10, y + 24, Draw.MUTE);
            return;
        }

        for (int i = 0; i < PALETTE.length; i++) {
            final int couleur = PALETTE[i];
            int cx = x + 10 + i * 16;
            int cy = y + 22;
            boolean survol = Draw.hover(mouseX, mouseY, cx, cy, 12, 12);
            boolean courante = (choisi.getColor() & 0xFFFFFF) == couleur;

            Draw.rect(ctx, cx, cy, 12, 12, 0xFF000000 | couleur);
            Draw.outline(ctx, cx - 1, cy - 1, 14, 14,
                courante ? Draw.FROST : (survol ? Draw.LICHEN : Draw.alpha(Draw.RULE, 120)));

            hotspots.add(new Hotspot(cx, cy, 12, 12, () -> poserCouleur(couleur)));
        }
    }

    private void poserCouleur(int couleur) {
        if (choisi == null) return;
        final String id = choisi.getModId();
        boolean retenu = ModManager.setCouleur(id, couleur);
        montrer(retenu
            ? ModManager.nomMod(id) + " : couleur changee."
            : ModManager.nomMod(id)
              + " : couleur changee — pour cette partie seulement.");
    }

    private void montrer(String texte) {
        notice = texte;
        noticeUntil = System.currentTimeMillis() + 3000;
    }

    /* ------------------------------------------------------------------ */

    @Override
    public boolean mouseClicked(net.minecraft.client.gui.Click click, boolean doubleClic) {
        if (click.button() != 0) return super.mouseClicked(click, doubleClic);

        final int mx = (int) click.x();
        final int my = (int) click.y();

        /* La palette d abord : elle est dessinee PAR-DESSUS les blocs, et
           un clic sur une pastille posee au-dessus d un bloc doit choisir
           la couleur, pas attraper le bloc. */
        for (Hotspot h : hotspots) {
            if (mx >= h.x() && mx <= h.x() + h.w() && my >= h.y() && my <= h.y() + h.h()) {
                h.action().run();
                return true;
            }
        }

        /* Du DERNIER au premier : les blocs dessines en dernier sont au-dessus,
           et c'est celui qu'on voit qu'on veut attraper. */
        List<HudMod> liste = placables();
        for (int i = liste.size() - 1; i >= 0; i--) {
            HudMod m = liste.get(i);
            int[] b = boite(m);
            if (mx >= b[0] && mx <= b[0] + b[2] && my >= b[1] && my <= b[1] + b[3]) {
                saisi = m;
                aBouge = false;
                /* Par rapport a la BOITE, pas a la position : c'est la boite
                   qu'on voit et qu'on tire, et pour le tableau des scores
                   les deux n'ont rien a voir l'une avec l'autre. */
                ecartX = mx - b[0];
                ecartY = my - b[1];
                return true;
            }
        }
        return super.mouseClicked(click, doubleClic);
    }

    @Override
    public boolean mouseDragged(net.minecraft.client.gui.Click click, double dx, double dy) {
        if (saisi == null) return super.mouseDragged(click, dx, dy);

        /* On raisonne en BOITE, plus en position.
         *
         * L'ecran posait directement `setPosition(souris - ecart)`, ce qui
         * confondait les deux. Pour un mod qui se dessine lui-meme elles ne
         * different que de deux pixels, et la confusion ne se voyait pas ;
         * pour le tableau des scores, la position est un ECART par rapport a
         * l'endroit ou vanilla dessine, et poser la souris dedans envoyait
         * le tableau a l'autre bout de l'ecran.
         *
         * On calcule donc ou la BOITE doit aller, et on demande au mod de
         * l'y amener. Lui seul sait ce que cela veut dire pour lui. */
        int[] avant = boite(saisi);

        int x = (int) click.x() - ecartX;
        int y = (int) click.y() - ecartY;

        if (grille) {
            x = Math.round(x / (float) GRILLE) * GRILLE;
            y = Math.round(y / (float) GRILLE) * GRILLE;
        }

        /* Borne a l'ecran : un bloc pose dehors serait invisible ET
           insaisissable — il faudrait editer config.json pour le recuperer.
           C'est la BOITE qu'on borne, donc ce que le joueur voit : le
           tableau des scores ne peut plus sortir de l'ecran pendant que sa
           poignee, elle, resterait visible. */
        x = Math.max(0, Math.min(x, width - 20));
        y = Math.max(0, Math.min(y, height - 12));

        /* Un deplacement d un pixel est un tremblement, pas un geste :
           sans ce seuil, un clic un peu long compterait comme un
           glissement et la palette ne s ouvrirait jamais. */
        if (Math.abs(x - avant[0]) > 1 || Math.abs(y - avant[1]) > 1) {
            aBouge = true;
        }
        saisi.deplacerBoite(x - avant[0], y - avant[1]);
        return true;
    }

    @Override
    public boolean mouseReleased(net.minecraft.client.gui.Click click) {
        if (saisi == null) return super.mouseReleased(click);

        /* ECRIT au relachement, pas a chaque pixel : un seul glissement
           enverrait sinon une centaine de requetes au launcher. */
        final HudMod m = saisi;
        saisi = null;

        /* Relache sans avoir bouge : c est un clic, donc une selection. */
        if (!aBouge) {
            choisi = (choisi == m) ? null : m;
            return true;
        }

        boolean retenu = ModManager.setPosition(m.getModId(), m.getX(), m.getY());
        montrer(retenu
            ? ModManager.nomMod(m.getModId()) + " deplace."
            : ModManager.nomMod(m.getModId())
              + " deplace — pour cette partie seulement (launcher injoignable).");
        return true;
    }

    @Override
    public boolean keyPressed(net.minecraft.client.input.KeyInput input) {
        final int code = input.key();

        if (code == 71) {                 // G
            grille = !grille;
            return true;
        }
        if (code == 65) {                 // A
            ranger();
            return true;
        }
        /* L echelle du HUD EverGreen, independante de celle du jeu : on
           rapetisse les compteurs sans toucher au chat ni au tableau des
           scores. 45 et 61 sont le moins et le plus du pave principal,
           333 et 334 ceux du pave numerique. */
        if (code == 45 || code == 333) {
            ModManager.setEchelle(ModManager.echelle() - 5);
            montrer("Echelle du HUD : " + ModManager.echelle() + " %");
            return true;
        }
        if (code == 61 || code == 334) {
            ModManager.setEchelle(ModManager.echelle() + 5);
            montrer("Echelle du HUD : " + ModManager.echelle() + " %");
            return true;
        }
        if (code == 82) {                 // R
            remettre();
            return true;
        }
        return super.keyPressed(input);
    }

    /**
     * Remet chaque bloc a la position d'origine de son mod.
     *
     * Utile quand une disposition a mal tourne : sans cela, retrouver les
     * valeurs choisies a l'ecriture demanderait de lire le code source.
     */
    /**
     * Range les blocs en colonnes, sans chevauchement, chat epargne.
     *
     * Les positions par defaut etaient ecrites a la main, tous les quinze
     * pixels, comme si chaque mod tenait sur une ligne. Faux de plusieurs :
     * les effets de potion en dessinent un par effet, l armure une par
     * piece, les joueurs proches un par joueur. Avec dix effets actifs, la
     * liste couvrait cent cinquante pixels et passait par-dessus les quatre
     * mods ranges dessous, puis par-dessus le chat.
     *
     * On empile donc selon la hauteur REELLE que chaque mod declare, et on
     * s arrete avant la bande du bas, la ou le jeu ecrit. Une colonne
     * pleine renvoie a la suivante.
     *
     * Les mods non rangeables sont laisses tranquilles : le tableau des
     * scores est place par vanilla contre le bord droit, l empiler a gauche
     * reviendrait a le deplacer de la moitie de l ecran.
     */
    private void ranger() {
        final int MARGE = 6;
        /* La bande du bas appartient au chat et a la barre d objets. */
        final int bas = height - 70;

        int colonneX = MARGE;
        int curseurY = MARGE;
        int largeurColonne = 0;
        int n = 0;

        for (HudMod m : placables()) {
            if (!m.rangeable()) continue;

            int h = Math.max(10, m.hauteur());
            int l = Math.max(40, m.largeur());

            if (curseurY + h > bas && curseurY > MARGE) {
                colonneX += largeurColonne + MARGE;
                curseurY = MARGE;
                largeurColonne = 0;
            }

            /* En BOITE, comme le glissement : le mod sait ce que cela veut
               dire pour lui. */
            int[] b = boite(m);
            m.deplacerBoite(colonneX - b[0], curseurY - b[1]);
            ModManager.setPosition(m.getModId(), m.getX(), m.getY());

            curseurY += h + MARGE;
            largeurColonne = Math.max(largeurColonne, l);
            n++;
        }
        montrer(n + " bloc(s) ranges, sans chevauchement.");
    }

    private void remettre() {
        int n = 0;
        for (HudMod m : placables()) {
            try {
                HudMod neuf = m.getClass().getDeclaredConstructor().newInstance();
                if (ModManager.setPosition(m.getModId(), neuf.getX(), neuf.getY())) n++;
                else m.setPosition(neuf.getX(), neuf.getY());
            } catch (Throwable t) {
                /* Un mod dont le constructeur ne se rejoue pas garde sa
                   position : on ne peut pas deviner son origine autrement. */
                EverGreenModsEntrypoint.LOGGER.warn(
                    "Position d'origine inconnue pour {}.", m.getModId());
            }
        }
        montrer(n + " bloc(s) remis a leur place d'origine.");
    }

    @Override
    public void close() {
        this.client.setScreen(parent);
    }
}
