package fr.evergreen.mods.screen;

import fr.evergreen.mods.CoffreEverGreen;
import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.LauncherEverGreen;
import fr.evergreen.mods.ModManager;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.screen.ingame.InventoryScreen;
import net.minecraft.text.Text;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Le COFFRE du joueur, et le personnage qui porte ce qu il a choisi.
 *
 * ------------------------------------------------------------------------
 * Ce que cet ecran montre, et ce qu'il ne montre pas
 * ------------------------------------------------------------------------
 *
 * TOUT ce que le joueur possede, groupe par emplacement, celle qu'il porte
 * marquee.
 *
 * Cet ecran ne montrait que l'EQUIPE, et le justifiait ici meme : lister le
 * coffre « demanderait de transmettre tout le catalogue au jeu ». Il l'etait
 * deja. `catalogue.json` est ecrit a chaque lancement — dix-huit kilo-octets,
 * deux cent quatre-vingt-douze pieces — pour que le mod sache dessiner la
 * cape des AUTRES joueurs ; il ne manquait que la liste de celles qui
 * appartiennent a celui-ci.
 *
 * Un joueur avec dix-neuf pieces achetees en voyait donc UNE, celle qu'il
 * portait, sans que rien ne lui dise pourquoi.
 *
 * L'apercu, lui, est REEL : c'est le joueur lui-meme qui est dessine, avec
 * sa cape, ses ailes et son chapeau tels que les couches de rendu les
 * posent. Une illustration separee aurait pu mentir ; celle-ci ne peut pas,
 * puisqu'elle passe par exactement le meme chemin que le rendu en jeu.
 *
 * ------------------------------------------------------------------------
 * Acheter se fait dans le launcher
 * ------------------------------------------------------------------------
 *
 * Le bouton du bas l'ouvre a la boutique. Rejouer l'achat ici demanderait le
 * catalogue, le portefeuille, le barrage de licence et la confirmation —
 * c'est-a-dire une seconde boutique a maintenir, et ce serait celle-la qu'on
 * oublierait de corriger.
 */
public class EverGreenCosmetiquesScreen extends Screen {

    private static final int PAD = 24;
    private static final int ROW_H = 26;
    private static final int ROW_GAP = 3;

    /** Ce que le launcher nomme un emplacement, et ce que le joueur lit. */
    private static final Map<String, String> LIBELLES = Map.ofEntries(
        Map.entry("cape", "Cape"),
        Map.entry("back", "Ailes"),
        Map.entry("hat", "Chapeau"),
        Map.entry("nametag", "Etiquette"),
        Map.entry("aura", "Aura"),
        Map.entry("trail", "Trainee"),
        Map.entry("footstep", "Empreintes"),
        Map.entry("kill", "Effet d'elimination"),
        Map.entry("crosshair", "Viseur"),
        Map.entry("animation", "Animation"),
        Map.entry("background", "Fond de launcher"),
        Map.entry("emote", "Emote"),
        Map.entry("pet", "Compagnon"),
        Map.entry("head", "Halo"));

    private final Screen parent;
    private final List<Hotspot> hotspots = new ArrayList<>();

    private record Hotspot(int x, int y, int w, int h, Runnable action) {
    }

    /** Premiere ligne affichee. Le coffre depasse vite la hauteur d un ecran. */
    private int offset = 0;

    private String notice = null;
    private long noticeUntil = 0;

    public EverGreenCosmetiquesScreen(Screen parent) {
        super(Text.literal("Cosmetiques Oryven"));
        this.parent = parent;
    }

    @Override
    public boolean shouldPause() {
        return true;
    }

    /* ------------------------------------------------------------------ */

    /* Le facteur d'Echelle de l'image en cours, pour l'apercu d'entite. */
    private float facteurCourant = 1f;

    @Override
    public void render(DrawContext ctx, int mouseX, int mouseY, float delta) {
        final float f = Echelle.facteur(this.width);
        final int largeurReelle = this.width;
        final int hauteurReelle = this.height;
        facteurCourant = f;

        Echelle.entrer(ctx, f);
        this.width = Echelle.virtuel(largeurReelle, f);
        this.height = Echelle.virtuel(hauteurReelle, f);
        try {
            dessiner(ctx, Echelle.virtuel(mouseX, f), Echelle.virtuel(mouseY, f));
        } finally {
            this.width = largeurReelle;
            this.height = hauteurReelle;
            Echelle.sortir(ctx, f);
        }
    }

