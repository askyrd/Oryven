package fr.evergreen.mods.screen;

import fr.evergreen.mods.BoutiqueEverGreen;
import fr.evergreen.mods.Fond;
import fr.evergreen.mods.compat.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.util.Window;

import java.util.ArrayList;
import java.util.List;

/**
 * Boutique de cosmetiques, en jeu.
 *
 * ------------------------------------------------------------------------
 * Ce qu'elle permet, et sur quel serveur
 * ------------------------------------------------------------------------
 *
 * Acheter et equiper sans quitter la partie. C'etait la demande : sur un
 * serveur de survie, changer de cape ne devrait pas couter sa place.
 *
 * Hors ligne, l'achat passe par le launcher lui-meme et fonctionne des
 * maintenant. En mode Microsoft il passera par le relais, comme dans
 * l'onglet Boutique — c'est le launcher qui tranche, pas cet ecran.
 *
 * ------------------------------------------------------------------------
 * Ce qu'elle ne montre pas
 * ------------------------------------------------------------------------
 *
 * Pas d'apercu 3D. Le launcher en a un ; le reproduire ici demanderait de
 * rendre un modele de joueur dans un ecran, avec les textures des pieces —
 * un travail de rendu a part entiere, pour une decision que le nom, la
 * rarete et le prix suffisent a prendre.
 *
 * Le catalogue est long (plus de deux cents pieces) : la molette defile, et
 * le compteur en tete dit ou l'on se trouve, pour qu'on ne croie pas la
 * liste terminee au premier ecran.
 */
public class EverGreenBoutiqueScreen extends Screen {

    private static final int PAD    = 24;
    private static final int ROW_H  = 24;
    private static final int ROW_GAP = 3;

    private final Screen parent;
    private final List<Hotspot> hotspots = new ArrayList<Hotspot>();

    /* volatile : le fil de fond ecrit, le fil de rendu lit. Sans lui, rien
       ne garantit que le rendu voie jamais le resultat. */
    private volatile BoutiqueEverGreen.Etat etat;
    private volatile boolean enCours = false;

    /* ------------------------------------------------------------------ */
    /* Filtres                                                             */
    /* ------------------------------------------------------------------ */

    /*
     * Des pastilles a cliquer, pas un champ de saisie.
     *
     * Taper du texte dans un ecran Minecraft demande de gerer soi-meme le
     * curseur, la selection, le collage et les touches mortes — et le
     * joueur a une manette de jeu sous les doigts, pas un formulaire. Trois
     * pastilles qui defilent au clic donnent le meme resultat en un geste,
     * et se lisent sans mode d'emploi.
     *
     * La recherche par texte reste dans le launcher, ou elle a sa place :
     * on y prepare son equipement au calme, avec un clavier.
     */
    private static final String[] RARETES = { "Toutes", "Commun", "Rare", "Epique", "Legendaire" };
    private static final String[] POSSESSION = { "Tout", "Non possedees", "Possedees" };
    private static final String[] TRIS = { "Rarete", "Prix croissant", "Prix decroissant", "Nom" };

    private int fRarete = 0;
    private int fPossession = 0;
    private int fTri = 0;

