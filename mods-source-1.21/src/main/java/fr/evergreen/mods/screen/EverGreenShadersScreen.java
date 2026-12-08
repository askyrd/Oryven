package fr.evergreen.mods.screen;

import fr.evergreen.mods.ShadersEverGreen;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.text.Text;

import java.util.ArrayList;
import java.util.List;

/**
 * Choix du pack de shaders, depuis le jeu.
 *
 * ------------------------------------------------------------------------
 * Ce que cet ecran promet, et ce qu'il ne promet pas
 * ------------------------------------------------------------------------
 *
 * Il ECRIT le choix ; il ne l'applique pas. Le mod de shaders lit sa
 * configuration au demarrage du jeu, donc le pack choisi ici prend effet au
 * prochain lancement. L'ecran l'affiche en toutes lettres, en permanence.
 *
 * C'est le point sur lequel un ecran malhonnete ferait perdre le plus de
 * temps : sans cette phrase, un joueur qui ne voit rien changer conclut que
 * son clic n'a pas marche, et recommence.
 *
 * ------------------------------------------------------------------------
 * Pourquoi la liste peut etre vide
 * ------------------------------------------------------------------------
 *
 * Trois cas differents, qu'on distingue au lieu de tous les montrer comme
 * une liste vide : le launcher ne repond pas, aucun mod de shaders n'est
 * installe, ou le dossier de packs est vide. Chacun appelle une action
 * differente de la part du joueur, et les confondre le laisserait chercher
 * au mauvais endroit.
 *
 * ------------------------------------------------------------------------
 * Porte depuis la 1.8.9
 * ------------------------------------------------------------------------
 *
 * Meme decoupage, memes messages, meme ordre — « Aucun » en tete, parce
 * qu'eteindre les shaders est un choix a part entiere et non l'absence de
 * choix. Seule l'API de rendu change.
 */
public class EverGreenShadersScreen extends Screen {

    private static final int PAD = 24;
    private static final int ROW_H = 22;
    private static final int ROW_GAP = 3;

    private final Screen parent;
    private final List<Hotspot> hotspots = new ArrayList<>();

    private record Hotspot(int x, int y, int w, int h, Runnable action) {
    }

    /* Volatile : ecrits par le fil des shaders, lus par le fil de rendu.
       Sans cela, le rendu pourrait continuer de voir l'ancienne valeur — une
       liste qui ne se rafraichit jamais, sans raison visible. */
    private volatile ShadersEverGreen.Etat etat = null;
    private volatile boolean chargement = true;

    private int offset = 0;

    private String notice = null;
    private long noticeJusqua = 0;

    public EverGreenShadersScreen(Screen parent) {
        super(Text.literal("Shaders Oryven"));
        this.parent = parent;
    }

    @Override
    public boolean shouldPause() {
        return true;
    }

    @Override
    protected void init() {
        recharger();
    }

    private void recharger() {
        chargement = true;
        ShadersEverGreen.etat((e) -> {
            etat = e;
            chargement = false;
        });
    }