    private void dessiner(DrawContext ctx, int mouseX, int mouseY) {
        hotspots.clear();

        Draw.vGradient(ctx, 0, 0, width, height, Draw.BG, Draw.BG2);

        Draw.text(ctx, "COSMETIQUES", PAD, PAD, Draw.TEXT);
        Map<String, CosmeticState.Piece> equipes = CosmeticState.equipes();
        Draw.text(ctx, equipes.size() + " equipe(s)  ·  "
                       + CosmeticState.coins() + " Ory Coins",
                  PAD, PAD + 12, Draw.TEXT2);
        Draw.rect(ctx, PAD, PAD + 26, width - PAD * 2, 1, Draw.LINE);

        drawApercu(ctx, mouseX, mouseY);
        drawListe(ctx, equipes);
        drawPied(ctx, mouseX, mouseY);
    }

    /** La colonne de droite : le personnage, tel qu'il est en jeu. */
    private void drawApercu(DrawContext ctx, int mouseX, int mouseY) {
        final int largeur = 150;
        final int x = width - PAD - largeur;
        final int y = PAD + 40;
        final int hauteur = Math.min(220, height - y - 60);

        Draw.panel(ctx, x, y, largeur, hauteur, Draw.BG2, Draw.LINE);
        Draw.text(ctx, "APERCU", x + 10, y + 8, Draw.ACCENT_T);

        if (client == null || client.player == null) {
            /* Depuis le menu principal il n'y a pas de joueur a dessiner —
               le jeu ne construit l'entite qu'a l'entree en partie.
             *
             * L'ecran se contentait de l'annoncer : « Disponible en partie ».
             * C'etait exact, et inutile — c'est precisement hors partie qu'on
             * PREPARE son equipement, au calme. On compose donc le joueur a
             * plat, depuis le skin que le launcher depose a cote des capes,
             * avec la cape equipee derriere lui. Moins beau qu'un modele
             * tournant, et infiniment mieux qu'un cadre vide. */
            apercuAPlat(ctx, x, y, largeur, hauteur);
            return;
        }

        /* Le joueur REEL, avec ses couches de rendu — donc ses cosmetiques.
           Une illustration separee aurait pu mentir ; celle-ci passe par le
           meme chemin que l'affichage en jeu.

           La souris fait tourner le regard, comme dans l'inventaire : c'est
           le geste que tout joueur connait deja. */
        int cx = x + largeur / 2;
        int cy = y + hauteur - 18;
        int taille = Math.min(70, hauteur / 3);

        /* drawEntity pose un element a part (DrawContext.addEntity) qui
           IGNORE la matrice : ses coordonnees sont celles de l'ecran reel.
           Dans le repere agrandi d'Echelle, le personnage sortait donc de
           son cadre. On reconvertit tout — cadre, taille, souris. */
        final float f = facteurCourant;
        try {
            InventoryScreen.drawEntity(ctx,
                Math.round((x + 6) * f), Math.round((y + 20) * f),
                Math.round((x + largeur - 6) * f), Math.round(cy * f),
                Math.max(1, Math.round(taille * f)), 0.0625f,
                mouseX * f, mouseY * f, client.player);
        } catch (Throwable t) {
            /* Le rendu d'entite dans une interface touche a beaucoup de
               choses. S'il echoue, l'ecran doit rester lisible : la liste a
               gauche est l'essentiel, l'apercu le confort. */
            Draw.centered(ctx, "Apercu indisponible",
                          x + largeur / 2, y + hauteur / 2 - 4, Draw.MUTED);
        }
    }

