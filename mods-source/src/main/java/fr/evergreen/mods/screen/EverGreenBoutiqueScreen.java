package fr.evergreen.mods.screen;

import fr.evergreen.mods.BoutiqueEverGreen;
import fr.evergreen.mods.Fond;
import fr.evergreen.mods.PortefeuilleEverGreen;
import fr.evergreen.mods.compat.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.screen.ingame.SurvivalInventoryScreen;
import net.minecraft.client.util.Window;

import java.util.ArrayList;
import java.util.List;

/**
 * Cosmetiques et boutique, en jeu : un seul ecran, deux onglets.
 *
 * ------------------------------------------------------------------------
 * Disposition
 * ------------------------------------------------------------------------
 *
 *   CASIER | BOUTIQUE                                   [ 1 234 Ory Coins ]
 *   +------------+  +--------------------------------+  +---------------+
 *   | Tout    16 |  |  [vignette] [vignette] [vign.] |  |  le joueur    |
 *   | Capes    9 |  |  [vignette] [vignette] [vign.] |  |  (apercu)     |
 *   | Ailes    2 |  |                                |  |  nom, rarete  |
 *   | ...        |  |                                |  |  [ ACHETER ]  |
 *   +------------+  +--------------------------------+  +---------------+
 *
 * On CHOISIT une piece dans la grille, on AGIT dans le panneau de droite.
 * Un achat se confirme d'un second clic : un clic egare dans une grille
 * dense ne doit pas couter 440 Ory Coins.
 *
 * ------------------------------------------------------------------------
 * Qui debite
 * ------------------------------------------------------------------------
 *
 * Le jeu DEMANDE, le launcher decide (BoutiqueEverGreen) : meme code que le
 * bouton Acheter du launcher, meme relais, meme solde. Cet ecran ne calcule
 * aucun prix ; le « il te manque » n'est qu'une indication, le launcher
 * refuse de lui-meme.
 */
public class EverGreenBoutiqueScreen extends Screen {

    private static final int PAD = 20;
    private static final int HAUT = 70;          // debut des colonnes
    private static final int PIED = 40;          // hauteur reservee en bas
    private static final int SIDE_W = 108;
    private static final int DETAIL_W = 150;
    private static final int TUILE_W = 80;
    private static final int TUILE_H = 98;
    private static final int GAP = 6;
    private static final int LIGNE_CAT = 17;

    private final Screen parent;
    private final List<Hotspot> hotspots = new ArrayList<Hotspot>();

    /* volatile : le fil de fond ecrit, le fil de rendu lit. */
    private volatile BoutiqueEverGreen.Etat etat;
    private volatile boolean enCours = false;
    private volatile boolean echec = false;

    /** Casier (ce qu'on possede) ou boutique (tout le catalogue). */
    private boolean coffre;

    /* ------------------------------------------------------------------ */
    /* Filtres                                                             */
    /* ------------------------------------------------------------------ */

    /* Les raretes, telles que le catalogue les ecrit, et leur libelle. Le
       filtre comparait « Commun » a « common » : il ne gardait jamais rien,
       et le tri par rarete laissait tout a egalite. */
    private static final String[] RARETES = { "", "common", "rare", "epic", "legendary" };
    private static final String[] LIB_RARETES = { "Toutes raretes", "Commun", "Rare", "Epique", "Legendaire" };
    private static final String[] POSSESSION = { "Tout", "A acheter", "Possedees" };
    private static final String[] TRIS = { "Rarete", "Prix croissant", "Prix decroissant", "Nom" };

    private int fRarete = 0;
    private int fPossession = 0;
    private int fTri = 0;

    /* L'emplacement choisi a gauche (cape, back, hat...), ou null pour tout. */
    private String onglet = null;

    /* La piece choisie dans la grille, et l'achat arme en attente du second clic. */
    private String choisi = null;
    private String arme = null;
    private long armeJusqua = 0;

    /* Apercu qui tourne : l'angle (0 = face, 180 = dos), l'etat du glisser, et
       le rectangle du dessin pour savoir ou le glisser commence. Coordonnees en
       repere agrandi d'Echelle, comme la souris dans mouseClicked. */
    private float apercuYaw = 0f;
    private boolean apercuGlisse = false;
    private int apercuDernierX = 0;
    private int apX, apY, apW, apH;

    /* Modele 3D pour l'apercu hors-partie (ecran-titre). Construit une fois,
       refait seulement si la variante du skin (fin/large) change. La cape est
       une piece a part, calquee sur la cape vanilla (10x16x1, texture 64x32). */
    private net.minecraft.client.render.entity.model.PlayerEntityModel apModele;
    private boolean apModeleMince;
    private net.minecraft.client.render.model.ModelPart apCape;

    private static final java.util.Map<String, String> LIBELLES = new java.util.LinkedHashMap<String, String>();
    static {
        LIBELLES.put("cape", "Capes");
        LIBELLES.put("back", "Ailes");
        LIBELLES.put("hat", "Chapeaux");
        LIBELLES.put("head", "Halos");
        LIBELLES.put("pet", "Compagnons");
        LIBELLES.put("aura", "Auras");
        LIBELLES.put("trail", "Trainees");
        LIBELLES.put("footstep", "Empreintes");
        LIBELLES.put("kill", "Eliminations");
        LIBELLES.put("nametag", "Etiquettes");
        LIBELLES.put("crosshair", "Viseurs");
        LIBELLES.put("animation", "Animations");
        LIBELLES.put("emote", "Emotes");
        LIBELLES.put("background", "Fonds");
    }

    /** L'emplacement d'une piece, lu dans le catalogue ; "" s'il est inconnu. */
    private static String emplacement(BoutiqueEverGreen.Piece p) {
        fr.evergreen.mods.CosmeticLibrary.Piece c = fr.evergreen.mods.CosmeticLibrary.piece(p.id);
        return c == null || c.slot == null ? "" : c.slot;
    }

    private static int rang(String rarete) {
        if (rarete == null) return 0;
        for (int i = 1; i < RARETES.length; i++) {
            if (RARETES[i].equalsIgnoreCase(rarete)) return i;
        }
        return 0;
    }

    static String libelleRarete(String rarete) {
        int r = rang(rarete);
        return r == 0 ? (rarete == null ? "" : rarete) : LIB_RARETES[r];
    }