    /**
     * Les pieces reellement affichees, filtres et tri appliques.
     *
     * Recalculee a chaque rendu plutot que mise en cache : la liste source
     * change a chaque achat, et un cache demanderait de l'invalider a trois
     * endroits — dont un qu'on oublierait. Deux cents pieces filtrees et
     * triees ne coutent rien a l'echelle d'un ecran de menu, qui n'est pas
     * une boucle de jeu.
     */
    private List<BoutiqueEverGreen.Piece> visible() {
        BoutiqueEverGreen.Etat e = etat;
        if (e == null) return java.util.Collections.emptyList();

        List<BoutiqueEverGreen.Piece> out = new ArrayList<BoutiqueEverGreen.Piece>();
        for (BoutiqueEverGreen.Piece p : e.pieces) {
            if (fRarete != 0 && !RARETES[fRarete].equalsIgnoreCase(p.rarete)) continue;
            if (fPossession == 1 && p.possedee) continue;
            if (fPossession == 2 && !p.possedee) continue;
            out.add(p);
        }

        final int tri = fTri;
        java.util.Collections.sort(out, new java.util.Comparator<BoutiqueEverGreen.Piece>() {
            public int compare(BoutiqueEverGreen.Piece a, BoutiqueEverGreen.Piece b) {
                switch (tri) {
                    case 1: return Integer.compare(a.prix, b.prix);
                    case 2: return Integer.compare(b.prix, a.prix);
                    case 3: return a.nom.compareToIgnoreCase(b.nom);
                    default:
                        /* Rarete : du plus rare au plus commun, parce que
                           c'est ce qu'on vient regarder. A rarete egale, le
                           prix departage — sinon l'ordre depend de celui du
                           serveur, qui n'a aucune raison d'etre stable. */
                        int ra = rang(a.rarete), rb = rang(b.rarete);
                        if (ra != rb) return Integer.compare(rb, ra);
                        return Integer.compare(b.prix, a.prix);
                }
            }
        });
        return out;
    }

    private static int rang(String rarete) {
        if (rarete == null) return 0;
        for (int i = 1; i < RARETES.length; i++) {
            if (RARETES[i].equalsIgnoreCase(rarete)) return i;
        }
        return 0;
    }
    private int offset = 0;

    private String notice = null;
    private long noticeUntil = 0;

    private static final class Hotspot {
        final int x, y, w, h;
        final Runnable action;

        Hotspot(int x, int y, int w, int h, Runnable action) {
            this.x = x; this.y = y; this.w = w; this.h = h; this.action = action;
        }
    }

    public EverGreenBoutiqueScreen(Screen parent) {
        this.parent = parent;
    }

    /**
     * Le catalogue se charge a l'ouverture, hors du fil de rendu.
     *
     * Il se chargeait dans le CONSTRUCTEUR, donc pendant le clic qui ouvre
     * l'ecran : si le launcher ne repondait pas, le jeu se figeait le temps
     * du delai d'attente avant meme d'afficher quoi que ce soit.
     */
    @Override
    public void init() {
        super.init();
        if (etat == null && !enCours) recharger();
    }

    private void recharger() {
        enCours = true;
        Fond.executer("boutique", new Runnable() {
            public void run() {
                BoutiqueEverGreen.Etat e = BoutiqueEverGreen.etat();
                etat = e;
                enCours = false;
            }
        });
    }

    /** En pleine partie : on met le jeu en pause, comme l'ecran des mods. */
    @Override
    public boolean shouldPauseGame() {
        return true;
    }

    /* ------------------------------------------------------------------ */
    /* Rendu                                                               */
    /* ------------------------------------------------------------------ */

    @Override
    public void render(int mouseX, int mouseY, float delta) {
        final float f = Echelle.facteur(this.width);
        final int largeurReelle = this.width;
        final int hauteurReelle = this.height;

        Echelle.entrer(f);
        this.width  = Echelle.virtuel(largeurReelle, f);
        this.height = Echelle.virtuel(hauteurReelle, f);
        try {
            dessiner(Echelle.virtuel(mouseX, f), Echelle.virtuel(mouseY, f), delta);
        } finally {
            this.width  = largeurReelle;
            this.height = hauteurReelle;
            Echelle.sortir(f);
        }
    }