    /**
     * L'apercu hors partie : le joueur a plat, sa cape derriere lui.
     *
     * Les memes pixels que le modele en trois dimensions — c'est la meme
     * planche de skin — mais poses a plat, ce qui ne demande ni entite ni
     * monde. On y reconnait son personnage, ce qui est tout ce qu'on vient
     * verifier avant de se connecter.
     */
    private void apercuAPlat(DrawContext ctx, int x, int y, int largeur, int hauteur) {
        final int cx = x + largeur / 2;
        final int hautDessin = hauteur - 32;

        net.minecraft.util.Identifier cape = null;
        try {
            if (fr.evergreen.mods.CosmeticState.has("cape")) {
                cape = fr.evergreen.mods.CapeTexture.get();
            }
        } catch (Throwable ignore) {
            /* Pas de cape : la silhouette seule fera l'affaire. */
        }

        boolean quelqueChose = false;
        try {
            /* Facteur ENTIER : un skin se lit au pixel, et un agrandissement
               fractionnaire melange les voisins. Borne a six pour qu'un grand
               ecran ne donne pas une silhouette qui deborde du cadre. */
            int k = Math.min(6, Math.min((largeur - 20) / 16, (hautDessin - 24) / 32));
            if (k < 1) k = 1;

            final int sh = fr.evergreen.mods.SkinEverGreen.hauteurSilhouette(k);
            final int sy = y + 20 + Math.max(0, (hautDessin - 20 - sh) / 2);

            /* La cape D'ABORD : elle tombe dans le dos, donc derriere. Dix
               pixels sur seize, a un du coin — la disposition d'une cape
               Minecraft, relevee sur les fichiers poses par le launcher. */
            if (cape != null) {
                ctx.drawTexturedQuad(cape,
                    cx - 5 * k, sy + 7 * k, cx + 5 * k, sy + 23 * k,
                    1f / 64f, 1f / 32f, 11f / 64f, 17f / 32f);
                quelqueChose = true;
            }

            if (fr.evergreen.mods.SkinEverGreen.silhouette(ctx, cx - 8 * k, sy, k) > 0) {
                quelqueChose = true;
            }
        } catch (Throwable t) {
            Draw.centered(ctx, "Apercu indisponible", cx, y + hauteur / 2 - 4, Draw.MUTED);
            return;
        }

        if (!quelqueChose) {
            Draw.centered(ctx, "Rien a montrer", cx, y + hauteur / 2 - 8, Draw.MUTED);
            Draw.centered(ctx, "ni skin ni cape", cx, y + hauteur / 2 + 2, Draw.MUTED);
        }

        String nom = "";
        try {
            nom = fr.evergreen.mods.SkinEverGreen.pseudo();
        } catch (Throwable ignore) {
            /* Le pseudo du launcher fera l'affaire. */
        }
        if (nom == null || nom.isEmpty()) nom = ModManager.pseudo();
        if (nom != null && !nom.isEmpty()) {
            Draw.centered(ctx, Draw.truncate(nom, largeur - 16),
                          cx, y + hauteur - 22, Draw.TEXT);
        }
        Draw.centered(ctx, "hors partie", cx, y + hauteur - 11, Draw.MUTED);
    }