    /** Couleur d'une rarete : gris, bleu, violet, or. */
    static int couleurRarete(String rarete) {
        switch (rang(rarete)) {
            case 2: return Draw.ACCENT;
            case 3: return Draw.VIOLET;
            case 4: return Draw.GOLD;
            default: return Draw.MUTED;
        }
    }

    /* Teinte d'un emplacement, pour les pieces sans texture (initiales). */
    private static int teinte(String slot) {
        int[] t = { Draw.ACCENT, Draw.VERT, Draw.AMBRE, Draw.CIEL, Draw.VIOLET, Draw.ROUGE };
        int i = 0;
        for (String s : LIBELLES.keySet()) {
            if (s.equals(slot)) return t[i % t.length];
            i++;
        }
        return Draw.MUTED;
    }

    /**
     * Les pieces affichees, filtres et tri appliques. Recalculee a chaque
     * rendu : la source change a chaque achat, et trois cents pieces triees
     * ne coutent rien a l'echelle d'un ecran de menu.
     */
    private List<BoutiqueEverGreen.Piece> visible() {
        BoutiqueEverGreen.Etat e = etat;
        if (e == null) return java.util.Collections.emptyList();

        List<BoutiqueEverGreen.Piece> out = new ArrayList<BoutiqueEverGreen.Piece>();
        for (BoutiqueEverGreen.Piece p : e.pieces) {
            if (coffre && !p.possedee) continue;
            if (onglet != null && !onglet.equals(emplacement(p))) continue;
            if (fRarete != 0 && !RARETES[fRarete].equalsIgnoreCase(p.rarete)) continue;
            if (!coffre && fPossession == 1 && p.possedee) continue;
            if (!coffre && fPossession == 2 && !p.possedee) continue;
            out.add(p);
        }

        final int tri = fTri;
        java.util.Collections.sort(out, new java.util.Comparator<BoutiqueEverGreen.Piece>() {
            public int compare(BoutiqueEverGreen.Piece a, BoutiqueEverGreen.Piece b) {
                /* Dans le casier, ce qu'on porte vient d'abord. */
                if (coffre && a.equipee != b.equipee) return a.equipee ? -1 : 1;
                switch (tri) {
                    case 1: return Integer.compare(a.prix, b.prix);
                    case 2: return Integer.compare(b.prix, a.prix);
                    case 3: return a.nom.compareToIgnoreCase(b.nom);
                    default:
                        int ra = rang(a.rarete), rb = rang(b.rarete);
                        if (ra != rb) return Integer.compare(rb, ra);
                        return Integer.compare(b.prix, a.prix);
                }
            }
        });
        return out;
    }

    private BoutiqueEverGreen.Piece pieceChoisie() {
        BoutiqueEverGreen.Etat e = etat;
        if (e == null || choisi == null) return null;
        for (BoutiqueEverGreen.Piece p : e.pieces) {
            if (p.id.equals(choisi)) return p;
        }
        return null;
    }