    private void dessiner(int mouseX, int mouseY, float delta) {
        DrawContext ctx = new DrawContext(new Window(this.client));
        hotspots.clear();

        Draw.vGradient(ctx, 0, 0, width, height, Draw.BARK, Draw.NEEDLE);

        Draw.text(ctx, "BOUTIQUE", PAD, 24, Draw.FROST);

        if (etat != null) {
            String solde = etat.coins + " EverCoins";
            Draw.text(ctx, solde, width - PAD - Draw.width(solde), 24, Draw.EMBER);

            int total = visible().size();
            int premier = Math.min(offset + 1, total);
            int dernier = Math.min(offset + visibles(), total);
            Draw.text(ctx, premier + "–" + dernier + " sur " + total, PAD, 40, Draw.MUTE);
        }

        drawFiltres(ctx, mouseX, mouseY);
        Draw.rect(ctx, PAD, 54, width - PAD * 2, 1, Draw.RULE);

        drawListe(ctx, mouseX, mouseY);
        drawPied(ctx, mouseX, mouseY);
    }

    private void drawFiltres(DrawContext ctx, int mouseX, int mouseY) {
        if (etat == null) return;

        int x = PAD + 150;
        x = pastilleFiltre(ctx, x, 36, RARETES[fRarete], fRarete != 0, mouseX, mouseY,
                           new Runnable() { public void run() {
                               fRarete = (fRarete + 1) % RARETES.length; offset = 0; } });
        x = pastilleFiltre(ctx, x + 4, 36, POSSESSION[fPossession], fPossession != 0,
                           mouseX, mouseY,
                           new Runnable() { public void run() {
                               fPossession = (fPossession + 1) % POSSESSION.length; offset = 0; } });
        pastilleFiltre(ctx, x + 4, 36, TRIS[fTri], fTri != 0, mouseX, mouseY,
                       new Runnable() { public void run() {
                           fTri = (fTri + 1) % TRIS.length; offset = 0; } });
    }

    /**
     * Une pastille qui defile au clic.
     *
     * Accentuee quand elle n'est PAS sur sa valeur par defaut : sans cela,
     * on ouvre la boutique, on ne trouve pas une piece qu'on sait posseder,
     * et rien a l'ecran ne rappelle qu'un filtre est actif.
     *
     * @return l'abscisse ou poser la suivante
     */
    private int pastilleFiltre(DrawContext ctx, int x, int y, String texte, boolean actif,
                               int mouseX, int mouseY, Runnable action) {
        int w = Draw.width(texte) + 12;
        int h = 13;
        boolean survol = Draw.hover(mouseX, mouseY, x, y, w, h);

        Draw.roundRect(ctx, x, y, w, h, 2,
            actif ? Draw.alpha(Draw.LICHEN, 46)
                  : (survol ? Draw.alpha(Draw.MOSS, 220) : Draw.alpha(Draw.NEEDLE, 190)));
        Draw.outline(ctx, x, y, w, h, actif ? Draw.LICHEN_D : (survol ? Draw.RULE : Draw.alpha(Draw.RULE, 120)));
        Draw.text(ctx, texte, x + 6, y + 3,
                  actif ? Draw.FROST : (survol ? Draw.FROST : Draw.HAZE));

        hotspots.add(new Hotspot(x, y, w, h, action));
        return x + w;
    }

    private int listeY() {
        return 68;
    }

    private int visibles() {
        int dispo = height - listeY() - 52;
        if (dispo <= 0) return 0;
        return Math.max(1, dispo / (ROW_H + ROW_GAP));
    }