    /**
     * La colonne de gauche : TOUT ce que le joueur possede.
     *
     * Elle ne montrait que l'equipe — une ligne par emplacement porte. Un
     * joueur avec dix-neuf pieces achetees en voyait une, et rien ne lui
     * disait pourquoi : ni « voici ton coffre », ni « voici seulement ce que
     * tu portes ». Le coffre vient maintenant de catalogue.json, que le
     * launcher ecrivait deja.
     *
     * Groupe par emplacement, parce qu'une liste plate de dix-neuf capes,
     * ailes et compagnons melanges ne se lit pas : on cherche « mes capes »,
     * pas « ma quatorzieme piece ».
     */
    private void drawListe(DrawContext ctx, Map<String, CosmeticState.Piece> equipes) {
        final int x = PAD;
        final int w = width - PAD * 2 - 170;
        final int bas = height - 52;

        Map<String, List<CoffreEverGreen.Piece>> coffre = CoffreEverGreen.parEmplacement();

        if (coffre.isEmpty()) {
            int y = PAD + 40;
            Draw.centered(ctx, "Ton coffre est vide.", x + w / 2, y + 30, Draw.MUTED);
            Draw.centered(ctx, "Les pieces achetees dans la boutique apparaissent ici.",
                          x + w / 2, y + 44, Draw.MUTED);
            return;
        }

        /* Les lignes a dessiner, mises a plat : un en-tete d'emplacement
           compte comme une ligne, chaque piece aussi. C'est ce qui permet de
           faire defiler sans couper un groupe en deux a l'ecran. */
        List<Object[]> lignes = new ArrayList<>();
        for (Map.Entry<String, List<CoffreEverGreen.Piece>> e : coffre.entrySet()) {
            lignes.add(new Object[] { "titre", e.getKey(), null });
            for (CoffreEverGreen.Piece p : e.getValue()) {
                lignes.add(new Object[] { "piece", e.getKey(), p });
            }
        }

        final int hauteurDispo = bas - (PAD + 40);
        final int visibles = Math.max(1, hauteurDispo / (ROW_H + ROW_GAP));

        int max = Math.max(0, lignes.size() - visibles);
        if (offset > max) offset = max;
        if (offset < 0) offset = 0;

        int y = PAD + 40;
        for (int i = offset; i < lignes.size() && i < offset + visibles; i++) {
            Object[] ligne = lignes.get(i);
            final String slot = (String) ligne[1];

            if ("titre".equals(ligne[0])) {
                String genre = LIBELLES.getOrDefault(slot, slot);
                int n = coffre.get(slot).size();
                /* Le genre, le compte, et OU ca se voit.
                   « CAPES · 18 » ne dit pas ce qu'on porte ; une carte de
                   boutique non plus, et c'est precisement la question qu'on
                   se pose devant trois cents pieces. */
                String ou = CoffreEverGreen.ouCaSeVoit(slot);
                Draw.text(ctx, genre.toUpperCase() + "  ·  " + n
                               + (ou.isEmpty() ? "" : "  ·  " + ou),
                          x, y + 8, Draw.ACCENT_T);

                /* Dit UNE FOIS par emplacement, pas sur chaque ligne : ce qui
                   n'est pas rendu ne l'est pas piece par piece, c'est la
                   categorie entiere qui ne se dessine pas. */
                if (!CoffreEverGreen.estRendu(slot)) {
                    String m = "pas rendu en jeu";
                    Draw.text(ctx, m, x + w - Draw.width(m), y + 8, Draw.MUTED);
                }
                Draw.rect(ctx, x, y + ROW_H - 4, w, 1, Draw.alpha(Draw.LINE, 120));
            } else {
                final CoffreEverGreen.Piece p = (CoffreEverGreen.Piece) ligne[2];
                final CosmeticState.Piece porte = equipes.get(slot);
                final boolean equipe = porte != null && p.id().equals(porte.id());

                Draw.roundRect(ctx, x, y, w, ROW_H, 2,
                    Draw.alpha(Draw.BG2, equipe ? 230 : 160));
                Draw.rect(ctx, x, y, 2, ROW_H, equipe ? Draw.ACCENT_T : Draw.LINE);

                /* La vignette d'abord : elle decide de la place qui reste au
                   nom. Une ligne qui ne porte que des mots obligeait a
                   equiper une piece pour savoir a quoi elle ressemble —
                   quatre-vingt-quatre capes, autant d'allers-retours. */
                final int vh = ROW_H - 6;
                final int vx = x + 8;
                final boolean vignette = dessinerVignette(ctx, p, vx, y + 3, vh);

                final int tx = vignette ? vx + vh + 8 : x + 10;
                String nom = p.nom() != null && !p.nom().isEmpty() ? p.nom() : p.id();
                Draw.text(ctx, Draw.truncate(nom, w - (tx - x) - 80), tx, y + 9,
                          equipe ? Draw.TEXT : Draw.TEXT2);

                if (equipe) {
                    String m = "EQUIPE";
                    Draw.text(ctx, m, x + w - 8 - Draw.width(m), y + 9, Draw.ACCENT_T);
                }
            }

            y += ROW_H + ROW_GAP;
        }

        /* Reperes de defilement : sans eux, rien ne distingue « fin du
           coffre » de « la liste s'arrete la ». */
        if (lignes.size() > visibles) {
            String pos = CoffreEverGreen.nombrePossedees() + " piece(s)  ·  "
                       + (offset + 1) + "-" + Math.min(lignes.size(), offset + visibles)
                       + " / " + lignes.size();
            Draw.text(ctx, pos, x, height - 44, Draw.MUTED);
        }
    }