    private int offset = 0;   // en pieces, multiple du nombre de colonnes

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
        this(parent, false);
    }

    public EverGreenBoutiqueScreen(Screen parent, boolean coffre) {
        this.parent = parent;
        this.coffre = coffre;
    }

    /** Le catalogue se charge a l'ouverture, hors du fil de rendu (jamais dans le constructeur). */
    @Override
    public void init() {
        super.init();
        if (etat == null && !enCours) recharger();
    }

    private void recharger() {
        enCours = true;
        echec = false;
        Fond.executer("boutique", new Runnable() {
            public void run() {
                BoutiqueEverGreen.Etat e = BoutiqueEverGreen.etat();
                if (e != null) {
                    etat = e;
                    PortefeuilleEverGreen.noter(e.coins);
                } else {
                    echec = true;
                }
                enCours = false;
            }
        });
    }

    @Override
    public boolean shouldPauseGame() {
        return true;
    }

    /* ------------------------------------------------------------------ */
    /* Geometrie                                                           */
    /* ------------------------------------------------------------------ */

    private boolean avecDetail() {
        return width - PAD * 2 - SIDE_W - DETAIL_W - 20 >= TUILE_W * 2 + GAP;
    }

    private int grilleX() {
        return PAD + SIDE_W + 10;
    }

    private int grilleW() {
        return width - grilleX() - PAD - (avecDetail() ? DETAIL_W + 10 : 0);
    }

    private int colonnes() {
        return Math.max(1, (grilleW() + GAP) / (TUILE_W + GAP));
    }

    private int rangees() {
        int dispo = height - HAUT - PIED - 14 + GAP;
        return Math.max(1, dispo / (TUILE_H + GAP));
    }

    private int visibles() {
        return colonnes() * rangees();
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
            dessiner(Echelle.virtuel(mouseX, f), Echelle.virtuel(mouseY, f));
        } finally {
            this.width  = largeurReelle;
            this.height = hauteurReelle;
            Echelle.sortir(f);
        }
    }

    private void dessiner(int mouseX, int mouseY) {
        DrawContext ctx = new DrawContext(new Window(this.client));
        hotspots.clear();

        FondMenu.dessiner(ctx, width, height, 175);
        /* Un voile plus dense sous les colonnes : la video reste derriere,
           le texte reste lisible. */
        Draw.vGradient(ctx, 0, 0, width, HAUT, Draw.alpha(0xFF000000, 120), Draw.alpha(0xFF000000, 40));

        drawEntete(ctx, mouseX, mouseY);

        if (etat == null) {
            drawAttente(ctx, mouseX, mouseY);
        } else {
            drawCategories(ctx, mouseX, mouseY);
            drawGrille(ctx, mouseX, mouseY);
            if (avecDetail()) drawDetail(ctx, mouseX, mouseY);
        }
        drawPied(ctx, mouseX, mouseY);
    }

    private void drawEntete(DrawContext ctx, int mouseX, int mouseY) {
        Draw.grand(ctx, coffre ? "COSMETIQUES" : "BOUTIQUE", PAD, 14, 1.6f, Draw.TEXT);
        Draw.text(ctx, coffre ? "Ton casier : equipe ce que tu possedes, sans quitter la partie."
                              : "Le catalogue complet. Achete et equipe sans quitter la partie.",
                  PAD, 34, Draw.MUTED);

        /* Les deux onglets, sous le titre. */
        int x = PAD;
        x = ongletMode(ctx, x, 48, "CASIER", coffre, mouseX, mouseY, true);
        ongletMode(ctx, x + 4, 48, "BOUTIQUE", !coffre, mouseX, mouseY, false);

        /* Le solde, en haut a droite. */
        if (etat != null) {
            String solde = String.format(java.util.Locale.US, "%,d", etat.coins) + " Ory Coins";
            int w = Draw.width(solde) + 20;
            int sx = width - PAD - w;
            Draw.roundRect(ctx, sx, 14, w, 20, 3, Draw.alpha(0xFF141417, 225));
            Draw.outline(ctx, sx, 14, w, 20, Draw.alpha(Draw.GOLD, 90));
            Draw.rect(ctx, sx + 8, 22, 4, 4, Draw.GOLD);
            Draw.text(ctx, solde, sx + 15, 20, Draw.GOLD);
        }

        /* Filtres de la boutique, a droite des onglets. */
        if (!coffre && etat != null) {
            int fx = width - PAD;
            fx = pastilleDroite(ctx, fx, 48, TRIS[fTri], fTri != 0, mouseX, mouseY,
                new Runnable() { public void run() { fTri = (fTri + 1) % TRIS.length; offset = 0; } });
            fx = pastilleDroite(ctx, fx - 4, 48, POSSESSION[fPossession], fPossession != 0, mouseX, mouseY,
                new Runnable() { public void run() { fPossession = (fPossession + 1) % POSSESSION.length; offset = 0; } });
            pastilleDroite(ctx, fx - 4, 48, LIB_RARETES[fRarete], fRarete != 0, mouseX, mouseY,
                new Runnable() { public void run() { fRarete = (fRarete + 1) % RARETES.length; offset = 0; } });
        }
        Draw.rect(ctx, PAD, HAUT - 6, width - PAD * 2, 1, Draw.alpha(Draw.LINE, 200));
    }

    private int ongletMode(DrawContext ctx, int x, int y, String texte, boolean actif,
                           int mouseX, int mouseY, final boolean versCoffre) {
        int w = Draw.width(texte) + 18;
        int h = 14;
        boolean survol = !actif && Draw.hover(mouseX, mouseY, x, y - 1, w, h);
        if (actif) {
            Draw.roundRect(ctx, x, y - 1, w, h, 2, Draw.alpha(Draw.SURFACE, 235));
            Draw.rect(ctx, x + 4, y + h - 2, w - 8, 1, Draw.ACCENT);
        } else if (survol) {
            Draw.roundRect(ctx, x, y - 1, w, h, 2, Draw.alpha(Draw.SURFACE, 150));
        }
        Draw.text(ctx, texte, x + 9, y + 2, actif ? Draw.TEXT : (survol ? Draw.TEXT2 : Draw.MUTED));
        if (!actif) {
            hotspots.add(new Hotspot(x, y - 1, w, h, new Runnable() {
                public void run() {
                    coffre = versCoffre;
                    onglet = null;
                    offset = 0;
                    arme = null;
                }
            }));
        }
        return x + w;
    }

    /** Pastille alignee par sa DROITE ; rend son bord gauche. */
    private int pastilleDroite(DrawContext ctx, int droite, int y, String texte, boolean actif,
                               int mouseX, int mouseY, Runnable action) {
        int w = Draw.width(texte) + 14;
        int x = droite - w;
        boolean survol = Draw.hover(mouseX, mouseY, x, y - 1, w, 14);
        Draw.roundRect(ctx, x, y - 1, w, 14, 2,
            survol ? Draw.alpha(Draw.SURFACE, 230) : Draw.alpha(0xFF141417, 210));
        Draw.outline(ctx, x, y - 1, w, 14, actif ? Draw.alpha(Draw.ACCENT, 200) : Draw.alpha(Draw.LINE, 220));
        Draw.text(ctx, texte, x + 7, y + 2, actif ? Draw.ACCENT_T : (survol ? Draw.TEXT : Draw.TEXT2));
        hotspots.add(new Hotspot(x, y - 1, w, 14, action));
        return x;
    }

    /** Chargement, ou launcher muet : jamais une grille vide qui ferait croire a un casier vide. */
    private void drawAttente(DrawContext ctx, int mouseX, int mouseY) {
        int cx = width / 2;
        int cw = 300, ch = 96;
        int x = cx - cw / 2, y = height / 2 - ch / 2 - 10;
        Draw.roundRect(ctx, x, y, cw, ch, 4, Draw.alpha(0xFF141417, 230));
        Draw.outline(ctx, x, y, cw, ch, Draw.alpha(Draw.LINE, 220));
        if (enCours || !echec) {
            long t = System.currentTimeMillis() / 300;
            String points = t % 3 == 0 ? "." : (t % 3 == 1 ? ".." : "...");
            Draw.centered(ctx, (coffre ? "Ouverture du casier" : "Chargement de la boutique") + points,
                          cx, y + 30, Draw.TEXT);
            Draw.centered(ctx, "Le launcher verifie tes cosmetiques et ton solde.", cx, y + 46, Draw.MUTED);
            return;
        }
        Draw.centered(ctx, "Le launcher n'a pas repondu.", cx, y + 16, Draw.TEXT);
        Draw.centered(ctx, "Il doit rester ouvert pendant que tu joues.", cx, y + 30, Draw.MUTED);
        final int bw = 120, bh = 20, bx = cx - bw / 2, by = y + ch - bh - 14;
        Ui.boutonAccent(ctx, null, bx, by, bw, bh, null, "REESSAYER", mouseX, mouseY, null);
        hotspots.add(new Hotspot(bx, by, bw, bh, new Runnable() {
            public void run() { recharger(); }
        }));
    }

    /** La colonne des emplacements, avec le nombre de pieces de chacun. */
    private void drawCategories(DrawContext ctx, int mouseX, int mouseY) {
        java.util.Map<String, Integer> n = new java.util.HashMap<String, Integer>();
        int total = 0;
        for (BoutiqueEverGreen.Piece p : etat.pieces) {
            if (coffre && !p.possedee) continue;
            total++;
            String e = emplacement(p);
            n.put(e, Integer.valueOf(n.containsKey(e) ? n.get(e).intValue() + 1 : 1));
        }
        int x = PAD;
        int y = HAUT;
        int h = height - HAUT - PIED;
        Draw.roundRect(ctx, x, y, SIDE_W, h, 3, Draw.alpha(0xFF141417, 200));
        Draw.outline(ctx, x, y, SIDE_W, h, Draw.alpha(Draw.LINE, 200));

        int ly = y + 6;
        ly = ligneCategorie(ctx, x, ly, "Tout", total, null, mouseX, mouseY);
        Draw.rect(ctx, x + 8, ly + 1, SIDE_W - 16, 1, Draw.alpha(Draw.LINE, 200));
        ly += 5;
        for (java.util.Map.Entry<String, String> e : LIBELLES.entrySet()) {
            if (ly + LIGNE_CAT > y + h - 4) break;
            int c = n.containsKey(e.getKey()) ? n.get(e.getKey()).intValue() : 0;
            ly = ligneCategorie(ctx, x, ly, e.getValue(), c, e.getKey(), mouseX, mouseY);
        }
    }

    private int ligneCategorie(DrawContext ctx, int x, int y, String nom, int compte, final String slot,
                               int mouseX, int mouseY) {
        boolean actif = slot == null ? onglet == null : slot.equals(onglet);
        boolean survol = Draw.hover(mouseX, mouseY, x + 3, y, SIDE_W - 6, LIGNE_CAT - 1);
        if (actif) {
            Draw.roundRect(ctx, x + 3, y, SIDE_W - 6, LIGNE_CAT - 1, 2, Draw.alpha(Draw.SURFACE, 240));
            Draw.rect(ctx, x + 3, y + 3, 2, LIGNE_CAT - 7, Draw.ACCENT);
        } else if (survol) {
            Draw.roundRect(ctx, x + 3, y, SIDE_W - 6, LIGNE_CAT - 1, 2, Draw.alpha(Draw.SURFACE, 140));
        }
        int couleur = compte == 0 ? Draw.alpha(Draw.MUTED, 150) : (actif ? Draw.TEXT : Draw.TEXT2);
        Draw.text(ctx, nom, x + 10, y + 4, couleur);
        String c = String.valueOf(compte);
        Draw.text(ctx, c, x + SIDE_W - 10 - Draw.width(c), y + 4, actif ? Draw.ACCENT_T : Draw.MUTED);
        hotspots.add(new Hotspot(x + 3, y, SIDE_W - 6, LIGNE_CAT - 1, new Runnable() {
            public void run() { onglet = slot; offset = 0; }
        }));
        return y + LIGNE_CAT;
    }

    private void drawGrille(DrawContext ctx, int mouseX, int mouseY) {
        final List<BoutiqueEverGreen.Piece> pieces = visible();
        final int gx = grilleX();
        final int gw = grilleW();

        if (pieces.isEmpty()) {
            drawVide(ctx, gx + gw / 2, mouseX, mouseY);
            return;
        }

        int n = visibles();
        int cols = colonnes();
        /* Sections : Rarissime, Noel, puis le reste. */
        final List<Object> cells = SectionsBoutique.cellules(pieces, cols);
        int max = Math.max(0, ((cells.size() - 1) / cols - rangees() + 1) * cols);
        if (offset > max) offset = max;
        if (offset < 0) offset = 0;

        int largeur = cols * TUILE_W + (cols - 1) * GAP;
        int x0 = gx + (gw - largeur) / 2;
        for (int i = offset; i < cells.size() && i < offset + n; i++) {
            int r = (i - offset) / cols;
            int c = (i - offset) % cols;
            Object o = cells.get(i);
            int cx = x0 + c * (TUILE_W + GAP), cy = HAUT + r * (TUILE_H + GAP);
            if (o instanceof BoutiqueEverGreen.Piece) {
                drawTuile(ctx, (BoutiqueEverGreen.Piece) o, cx, cy, mouseX, mouseY);
            } else if (o instanceof String) {
                String cell = (String) o;
                int col = SectionsBoutique.couleurDe(cell);
                Draw.text(ctx, SectionsBoutique.texteDe(cell), cx, cy + TUILE_H / 2 - 8, col);
                Draw.rect(ctx, cx, cy + TUILE_H / 2 + 4, largeur, 1, Draw.alpha(col, 160));
            }
        }

        String compte = pieces.size() + " piece(s)";
        Draw.text(ctx, compte, gx, height - PIED + 6, Draw.MUTED);
        if (offset > 0) Draw.centered(ctx, "▲", gx + gw / 2, HAUT - 14, Draw.TEXT2);
        if (offset < max) Draw.centered(ctx, "▼", gx + gw / 2, height - PIED + 4, Draw.TEXT2);
    }

    private void drawVide(DrawContext ctx, int cx, int mouseX, int mouseY) {
        boolean filtre = fRarete != 0 || (!coffre && fPossession != 0);
        String titre;
        String aide;
        if (filtre) {
            titre = "Aucune piece avec ces filtres.";
            aide = "Clique les pastilles en haut a droite pour les changer.";
        } else if (etat.pieces.isEmpty()) {
            titre = "Le launcher n'a envoye aucune piece.";
            aide = "Rouvre cet ecran dans un instant.";
        } else if (coffre) {
            String lib = onglet == null ? null : (LIBELLES.containsKey(onglet) ? LIBELLES.get(onglet).toLowerCase() : onglet);
            titre = lib == null ? "Ton casier est vide." : "Rien dans « " + lib + " » pour l'instant.";
            aide = "La boutique en propose " + compterCatalogue() + ".";
        } else {
            titre = "Aucune piece ici.";
            aide = null;
        }
        int cw = 270, ch = coffre && !filtre ? 96 : 60;
        int x = cx - cw / 2, y = HAUT + (height - HAUT - PIED) / 2 - ch / 2;
        Draw.roundRect(ctx, x, y, cw, ch, 4, Draw.alpha(0xFF141417, 230));
        Draw.outline(ctx, x, y, cw, ch, Draw.alpha(Draw.LINE, 220));
        Draw.centered(ctx, titre, cx, y + 16, Draw.TEXT);
        if (aide != null) Draw.centered(ctx, aide, cx, y + 30, Draw.MUTED);
        if (coffre && !filtre && !etat.pieces.isEmpty()) {
            final int bw = 150, bh = 22, bx = cx - bw / 2, by = y + ch - bh - 14;
            Ui.boutonAccent(ctx, null, bx, by, bw, bh, "boutique", "VOIR LA BOUTIQUE", mouseX, mouseY, null);
            hotspots.add(new Hotspot(bx, by, bw, bh, new Runnable() {
                public void run() { coffre = false; offset = 0; }
            }));
        }
    }

    private int compterCatalogue() {
        int n = 0;
        for (BoutiqueEverGreen.Piece p : etat.pieces) {
            if (onglet == null || onglet.equals(emplacement(p))) n++;
        }
        return n;
    }

    /** Une tuile : la piece en grand, son nom, sa rarete, son etat ou son prix. */
    private void drawTuile(DrawContext ctx, final BoutiqueEverGreen.Piece p, int x, int y, int mouseX, int mouseY) {
        boolean survol = Draw.hover(mouseX, mouseY, x, y, TUILE_W, TUILE_H);
        boolean sel = p.id.equals(choisi);
        int rar = couleurRarete(p.rarete);

        if (sel) Draw.glow(ctx, x, y, TUILE_W, TUILE_H, Draw.alpha(Draw.ACCENT, 60), 3);
        Draw.roundRect(ctx, x, y, TUILE_W, TUILE_H, 3,
            survol || sel ? Draw.alpha(Draw.SURFACE, 245) : Draw.alpha(0xFF141417, 225));
        Draw.outline(ctx, x, y, TUILE_W, TUILE_H,
            sel ? Draw.ACCENT : p.equipee ? Draw.alpha(Draw.VERT, 200)
                : (survol ? Draw.alpha(Draw.ACCENT, 120) : Draw.alpha(Draw.LINE, 220)));

        /* La vignette : la texture si la piece en a une, sinon ses initiales
           dans la teinte de son emplacement. Un fond degrade de sa rarete. */
        int vx = x + 4, vy = y + 4, vw = TUILE_W - 8, vh = 54;
        Draw.vGradient(ctx, vx, vy, vw, vh, Draw.alpha(0xFF000000, 90), Draw.alpha(rar, 45));
        if (!dessinerVignette(p.id, vx + 6, vy + 4, vw - 12, vh - 8)) {
            String ini = initiales(p.nom);
            float k = 2.0f;
            int iw = Draw.largeurGrand(ini, k);
            Draw.grand(ctx, ini, vx + (vw - iw) / 2, vy + (vh - (int) (8 * k)) / 2, k, teinte(emplacement(p)));
        }
        Draw.rect(ctx, vx, vy + vh - 2, vw, 2, rar);

        Draw.text(ctx, Draw.truncate(p.nom, TUILE_W - 10), x + 5, y + 63, p.possedee ? Draw.TEXT : Draw.TEXT2);
        Draw.text(ctx, libelleRarete(p.rarete), x + 5, y + 74, rar);

        String bas;
        int cb;
        if (p.equipee) { bas = "EQUIPEE"; cb = Draw.VERT; }
        else if (p.possedee) { bas = coffre ? "Equiper" : "POSSEDEE"; cb = Draw.ACCENT_T; }
        else { bas = String.format(java.util.Locale.US, "%,d", p.prix) + " OC"; cb = Draw.GOLD; }
        if (p.equipee) Draw.rect(ctx, x + 5, y + TUILE_H - 11, 3, 3, Draw.VERT);
        Draw.text(ctx, bas, x + (p.equipee ? 11 : 5), y + TUILE_H - 13, cb);

        hotspots.add(new Hotspot(x, y, TUILE_W, TUILE_H, new Runnable() {
            public void run() {
                if (!p.id.equals(choisi)) arme = null;
                choisi = p.id;
            }
        }));
    }

    private static String initiales(String nom) {
        if (nom == null || nom.length() == 0) return "?";
        String[] mots = nom.trim().split("\\s+");
        if (mots.length >= 2 && mots[1].length() > 0) {
            return ("" + mots[0].charAt(0) + mots[1].charAt(0)).toUpperCase();
        }
        return nom.substring(0, Math.min(2, nom.length())).toUpperCase();
    }

    /** Le panneau de droite : le joueur, puis la piece choisie et ce qu'on peut en faire. */
    private void drawDetail(DrawContext ctx, int mouseX, int mouseY) {
        int x = width - PAD - DETAIL_W;
        int y = HAUT;
        int h = height - HAUT - PIED;
        Draw.roundRect(ctx, x, y, DETAIL_W, h, 3, Draw.alpha(0xFF141417, 215));
        Draw.outline(ctx, x, y, DETAIL_W, h, Draw.alpha(Draw.LINE, 200));

        BoutiqueEverGreen.Piece p = pieceChoisie();
        int bas = p == null ? 34 : 92;
        int hApercu = Math.max(40, h - bas);
        drawApercu(ctx, x, y, DETAIL_W, hApercu);

        int ty = y + hApercu;
        Draw.rect(ctx, x + 8, ty, DETAIL_W - 16, 1, Draw.alpha(Draw.LINE, 220));
        if (p == null) {
            Draw.centered(ctx, "Choisis une piece dans la grille.", x + DETAIL_W / 2, ty + 12, Draw.MUTED);
            return;
        }
        int tx = x + 9;
        Draw.text(ctx, Draw.truncate(p.nom, DETAIL_W - 18), tx, ty + 8, Draw.TEXT);
        String ou = fr.evergreen.mods.CosmeticLibrary.ouCaSeVoitPour(p.id);
        Draw.text(ctx, libelleRarete(p.rarete), tx, ty + 20, couleurRarete(p.rarete));
        if (ou.length() > 0) {
            Draw.text(ctx, Draw.truncate(ou, DETAIL_W - 18 - Draw.width(libelleRarete(p.rarete)) - 8),
                      tx + Draw.width(libelleRarete(p.rarete)) + 8, ty + 20, Draw.MUTED);
        }

        final int bw = DETAIL_W - 18, bh = 20, bx = tx, by = ty + bas - bh - 26;
        final BoutiqueEverGreen.Piece piece = p;
        if (p.equipee) {
            Draw.roundRect(ctx, bx, by, bw, bh, 3, Draw.alpha(Draw.VERT, 40));
            Draw.outline(ctx, bx, by, bw, bh, Draw.alpha(Draw.VERT, 140));
            Draw.centered(ctx, "EQUIPEE", bx + bw / 2, by + 6, Draw.VERT);
        } else if (p.possedee) {
            boolean survol = Draw.hover(mouseX, mouseY, bx, by, bw, bh);
            Draw.roundRect(ctx, bx, by, bw, bh, 3, survol ? Draw.ACCENT : Draw.alpha(Draw.ACCENT, 200));
            Draw.centered(ctx, "EQUIPER", bx + bw / 2, by + 6, 0xFF0D0D0E);
            hotspots.add(new Hotspot(bx, by, bw, bh, new Runnable() {
                public void run() { agir(piece); }
            }));
        } else {
            int manque = p.prix - etat.coins;
            boolean confirmer = p.id.equals(arme) && System.currentTimeMillis() < armeJusqua;
            if (manque > 0) {
                Draw.roundRect(ctx, bx, by, bw, bh, 3, Draw.alpha(0xFF2A2A30, 220));
                Draw.centered(ctx, "Il manque " + manque + " OC", bx + bw / 2, by + 6, Draw.MUTED);
            } else {
                Ui.boutonAccent(ctx, null, bx, by, bw, bh, null,
                    confirmer ? "CONFIRMER - " + String.format(java.util.Locale.US, "%,d", p.prix) + " OC" : "ACHETER - " + String.format(java.util.Locale.US, "%,d", p.prix) + " OC", mouseX, mouseY, null);
                hotspots.add(new Hotspot(bx, by, bw, bh, new Runnable() {
                    public void run() {
                        if (piece.id.equals(arme) && System.currentTimeMillis() < armeJusqua) {
                            arme = null;
                            agir(piece);
                        } else {
                            arme = piece.id;
                            armeJusqua = System.currentTimeMillis() + 5000;
                        }
                    }
                }));
            }
            String sous = confirmer ? "Clique encore pour payer." : (manque > 0 ? "Joue pour gagner des Ory Coins." : "Paye sur ton compte courant.");
            Draw.centered(ctx, sous, bx + bw / 2, by + bh + 6, confirmer ? Draw.WARN : Draw.MUTED);
        }
    }

    /**
     * Le joueur dans le panneau. En partie, l'entite elle-meme, qui suit la
     * souris (la cape est dans le dos) ; depuis l'ecran-titre, il n'y a pas
     * d'entite : on compose le joueur a plat depuis son skin.
     */
    private void drawApercu(DrawContext ctx, int x, int y, int w, int h) {
        if (client == null || h < 50) return;
        if (client.player == null) {
            /* Ecran-titre : pas d'entite joueur. On rend quand meme un modele
               3D tournant (skin + cape) ; si quoi que ce soit echoue, on
               retombe sur l'apercu plat (aucune regression). */
            boolean ok = false;
            try { ok = dessinerApercu3DTitre(ctx, x, y, w, h); }
            catch (Throwable t) { ok = false; }
            if (!ok) dessinerApercuAPlat(ctx, x, y, w, h);
            return;
        }
        int taille = Math.max(28, Math.min(58, h / 3));
        int cx = x + w / 2;
        int piedsY = y + (h + taille * 3) / 2 - taille / 2;

        /* Le rectangle du dessin, pour que le glisser ne tourne le joueur que
           si on l'a saisi lui, pas une tuile ou un bouton. */
        apX = x; apY = y; apW = w; apH = h;

        try {
            /* On passe une souris CENTREE (deltas nuls) : aucun regard vers le
               curseur, aucune inclinaison. C'est le mixin qui impose le lacet
               du corps depuis apercuYaw, sans le plafond de la methode. */
            ApercuTournant.yaw = apercuYaw;
            ApercuTournant.actif = true;
            try {
                SurvivalInventoryScreen.renderEntity(cx, piedsY, taille, 0f, 0f, client.player);
            } finally {
                ApercuTournant.actif = false;
            }
        } catch (Throwable t) {
            ApercuTournant.actif = false;
            Draw.centered(ctx, "apercu indisponible", cx, y + h / 2 - 4, Draw.MUTED);
        }
        Draw.centered(ctx, "Glisse pour tourner", cx, y + h - 12, Draw.MUTED);
    }

    /**
     * Apercu 3D depuis l'ecran-titre (pas d'entite joueur) : on rend le modele
     * de joueur (skin) et une cape calquee sur la cape vanilla, tournes par
     * apercuYaw. On reproduit la mise en place de SurvivalInventoryScreen
     * .renderEntity (lumiere, echelle, bascule) puis celle du rendu d'entite
     * vivante (scale -1,-1,1 + descente sur les pieds). Vrai si dessine.
     */
    private boolean dessinerApercu3DTitre(DrawContext ctx, int x, int y, int w, int h) {
        net.minecraft.util.Identifier skin = fr.evergreen.mods.SkinEverGreen.texture();
        if (skin == null) return false;
        boolean mince = fr.evergreen.mods.SkinEverGreen.mince();
        boolean calques = fr.evergreen.mods.SkinEverGreen.calques64();

        net.minecraft.util.Identifier cape = null;
        try {
            if (fr.evergreen.mods.CosmeticState.has("cape")) cape = fr.evergreen.mods.CapeTexture.get();
        } catch (Throwable ignore) { cape = null; }

        if (apModele == null || apModeleMince != mince) {
            apModele = new net.minecraft.client.render.entity.model.PlayerEntityModel(0f, mince);
            apModeleMince = mince;
        }
        if (apCape == null) {
            apCape = new net.minecraft.client.render.model.ModelPart(apModele, 0, 0);
            apCape.setTextureSize(64, 32);
            apCape.addCuboid(-5f, 0f, -1f, 10, 16, 1, 0f);
        }

        final int taille = Math.max(30, Math.min(60, h / 3));
        final int cx = x + w / 2;
        final int piedsY = y + (h + taille * 3) / 2 - taille / 2;
        apX = x; apY = y; apW = w; apH = h;

        final float s = 0.0625f;
        com.mojang.blaze3d.platform.GlStateManager.enableColorMaterial();
        com.mojang.blaze3d.platform.GlStateManager.pushMatrix();
        /* A partir d'ici l'etat GL est modifie (matrice empilee, lumiere,
           profondeur). Si un render echoue, un finally DOIT depiler et tout
           remettre : sinon la pile de matrices fuit a chaque image et le menu
           se corrompt. Le repli a plat de l'appelant compte dessus. */
        try {
            com.mojang.blaze3d.platform.GlStateManager.translate((float) cx, (float) piedsY, 50f);
            com.mojang.blaze3d.platform.GlStateManager.scale((float) (-taille), (float) taille, (float) taille);
            com.mojang.blaze3d.platform.GlStateManager.rotate(180f, 0f, 0f, 1f);
            /* Tourne-disque : le lacet du corps, pilote au glisser. */
            com.mojang.blaze3d.platform.GlStateManager.rotate(apercuYaw, 0f, 1f, 0f);
            net.minecraft.client.render.DiffuseLighting.enableNormally();
            /* Mise en place du rendu d'entite vivante : retourne le modele (qui
               pointe vers le bas) et le pose sur ses pieds. */
            com.mojang.blaze3d.platform.GlStateManager.scale(-1f, -1f, 1f);
            com.mojang.blaze3d.platform.GlStateManager.translate(0f, -1.5078125f, 0f);
            com.mojang.blaze3d.platform.GlStateManager.enableDepthTest();
            com.mojang.blaze3d.platform.GlStateManager.color(1f, 1f, 1f, 1f);

            apModele.child = false;
            apModele.riding = false;
            client.getTextureManager().bindTexture(skin);
            apModele.head.render(s);
            apModele.hat.render(s);
            apModele.body.render(s);
            apModele.rightArm.render(s);
            apModele.leftArm.render(s);
            apModele.rightLeg.render(s);
            apModele.leftLeg.render(s);
            if (calques) {
                apModele.jacket.render(s);
                apModele.rightSleeve.render(s);
                apModele.leftSleeve.render(s);
                apModele.rightPants.render(s);
                apModele.leftPants.render(s);
            }

            if (cape != null) {
                client.getTextureManager().bindTexture(cape);
                com.mojang.blaze3d.platform.GlStateManager.pushMatrix();
                /* Derriere les epaules, face peinte vers l'exterieur (meme
                   principe que la cape vanilla : on avance d'un peu puis
                   demi-tour). Son propre finally pour que ce pushMatrix soit
                   TOUJOURS equilibre, meme si apCape.render echoue. */
                try {
                    com.mojang.blaze3d.platform.GlStateManager.translate(0f, 0f, 0.125f);
                    com.mojang.blaze3d.platform.GlStateManager.rotate(180f, 0f, 1f, 0f);
                    apCape.render(s);
                } finally {
                    com.mojang.blaze3d.platform.GlStateManager.popMatrix();
                }
            }
        } finally {
            net.minecraft.client.render.DiffuseLighting.disable();
            com.mojang.blaze3d.platform.GlStateManager.popMatrix();
            com.mojang.blaze3d.platform.GlStateManager.enableTexture();
            com.mojang.blaze3d.platform.GlStateManager.color(1f, 1f, 1f, 1f);
        }

        String nom = "";
        try { nom = fr.evergreen.mods.SkinEverGreen.pseudo(); } catch (Throwable ignore) { nom = ""; }
        if (nom != null && nom.length() > 0) {
            Draw.centered(ctx, Draw.truncate(nom, w - 12), cx, y + h - 24, Draw.TEXT);
        }
        Draw.centered(ctx, "Glisse pour tourner", cx, y + h - 12, Draw.MUTED);
        return true;
    }

    /* Pas de DrawContext ici : cette methode lie une texture et la dessine
       avec GlStateManager et DrawableHelper. Trois familles portent une
       texture : cape 64x32 (le DOS, 10x16 a un pixel du coin), back 64x32 et
       hat 64x64 (planche entiere). Vrai si la piece a ete dessinee. */
    private boolean dessinerVignette(String id,
                                     int bx, int by, int bw, int bh) {
        if (id == null) return false;
        try {
            fr.evergreen.mods.CosmeticLibrary.Piece piece =
                fr.evergreen.mods.CosmeticLibrary.piece(id);
            if (piece == null || !piece.aTexture()) return false;

            net.minecraft.util.Identifier tex =
                fr.evergreen.mods.CosmeticLibrary.texture(id);
            if (tex == null) return false;

            final int su, sv, sw, sh, tw, th;
            if ("cape".equals(piece.slot)) {
                su = 1; sv = 1; sw = 10; sh = 16; tw = 64; th = 32;
            } else if ("hat".equals(piece.slot)) {
                su = 0; sv = 0; sw = 64; sh = 64; tw = 64; th = 64;
            } else {
                su = 0; sv = 0; sw = 64; sh = 32; tw = 64; th = 32;
            }

            float k = Math.min((float) bw / sw, (float) bh / sh);
            if (k <= 0f) return false;

            int dx = bx + Math.round((bw - sw * k) / 2f);
            int dy = by + Math.round((bh - sh * k) / 2f);

            com.mojang.blaze3d.platform.GlStateManager.color(1f, 1f, 1f, 1f);
            com.mojang.blaze3d.platform.GlStateManager.enableBlend();
            client.getTextureManager().bindTexture(tex);
            com.mojang.blaze3d.platform.GlStateManager.pushMatrix();
            com.mojang.blaze3d.platform.GlStateManager.translate((float) dx, (float) dy, 0f);
            com.mojang.blaze3d.platform.GlStateManager.scale(k, k, 1f);
            net.minecraft.client.gui.DrawableHelper.drawTexture(
                0, 0, (float) su, (float) sv, sw, sh, (float) tw, (float) th);
            com.mojang.blaze3d.platform.GlStateManager.popMatrix();
            return true;

        } catch (Throwable t) {
            /* Une texture illisible ne doit pas emporter l'ecran : la tuile
               prend ses initiales a la place. */
            return false;
        }
    }

    /**
     * Le joueur a plat, depuis l'ecran-titre : son skin (depose par le
     * launcher, voir SkinEverGreen) et la cape equipee DERRIERE lui. Jamais
     * « connecte-toi » a quelqu'un qui l'est : c'est le MONDE qui manque.
     */
    private void dessinerApercuAPlat(DrawContext ctx, int x, int y, int w, int h) {
        final int cx = x + w / 2;

        net.minecraft.util.Identifier cape = null;
        try {
            if (fr.evergreen.mods.CosmeticState.has("cape")) {
                cape = fr.evergreen.mods.CapeTexture.get();
            }
        } catch (Throwable ignore) {
            cape = null;   // pas de cape a montrer : le skin seul suffit
        }

        final int hautDessin = h - 30;
        boolean quelqueChose = false;
        try {
            /* Facteur ENTIER : un skin se lit au pixel. */
            int k = Math.min(6, Math.min((w - 16) / 16, (hautDessin - 10) / 32));
            if (k < 1) k = 1;

            final int sh = fr.evergreen.mods.SkinEverGreen.hauteurSilhouette(k);
            final int sy = y + Math.max(4, (hautDessin - sh) / 2);

            if (cape != null) {
                com.mojang.blaze3d.platform.GlStateManager.color(1f, 1f, 1f, 1f);
                com.mojang.blaze3d.platform.GlStateManager.enableBlend();
                client.getTextureManager().bindTexture(cape);
                com.mojang.blaze3d.platform.GlStateManager.pushMatrix();
                com.mojang.blaze3d.platform.GlStateManager.translate(
                    (float) (cx - 5 * k), (float) (sy + 7 * k), 0f);
                com.mojang.blaze3d.platform.GlStateManager.scale((float) k, (float) k, 1f);
                net.minecraft.client.gui.DrawableHelper.drawTexture(
                    0, 0, 1f, 1f, 10, 16, 64f, 32f);
                com.mojang.blaze3d.platform.GlStateManager.popMatrix();
                quelqueChose = true;
            }

            int larg = fr.evergreen.mods.SkinEverGreen.silhouette(cx - 8 * k, sy, k);
            if (larg > 0) quelqueChose = true;

        } catch (Throwable t) {
            Draw.centered(ctx, "apercu indisponible", cx, y + h / 2 - 4, Draw.MUTED);
            return;
        }

        if (!quelqueChose) {
            Draw.centered(ctx, "rien a montrer", cx, y + h / 2 - 8, Draw.MUTED);
            Draw.centered(ctx, "ni skin ni cape", cx, y + h / 2 + 2, Draw.MUTED);
        }

        String nom = "";
        try { nom = fr.evergreen.mods.SkinEverGreen.pseudo(); } catch (Throwable ignore) { nom = ""; }
        if (nom == null || nom.length() == 0) nom = fr.evergreen.mods.ModManager.pseudo();
        if (nom != null && nom.length() > 0) {
            Draw.centered(ctx, Draw.truncate(nom, w - 12), cx, y + h - 24, Draw.TEXT);
        }
        Draw.centered(ctx, "hors partie", cx, y + h - 12, Draw.MUTED);
    }

    /**
     * Acheter ou equiper, hors du fil de rendu : deux requetes bloquantes
     * dans un clic figeraient le jeu, et un gel se lit comme un plantage.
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
                /* Le launcher fait foi : on relit plutot que de deviner. */
                BoutiqueEverGreen.Etat e = BoutiqueEverGreen.etat();
                if (e != null) {
                    etat = e;
                    PortefeuilleEverGreen.noter(e.coins);
                }
                montrerNotice(p.possedee ? p.nom + " equipee." : p.nom + " achetee. Elle est dans ton casier.");
                enCours = false;
            }
        });
    }

    private void drawPied(DrawContext ctx, int mouseX, int mouseY) {
        if (notice != null) {
            if (System.currentTimeMillis() > noticeUntil) {
                notice = null;
            } else {
                int w = Draw.width(notice) + 20;
                int nx = width / 2 - w / 2;
                int ny = height - 30;
                Draw.roundRect(ctx, nx, ny - 5, w, 18, 3, Draw.alpha(0xFF000000, 200));
                Draw.centered(ctx, notice, width / 2, ny, Draw.TEXT);
            }
        }

        int bw = 96, bh = 20;
        int bx = width - PAD - bw;
        int by = height - 30;
        boolean survol = Draw.hover(mouseX, mouseY, bx, by, bw, bh);
        Draw.roundRect(ctx, bx, by, bw, bh, 3,
            survol ? Draw.alpha(Draw.SURFACE, 235) : Draw.alpha(0xFF141417, 220));
        Draw.outline(ctx, bx, by, bw, bh, survol ? Draw.ACCENT : Draw.alpha(Draw.LINE, 220));
        Draw.centered(ctx, "Retour", bx + bw / 2, by + 6, survol ? Draw.TEXT : Draw.TEXT2);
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

        /* Saisir l'apercu arme le glisser : le joueur tournera tant qu'on
           garde le bouton. L'apercu ne porte aucune zone cliquable, donc on
           continue quand meme la recherche de zone (il n'y en aura pas la). */
        if (Draw.hover(mouseX, mouseY, apX, apY, apW, apH)) {
            apercuGlisse = true;
            apercuDernierX = mouseX;
        }

        /* La derniere zone posee est dessinee par-dessus : elle gagne. */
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

    @Override
    protected void mouseDragged(int mouseXReel, int mouseYReel, int button, long t) {
        if (apercuGlisse && button == 0) {
            final float f = Echelle.facteur(this.width);
            final int mouseX = Echelle.virtuel(mouseXReel, f);
            apercuYaw = norme(apercuYaw + (mouseX - apercuDernierX) * 1.2f);
            apercuDernierX = mouseX;
        }
        super.mouseDragged(mouseXReel, mouseYReel, button, t);
    }

    @Override
    protected void mouseReleased(int mouseXReel, int mouseYReel, int button) {
        if (button == 0) apercuGlisse = false;
        super.mouseReleased(mouseXReel, mouseYReel, button);
    }

    /** Ramene un angle dans [0, 360). */
    private static float norme(float a) {
        a %= 360f;
        return a < 0 ? a + 360f : a;
    }

    @Override
    public void handleMouse() {
        super.handleMouse();
        defiler(Molette.crans());
    }

    public void defiler(int crans) {
        if (crans == 0 || etat == null) return;
        final int largeurReelle = this.width;
        final int hauteurReelle = this.height;
        final float f = Echelle.facteur(largeurReelle);
        this.width  = Echelle.virtuel(largeurReelle, f);
        this.height = Echelle.virtuel(hauteurReelle, f);
        try {
            /* Un cran = une rangee. */
            int cols = colonnes();
            offset -= crans * cols;
            if (offset < 0) offset = 0;
            int total = SectionsBoutique.cellules(visible(), cols).size();
            int max = Math.max(0, ((total - 1) / cols - rangees() + 1) * cols);
            if (offset > max) offset = max;
        } finally {
            this.width  = largeurReelle;
            this.height = hauteurReelle;
        }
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