    private void drawListe(DrawContext ctx, int mouseX, int mouseY) {
        if (etat == null) {
            Draw.centered(ctx, "Launcher injoignable — la boutique a besoin de lui.",
                          width / 2, height / 2 - 4, Draw.MUTE);
            return;
        }
        final List<BoutiqueEverGreen.Piece> pieces = visible();

        if (pieces.isEmpty()) {
            /* « Catalogue vide » serait faux et decourageant quand ce sont
               les filtres qui excluent tout : le joueur croirait la boutique
               cassee alors qu'il lui suffit de recliquer une pastille. On
               distingue donc les deux, et on dit quoi faire. */
            boolean filtre = fRarete != 0 || fPossession != 0;
            Draw.centered(ctx, filtre ? "Aucune piece avec ces filtres." : "Catalogue vide.",
                          width / 2, height / 2 - 8, Draw.HAZE);
            if (filtre) {
                Draw.centered(ctx, "Clique les pastilles pour les changer.",
                              width / 2, height / 2 + 4, Draw.MUTE);
            }
            return;
        }

        int n = visibles();
        int max = Math.max(0, pieces.size() - n);
        if (offset > max) offset = max;
        if (offset < 0) offset = 0;

        int y = listeY();
        for (int i = offset; i < pieces.size() && i < offset + n; i++) {
            drawLigne(ctx, pieces.get(i), y, mouseX, mouseY);
            y += ROW_H + ROW_GAP;
        }

        if (offset > 0) Draw.centered(ctx, "▲", width / 2, listeY() - 12, Draw.MUTE);
        if (offset < max) Draw.centered(ctx, "▼", width / 2, height - 46, Draw.MUTE);
    }

    private void drawLigne(DrawContext ctx, final BoutiqueEverGreen.Piece p,
                           int y, int mouseX, int mouseY) {
        int x = PAD;
        int w = width - PAD * 2;
        int bw = 92;                      // largeur du bouton d'action

        boolean survol = Draw.hover(mouseX, mouseY, x, y, w, ROW_H);

        Draw.roundRect(ctx, x, y, w, ROW_H, 2,
            survol ? Draw.alpha(Draw.MOSS, 190) : Draw.alpha(Draw.NEEDLE, 200));
        Draw.outline(ctx, x, y, w, ROW_H, p.equipee ? Draw.LICHEN : Draw.RULE);
        Draw.rect(ctx, x, y, 2, ROW_H, p.equipee ? Draw.LICHEN : Draw.RULE);

        int texteY = y + (ROW_H - 8) / 2;
        Draw.text(ctx, Draw.truncate(p.nom, w - bw - 150), x + 10, texteY,
                  p.possedee ? Draw.FROST : Draw.HAZE);

        /* La rarete a sa place propre : mise a la suite du nom, elle
           bougerait a chaque ligne et deviendrait illisible en colonne. */
        Draw.text(ctx, p.rarete, x + w - bw - 140, texteY, Draw.MUTE);

        String prix = p.possedee ? "possedee" : (p.prix + " EC");
        Draw.text(ctx, prix, x + w - bw - 70, texteY,
                  p.possedee ? Draw.LICHEN_D : Draw.EMBER);

        /* Une seule action par ligne, celle qui a du sens dans l'etat
           courant : acheter ce qu'on n'a pas, equiper ce qu'on a. */
        final String libelle = p.equipee ? "EQUIPEE" : (p.possedee ? "Equiper" : "Acheter");
        int bx = x + w - bw - 6;
        int by = y + (ROW_H - 16) / 2;

        boolean cliquable = !p.equipee;
        boolean survolB = cliquable && Draw.hover(mouseX, mouseY, bx, by, bw, 16);

        Draw.roundRect(ctx, bx, by, bw, 16, 2,
            p.equipee ? Draw.alpha(Draw.RULE, 90)
                      : (survolB ? Draw.alpha(Draw.LICHEN, 70) : Draw.alpha(Draw.MOSS, 210)));
        Draw.outline(ctx, bx, by, bw, 16, p.equipee ? Draw.RULE : Draw.LICHEN_D);
        Draw.centered(ctx, libelle, bx + bw / 2, by + 4,
                      p.equipee ? Draw.MUTE : Draw.FROST);

        if (cliquable) {
            hotspots.add(new Hotspot(bx, by, bw, 16, new Runnable() {
                public void run() { agir(p); }
            }));
        }
    }