    private void montrer(String texte) {
        notice = texte;
        noticeJusqua = System.currentTimeMillis() + 4000;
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
            this.width = largeurReelle;
            this.height = hauteurReelle;
            Echelle.sortir(ctx, f);
        }
    }

    private void dessiner(DrawContext ctx, int mouseX, int mouseY) {
        hotspots.clear();

        /* La video de fond des menus, voilee : la page reste lisible. */
        FondMenu.dessiner(ctx, width, height, 170);
        drawEntete(ctx);
        drawCorps(ctx, mouseX, mouseY);
        drawPied(ctx, mouseX, mouseY);
    }

    private void drawEntete(DrawContext ctx) {
        Draw.text(ctx, "SHADERS", PAD, PAD, Draw.TEXT);

        final ShadersEverGreen.Etat e = etat;
        String sous;
        if (chargement) {
            sous = "Chargement…";
        } else if (e == null) {
            sous = "Launcher injoignable.";
        } else if (e.actif() == null) {
            sous = "Shaders eteints";
        } else {
            sous = "Actif : " + e.actif();
        }
        Draw.text(ctx, sous, PAD, PAD + 12, Draw.TEXT2);

        /* La phrase qui evite de reclicquer dix fois. En permanence, pas
           seulement apres un choix. */
        Draw.text(ctx, "Le choix prend effet au prochain lancement du jeu.",
                  PAD, PAD + 24, Draw.MUTED);
        Draw.rect(ctx, PAD, PAD + 38, width - PAD * 2, 1, Draw.LINE);
    }

    private int listeY() {
        return PAD + 48;
    }

    private int lignesVisibles() {
        int dispo = height - listeY() - 44;
        return Math.max(1, dispo / (ROW_H + ROW_GAP));
    }

    private void drawCorps(DrawContext ctx, int mouseX, int mouseY) {
        final ShadersEverGreen.Etat e = etat;

        if (chargement) {
            Draw.text(ctx, "Lecture des packs…", PAD, listeY() + 8, Draw.MUTED);
            return;
        }

        /* Les trois cas, separes. Chacun dit ce qu'il y a A FAIRE. */
        if (e == null) {
            Draw.text(ctx, "Launcher injoignable — impossible de lire tes packs.",
                      PAD, listeY() + 8, Draw.MUTED);
            Draw.text(ctx, "Lance le jeu depuis Oryven pour y acceder.",
                      PAD, listeY() + 20, Draw.MUTED);
            return;
        }
        if (!e.installe()) {
            Draw.text(ctx, "Aucun mod de shaders detecte dans ce profil.",
                      PAD, listeY() + 8, Draw.MUTED);
            Draw.text(ctx, "Active Iris dans l'onglet Mods du launcher.",
                      PAD, listeY() + 20, Draw.MUTED);
            return;
        }
        if (e.packs().isEmpty()) {
            Draw.text(ctx, "Aucun pack installe.", PAD, listeY() + 8, Draw.MUTED);
            Draw.text(ctx, "Depose tes .zip dans le dossier shaderpacks du profil.",
                      PAD, listeY() + 20, Draw.MUTED);
            return;
        }

        /* « Aucun » en tete : eteindre les shaders est un choix a part
           entiere, pas l'absence de choix. Le mettre en fin de liste le
           rendrait introuvable quand les packs sont nombreux. */
        final List<String> lignes = new ArrayList<>();
        lignes.add(null);
        lignes.addAll(e.packs());

        final int max = lignesVisibles();
        if (offset > Math.max(0, lignes.size() - max)) {
            offset = Math.max(0, lignes.size() - max);
        }
        if (offset < 0) offset = 0;

        int y = listeY();
        for (int i = offset; i < lignes.size() && i < offset + max; i++) {
            final String pack = lignes.get(i);
            drawLigne(ctx, pack, pack == null ? "Aucun (shaders eteints)" : pack,
                      y, mouseX, mouseY, e);
            y += ROW_H + ROW_GAP;
        }

        if (lignes.size() > max) {
            Draw.text(ctx, (offset + 1) + "–" + Math.min(lignes.size(), offset + max)
                      + " sur " + lignes.size() + "  ·  molette", PAD, y + 4, Draw.MUTED);
        }
    }

    private void drawLigne(DrawContext ctx, String pack, String libelle, int y,
                           int mouseX, int mouseY, ShadersEverGreen.Etat e) {
        final int largeur = width - PAD * 2;
        final boolean actif = java.util.Objects.equals(pack, e.actif());
        final boolean survol = Draw.hover(mouseX, mouseY, PAD, y, largeur, ROW_H);

        Draw.roundRect(ctx, PAD, y, largeur, ROW_H, 2,
            actif ? Draw.alpha(Draw.SURFACE, 210)
                  : Draw.alpha(Draw.BG, survol ? 210 : 160));
        Draw.outline(ctx, PAD, y, largeur, ROW_H,
            actif ? Draw.ACCENT_T : (survol ? Draw.TEXT2 : Draw.LINE));

        Draw.text(ctx, Draw.truncate(libelle, largeur - 70), PAD + 8, y + 7,
                  actif ? Draw.TEXT : Draw.TEXT2);
        if (actif) Draw.text(ctx, "ACTIF", PAD + largeur - 44, y + 7, Draw.ACCENT_T);

        hotspots.add(new Hotspot(PAD, y, largeur, ROW_H, () -> choisir(pack, libelle)));
    }

    private void choisir(String pack, String libelle) {
        montrer("Enregistrement…");
        ShadersEverGreen.choisir(pack, (err) -> {
            if (err != null) {
                montrer(err);
                return;
            }
            montrer(pack == null
                ? "Shaders eteints au prochain lancement."
                : libelle + " au prochain lancement.");
            recharger();
        });
    }

    private void drawPied(DrawContext ctx, int mouseX, int mouseY) {
        final int by = height - PAD - 16;

        if (notice != null && System.currentTimeMillis() < noticeJusqua) {
            Draw.text(ctx, Draw.truncate(notice, width - PAD * 2 - 180), PAD, by + 4, Draw.TEXT2);
        }

        final int rw = 86;
        final int rx = width - PAD - rw * 2 - 8;
        boolean survolR = Draw.hover(mouseX, mouseY, rx, by, rw, 16);
        Draw.roundRect(ctx, rx, by, rw, 16, 2,
            survolR ? Draw.alpha(Draw.BG2, 235) : Draw.alpha(Draw.BG, 190));
        Draw.outline(ctx, rx, by, rw, 16, survolR ? Draw.TEXT2 : Draw.LINE);
        Draw.centered(ctx, "RECHARGER", rx + rw / 2, by + 4, Draw.TEXT2);
        hotspots.add(new Hotspot(rx, by, rw, 16, this::recharger));

        final int bx = width - PAD - rw;
        boolean survol = Draw.hover(mouseX, mouseY, bx, by, rw, 16);
        Draw.roundRect(ctx, bx, by, rw, 16, 2,
            survol ? Draw.alpha(Draw.BG2, 235) : Draw.alpha(Draw.BG, 190));
        Draw.outline(ctx, bx, by, rw, 16, survol ? Draw.TEXT2 : Draw.LINE);
        Draw.centered(ctx, "RETOUR", bx + rw / 2, by + 4, Draw.TEXT);
        hotspots.add(new Hotspot(bx, by, rw, 16, () -> this.client.setScreen(parent)));
    }

    /* ------------------------------------------------------------------ */
    /* Entrees                                                             */
    /* ------------------------------------------------------------------ */

    /* La 1.21.11 passe un objet `Click`. La signature vient d'un ecran de cet
       arbre qui compile, pas d'une supposition : une methode qui ne redefinit
       rien ne leve aucune erreur, elle n'est simplement jamais appelee, et
       l'ecran resterait muet au clic. */
    @Override
    public boolean mouseClicked(net.minecraft.client.gui.Click click, boolean doubleClic) {
        if (click.button() != 0) return super.mouseClicked(click, doubleClic);

        final float f = Echelle.facteur(this.width);
        final int mx = (int) (click.x() / f);
        final int my = (int) (click.y() / f);

        for (int i = hotspots.size() - 1; i >= 0; i--) {
            Hotspot h = hotspots.get(i);
            if (mx >= h.x() && mx < h.x() + h.w() && my >= h.y() && my < h.y() + h.h()) {
                h.action().run();
                return true;
            }
        }
        return super.mouseClicked(click, doubleClic);
    }

    @Override
    public boolean mouseScrolled(double mx, double my, double horizontal, double vertical) {
        if (vertical != 0) {
            offset -= (int) Math.signum(vertical);
            if (offset < 0) offset = 0;
            return true;
        }
        return false;
    }

    /* Echap passe par close(), qui par defaut ferme TOUT et rend la partie.
       On revient au menu d'ou l'on vient, comme le bouton Retour. */
    @Override
    public void close() {
        if (this.client != null) this.client.setScreen(parent);
    }
}