    /**
     * La piece, en petit, lue dans sa texture. Vrai si elle a ete dessinee.
     *
     * Trois familles portent une texture, et pas la meme disposition — releve
     * sur les cent trente-cinq fichiers que le launcher pose :
     *
     *   cape  64x32  le DOS occupe dix pixels sur seize, a un du coin
     *   back  64x32  les ailes, planche entiere
     *   hat   64x64  le chapeau, planche entiere
     *
     * On decoupe donc le dos d'une cape, et on montre la planche des deux
     * autres. Decouper au hasard d'une disposition qu'on ne connait pas
     * donnerait un carre de couleur sans forme — pire qu'un cadre vide,
     * parce qu'on croirait voir la piece.
     *
     * Les neuf autres emplacements — particules, emotes, auras — n'ont pas de
     * texture du tout. La ligne reprend alors toute sa largeur pour le texte,
     * plutot que de reserver une place a rien.
     *
     * Portage de ce que l'arbre 1.8.9 fait depuis le 03/10. La difference est
     * dans l'API : `drawTexturedQuad` prend des coordonnees NORMALISEES, donc
     * la mise a l'echelle se fait en divisant les pixels par la taille de la
     * planche, sans toucher a la matrice.
     */
    private boolean dessinerVignette(DrawContext ctx, CoffreEverGreen.Piece p,
                                     int bx, int by, int cote) {
        if (p == null || !p.aTexture()) return false;
        try {
            net.minecraft.util.Identifier tex =
                fr.evergreen.mods.CosmeticTexture.duCatalogue(p.tex());
            if (tex == null) return false;

            final float su, sv, sw, sh, tw, th;
            if ("cape".equals(p.slot())) {
                su = 1f; sv = 1f; sw = 10f; sh = 16f; tw = 64f; th = 32f;
            } else if ("hat".equals(p.slot())) {
                su = 0f; sv = 0f; sw = 64f; sh = 64f; tw = 64f; th = 64f;
            } else {
                su = 0f; sv = 0f; sw = 64f; sh = 32f; tw = 64f; th = 32f;
            }

            /* Le plus petit des deux rapports : la piece tient entiere et
               garde ses proportions. Etiree, une cape ne ressemble plus a une
               cape. */
            float k = Math.min(cote / sw, cote / sh);
            int lw = Math.max(1, Math.round(sw * k));
            int lh = Math.max(1, Math.round(sh * k));
            int dx = bx + (cote - lw) / 2;
            int dy = by + (cote - lh) / 2;

            ctx.drawTexturedQuad(tex, dx, dy, dx + lw, dy + lh,
                                 su / tw, sv / th, (su + sw) / tw, (sv + sh) / th);
            return true;

        } catch (Throwable t) {
            /* Une texture illisible ne doit pas emporter l'ecran : la ligne
               se dessine sans vignette, comme avant. */
            return false;
        }
    }

    private void drawPied(DrawContext ctx, int mouseX, int mouseY) {
        final int by = height - 26;
        Draw.rect(ctx, PAD, by - 8, width - PAD * 2, 1, Draw.LINE);

        if (notice != null) {
            if (System.currentTimeMillis() > noticeUntil) {
                notice = null;
            } else {
                Draw.text(ctx, Draw.truncate(notice, width - PAD * 2 - 200),
                          PAD, by + 4, Draw.WARN);
            }
        }

        if (notice == null) {
            /* Acheter se fait dans le launcher : la boutique y a son
               catalogue, son portefeuille et son barrage de licence. */
            final int aw = 150;
            boolean sv = Draw.hover(mouseX, mouseY, PAD, by, aw, 16);
            Draw.roundRect(ctx, PAD, by, aw, 16, 2,
                sv ? Draw.alpha(Draw.SURFACE, 235) : Draw.alpha(Draw.BG2, 190));
            Draw.outline(ctx, PAD, by, aw, 16, sv ? Draw.WARN : Draw.LINE);
            Draw.centered(ctx, "OUVRIR LA BOUTIQUE", PAD + aw / 2, by + 4,
                          sv ? Draw.TEXT : Draw.TEXT2);
            hotspots.add(new Hotspot(PAD, by, aw, 16,
                () -> LauncherEverGreen.ouvrir("shop", this::showNotice)));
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

    /* Le coffre depasse la hauteur d un ecran des la dixieme piece : sans
       molette, tout ce qui suit serait inatteignable. */
    @Override
    public boolean mouseScrolled(double mx, double my, double h, double v) {
        offset -= (int) Math.signum(v);
        return true;
    }

    @Override
    public boolean mouseClicked(net.minecraft.client.gui.Click click, boolean doubleClic) {
        final float f = Echelle.facteur(this.width);
        final double mx = click.x() / f;
        final double my = click.y() / f;

        if (click.button() != 0) return super.mouseClicked(click, doubleClic);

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
    public boolean keyPressed(net.minecraft.client.input.KeyInput entree) {
        if (entree.getKeycode() == 256) {        // Echap
            this.client.setScreen(parent);
            return true;
        }
        return super.keyPressed(entree);
    }
}
