package fr.evergreen.mods.screen;

import fr.evergreen.mods.CoffreEverGreen;
import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.LauncherEverGreen;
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
        super(Text.literal("Cosmetiques EverGreen"));
        this.parent = parent;
    }

    @Override
    public boolean shouldPause() {
        return true;
    }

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
            this.width = largeurReelle;
            this.height = hauteurReelle;
            Echelle.sortir(ctx, f);
        }
    }

    private void dessiner(DrawContext ctx, int mouseX, int mouseY) {
        hotspots.clear();

        Draw.vGradient(ctx, 0, 0, width, height, Draw.BARK, Draw.NEEDLE);

        Draw.text(ctx, "COSMETIQUES", PAD, PAD, Draw.FROST);
        Map<String, CosmeticState.Piece> equipes = CosmeticState.equipes();
        Draw.text(ctx, equipes.size() + " equipe(s)  ·  "
                       + CosmeticState.coins() + " Ever Coins",
                  PAD, PAD + 12, Draw.HAZE);
        Draw.rect(ctx, PAD, PAD + 26, width - PAD * 2, 1, Draw.RULE);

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

        Draw.panel(ctx, x, y, largeur, hauteur, Draw.NEEDLE, Draw.RULE);
        Draw.text(ctx, "APERCU", x + 10, y + 8, Draw.LICHEN);

        if (client == null || client.player == null) {
            /* Depuis le menu principal il n'y a pas de joueur a dessiner.
               Le dire vaut mieux qu'un cadre vide qu'on prendrait pour un
               defaut d'affichage. */
            Draw.centered(ctx, "Disponible en partie",
                          x + largeur / 2, y + hauteur / 2 - 4, Draw.MUTE);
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

        try {
            InventoryScreen.drawEntity(ctx, x + 6, y + 20, x + largeur - 6, cy,
                taille, 0.0625f,
                mouseX, mouseY, client.player);
        } catch (Throwable t) {
            /* Le rendu d'entite dans une interface touche a beaucoup de
               choses. S'il echoue, l'ecran doit rester lisible : la liste a
               gauche est l'essentiel, l'apercu le confort. */
            Draw.centered(ctx, "Apercu indisponible",
                          x + largeur / 2, y + hauteur / 2 - 4, Draw.MUTE);
        }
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
            Draw.centered(ctx, "Ton coffre est vide.", x + w / 2, y + 30, Draw.MUTE);
            Draw.centered(ctx, "Les pieces achetees dans la boutique apparaissent ici.",
                          x + w / 2, y + 44, Draw.MUTE);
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
                Draw.text(ctx, genre.toUpperCase() + "  ·  " + n, x, y + 8, Draw.LICHEN);

                /* Dit UNE FOIS par emplacement, pas sur chaque ligne : ce qui
                   n'est pas rendu ne l'est pas piece par piece, c'est la
                   categorie entiere qui ne se dessine pas. */
                if (!CoffreEverGreen.estRendu(slot)) {
                    String m = "pas rendu en jeu";
                    Draw.text(ctx, m, x + w - Draw.width(m), y + 8, Draw.MUTE);
                }
                Draw.rect(ctx, x, y + ROW_H - 4, w, 1, Draw.alpha(Draw.RULE, 120));
            } else {
                final CoffreEverGreen.Piece p = (CoffreEverGreen.Piece) ligne[2];
                final CosmeticState.Piece porte = equipes.get(slot);
                final boolean equipe = porte != null && p.id().equals(porte.id());

                Draw.roundRect(ctx, x, y, w, ROW_H, 2,
                    Draw.alpha(Draw.NEEDLE, equipe ? 230 : 160));
                Draw.rect(ctx, x, y, 2, ROW_H, equipe ? Draw.LICHEN : Draw.RULE);

                String nom = p.nom() != null && !p.nom().isEmpty() ? p.nom() : p.id();
                Draw.text(ctx, Draw.truncate(nom, w - 90), x + 10, y + 9,
                          equipe ? Draw.FROST : Draw.HAZE);

                if (equipe) {
                    String m = "EQUIPE";
                    Draw.text(ctx, m, x + w - 8 - Draw.width(m), y + 9, Draw.LICHEN);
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
            Draw.text(ctx, pos, x, height - 44, Draw.MUTE);
        }
    }

    private void drawPied(DrawContext ctx, int mouseX, int mouseY) {
        final int by = height - 26;
        Draw.rect(ctx, PAD, by - 8, width - PAD * 2, 1, Draw.RULE);

        if (notice != null) {
            if (System.currentTimeMillis() > noticeUntil) {
                notice = null;
            } else {
                Draw.text(ctx, Draw.truncate(notice, width - PAD * 2 - 200),
                          PAD, by + 4, Draw.EMBER);
            }
        }

        if (notice == null) {
            /* Acheter se fait dans le launcher : la boutique y a son
               catalogue, son portefeuille et son barrage de licence. */
            final int aw = 150;
            boolean sv = Draw.hover(mouseX, mouseY, PAD, by, aw, 16);
            Draw.roundRect(ctx, PAD, by, aw, 16, 2,
                sv ? Draw.alpha(Draw.MOSS, 235) : Draw.alpha(Draw.NEEDLE, 190));
            Draw.outline(ctx, PAD, by, aw, 16, sv ? Draw.EMBER : Draw.RULE);
            Draw.centered(ctx, "OUVRIR LA BOUTIQUE", PAD + aw / 2, by + 4,
                          sv ? Draw.FROST : Draw.HAZE);
            hotspots.add(new Hotspot(PAD, by, aw, 16,
                () -> LauncherEverGreen.ouvrir("shop", this::showNotice)));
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