    /**
     * Acheter ou equiper, hors du fil de rendu.
     *
     * Cette methode est appelee depuis mouseClicked(), c'est-a-dire DU FIL
     * DE RENDU. Elle enchainait deux requetes bloquantes de trois secondes
     * chacune : un clic pouvait figer le jeu six secondes, sans rien
     * afficher qui l'explique. Un gel de six secondes ne se lit pas comme
     * une attente, il se lit comme un plantage.
     */
    private void agir(final BoutiqueEverGreen.Piece p) {
        if (enCours) return;      // un clic a la fois, sinon deux achats
        enCours = true;
        montrerNotice(p.possedee ? "Equipement..." : "Achat...");

        Fond.executer("boutique-action", new Runnable() {
            public void run() {
                String erreur = p.possedee
                    ? BoutiqueEverGreen.equiper(p.id)
                    : BoutiqueEverGreen.acheter(p.id);

                if (erreur != null) {
                    montrerNotice(erreur);
                    enCours = false;
                    return;
                }

                /* On relit le catalogue plutot que de modifier la ligne en
                   memoire : un achat change aussi le solde, et peut changer
                   l'equipement. Le launcher fait foi. */
                etat = BoutiqueEverGreen.etat();
                montrerNotice(p.possedee ? p.nom + " equipee." : p.nom + " achetee.");
                enCours = false;
            }
        });
    }

    private void drawPied(DrawContext ctx, int mouseX, int mouseY) {
        if (notice != null) {
            if (System.currentTimeMillis() > noticeUntil) notice = null;
            else Draw.centered(ctx, notice, width / 2, height - 44, Draw.EMBER);
        }

        int bw = 120, bh = 22;
        int bx = width - PAD - bw;
        int by = height - 30 - bh;

        boolean survol = Draw.hover(mouseX, mouseY, bx, by, bw, bh);
        Draw.roundRect(ctx, bx, by, bw, bh, 3,
            survol ? Draw.alpha(Draw.MOSS, 225) : Draw.alpha(Draw.NEEDLE, 210));
        Draw.outline(ctx, bx, by, bw, bh, survol ? Draw.LICHEN_D : Draw.RULE);
        Draw.centered(ctx, "Retour", bx + bw / 2, by + (bh - 8) / 2,
                      survol ? Draw.FROST : Draw.HAZE);
        hotspots.add(new Hotspot(bx, by, bw, bh, new Runnable() {
            public void run() { client.setScreen(parent); }
        }));
    }

    private void montrerNotice(String message) {
        notice = message;
        noticeUntil = System.currentTimeMillis() + 3600;
    }

    /* ------------------------------------------------------------------ */
    /* Interaction                                                         */
    /* ------------------------------------------------------------------ */

    @Override
    protected void mouseClicked(int mouseXReel, int mouseYReel, int button) {
        final float f = Echelle.facteur(this.width);
        final int mouseX = Echelle.virtuel(mouseXReel, f);
        final int mouseY = Echelle.virtuel(mouseYReel, f);

        if (button != 0) {
            super.mouseClicked(mouseXReel, mouseYReel, button);
            return;
        }

        for (int i = hotspots.size() - 1; i >= 0; i--) {
            Hotspot h = hotspots.get(i);
            if (!Draw.hover(mouseX, mouseY, h.x, h.y, h.w, h.h)) continue;
            try {
                h.action.run();
            } catch (Exception e) {
                montrerNotice("Action indisponible.");
            }
            return;
        }
        super.mouseClicked(mouseXReel, mouseYReel, button);
    }

    /** Molette : le catalogue defile — deux cents pieces ne tiennent pas. */
    @Override
    public void handleMouse() {
        super.handleMouse();
        defiler(Molette.crans());
    }

    public void defiler(int crans) {
        if (crans == 0 || etat == null) return;
        offset -= crans;
        if (offset < 0) offset = 0;
        int max = Math.max(0, visible().size() - visibles());
        if (offset > max) offset = max;
    }

    /** Echap revient au menu, jamais a l'ecran nul (voir EverGreenScreen). */
    @Override
    protected void keyPressed(char caractere, int touche) {
        if (touche == 1) {
            this.client.setScreen(parent);
            return;
        }
        super.keyPressed(caractere, touche);
    }
}
