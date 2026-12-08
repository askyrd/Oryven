package fr.evergreen.mods.screen;

import fr.evergreen.mods.Fond;
import fr.evergreen.mods.ShadersEverGreen;
import fr.evergreen.mods.DossiersEverGreen;
import fr.evergreen.mods.compat.DrawContext;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.util.Window;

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
 * differente de la part du joueur.
 */
public class EverGreenShadersScreen extends Screen {

    private static final int PAD    = 24;
    private static final int ROW_H  = 24;
    private static final int ROW_GAP = 3;

    private final Screen parent;

    private final List<Hotspot> hotspots = new ArrayList<Hotspot>();

    /** Etat lu au launcher. null tant qu'il n'a pas repondu. */
    private volatile ShadersEverGreen.Etat etat;
    private volatile boolean enCours = false;

    private int offset = 0;

    /* Volatiles : les taches de fond y publient leur resultat. */
    private volatile String notice = null;
    private volatile long noticeUntil = 0;

    private static final class Hotspot {
        final int x, y, w, h;
        final Runnable action;

        Hotspot(int x, int y, int w, int h, Runnable action) {
            this.x = x; this.y = y; this.w = w; this.h = h; this.action = action;
        }
    }

    public EverGreenShadersScreen(Screen parent) {
        this.parent = parent;
    }

    /** Meme raison que l'ecran boutique : pas de requete dans le clic qui
        ouvre l'ecran. */
    @Override
    public void init() {
        super.init();
        if (etat == null && !enCours) recharger();
    }

    private void recharger() {
        enCours = true;
        Fond.executer("shaders", new Runnable() {
            public void run() {
                ShadersEverGreen.Etat e = ShadersEverGreen.etat();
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
            dessiner(Echelle.virtuel(mouseX, f), Echelle.virtuel(mouseY, f));
        } finally {
            this.width  = largeurReelle;
            this.height = hauteurReelle;
            Echelle.sortir(f);
        }
    }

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

        /* La video de fond des menus, voilee : la page reste lisible. */
        FondMenu.dessiner(ctx, width, height, 170);

        Draw.text(ctx, "SHADERS", PAD, 24, Draw.TEXT);
        Draw.text(ctx, "Le pack choisi s'applique au prochain lancement du jeu.",
                  PAD, 42, Draw.WARN);
        Draw.rect(ctx, PAD, 58, width - PAD * 2, 1, Draw.LINE);

        drawListe(ctx, mouseX, mouseY);
        drawPied(ctx, mouseX, mouseY);
    }

    private int listeY() {
        return 72;
    }

    private int visibles() {
        int dispo = height - listeY() - 52;
        if (dispo <= 0) return 0;
        return Math.max(1, dispo / (ROW_H + ROW_GAP));
    }

    private void drawListe(DrawContext ctx, int mouseX, int mouseY) {
        if (etat == null) {
            Draw.centered(ctx, "Launcher injoignable — impossible de lire tes packs.",
                          width / 2, height / 2 - 4, Draw.MUTED);
            return;
        }
        if (!etat.installe) {
            Draw.centered(ctx, "Aucun mod de shaders detecte dans ce profil.",
                          width / 2, height / 2 - 12, Draw.MUTED);
            Draw.centered(ctx, "Installe-le depuis le launcher, onglet Shaders.",
                          width / 2, height / 2 + 4, Draw.MUTED);
            return;
        }
        if (etat.packs.isEmpty()) {
            Draw.centered(ctx, "Aucun pack installe.", width / 2, height / 2 - 12, Draw.MUTED);
            Draw.centered(ctx, "Depose tes packs depuis le launcher, onglet Shaders.",
                          width / 2, height / 2 + 4, Draw.MUTED);
            return;
        }

        /* « Aucun » en tete : eteindre les shaders est un choix a part
           entiere, il doit se cliquer comme les autres et non se deviner. */
        int n = visibles();
        int max = Math.max(0, etat.packs.size() + 1 - n);
        if (offset > max) offset = max;
        if (offset < 0) offset = 0;

        int y = listeY();
        int index = 0;

        if (offset == 0) {
            drawLigne(ctx, null, "Aucun (shaders eteints)", y, mouseX, mouseY);
            y += ROW_H + ROW_GAP;
            index = 1;
        }

        for (int i = Math.max(0, offset - 1);
             i < etat.packs.size() && index < n; i++, index++) {
            String pack = etat.packs.get(i);
            drawLigne(ctx, pack, pack, y, mouseX, mouseY);
            y += ROW_H + ROW_GAP;
        }

        if (offset > 0) Draw.centered(ctx, "▲", width / 2, listeY() - 12, Draw.MUTED);
        if (offset < max) Draw.centered(ctx, "▼", width / 2, height - 46, Draw.MUTED);
    }

    private void drawLigne(DrawContext ctx, final String pack, String libelle,
                           int y, int mouseX, int mouseY) {
        int x = PAD;
        int w = width - PAD * 2;

        boolean actif  = (pack == null && etat.actif == null)
                      || (pack != null && pack.equals(etat.actif));
        boolean survol = Draw.hover(mouseX, mouseY, x, y, w, ROW_H);

        Draw.roundRect(ctx, x, y, w, ROW_H, 2,
            actif ? Draw.alpha(Draw.SURFACE, 225)
                  : (survol ? Draw.alpha(Draw.SURFACE, 180) : Draw.alpha(Draw.BG2, 200)));
        Draw.outline(ctx, x, y, w, ROW_H, actif ? Draw.ACCENT_T : Draw.LINE);
        Draw.rect(ctx, x, y, 2, ROW_H, actif ? Draw.ACCENT_T : Draw.LINE);

        Draw.text(ctx, Draw.truncate(libelle, w - 100), x + 10, y + (ROW_H - 8) / 2,
                  actif || survol ? Draw.TEXT : Draw.TEXT2);

        if (actif) {
            Draw.text(ctx, "ACTIF", x + w - 42, y + (ROW_H - 8) / 2, Draw.ACCENT_T);
        }

        hotspots.add(new Hotspot(x, y, w, ROW_H, new Runnable() {
            public void run() { choisir(pack); }
        }));
    }

    /**
     * Choisir un pack, hors du fil de rendu.
     *
     * Appelee depuis mouseClicked(). Elle enchainait deux requetes
     * bloquantes : un clic pouvait figer le jeu le temps de deux delais
     * d'attente si le launcher ne repondait pas.
     */
    private void choisir(final String pack) {
        if (enCours) return;
        enCours = true;
        montrerNotice("Application...");

        Fond.executer("shaders-choix", new Runnable() {
            public void run() {
                String erreur = ShadersEverGreen.choisir(pack);
                if (erreur != null) {
                    montrerNotice(erreur);
                    enCours = false;
                    return;
                }
                /* On relit plutot que de supposer : c'est le launcher qui
                   fait foi, et relire rattrape ce qui aurait change a
                   cote. */
                etat = ShadersEverGreen.etat();
                montrerNotice(pack == null
                    ? "Shaders eteints au prochain lancement."
                    : pack + " sera actif au prochain lancement.");
                enCours = false;
            }
        });
    }

    private void drawPied(DrawContext ctx, int mouseX, int mouseY) {
        if (notice != null) {
            if (System.currentTimeMillis() > noticeUntil) notice = null;
            else Draw.centered(ctx, notice, width / 2, height - 44, Draw.WARN);
        }

        final MinecraftClient mc = this.client;
        int bw = 120, bh = 22;
        int bx = width - PAD - bw;
        int by = height - 30 - bh;

        /* « Ouvrir le dossier », juste au-dessus de Retour.
         *
         * Cet ecran ne sait qu'ACTIVER un pack deja present. Sans porte vers
         * le dossier, en ajouter un obligeait a quitter la partie, retrouver
         * le dossier a la main, puis relancer. La liste au-dessus annonce
         * d'ailleurs « aucun pack » sans dire ou les mettre.
         *
         * Ce qui part au launcher est le MOT « shaders », jamais un chemin :
         * lui seul sait ou vit ce dossier, et accepter un chemin ferait de
         * cette route un moyen d'ouvrir n'importe quoi sur la machine. */
        int dy = by - bh - 6;
        int dw = 190;
        int dx = width - PAD - dw;
        boolean survolD = Draw.hover(mouseX, mouseY, dx, dy, dw, bh);
        Draw.roundRect(ctx, dx, dy, dw, bh, 3,
            survolD ? Draw.alpha(Draw.SURFACE, 225) : Draw.alpha(Draw.BG2, 210));
        Draw.outline(ctx, dx, dy, dw, bh, survolD ? Draw.ACCENT : Draw.LINE);
        Draw.centered(ctx, "Ouvrir le dossier Shaders", dx + dw / 2, dy + (bh - 8) / 2,
                      survolD ? Draw.TEXT : Draw.TEXT2);
        hotspots.add(new Hotspot(dx, dy, dw, bh, new Runnable() {
            public void run() {
                /* En tache de fond, comme les captures de l'ecran principal :
                   launcher ferme, la requete attendait son delai sur le fil
                   de rendu et le jeu se figeait. */
                montrerNotice("Ouverture du dossier...");
                Fond.executer("shaders-dossier", new Runnable() { public void run() {
                    String erreur = DossiersEverGreen.ouvrir(DossiersEverGreen.SHADERS);
                    montrerNotice(erreur != null ? erreur
                        : "Dossier ouvert. Depose un pack, puis reviens ici.");
                } });
            }
        }));

        boolean survol = Draw.hover(mouseX, mouseY, bx, by, bw, bh);
        Draw.roundRect(ctx, bx, by, bw, bh, 3,
            survol ? Draw.alpha(Draw.SURFACE, 225) : Draw.alpha(Draw.BG2, 210));
        Draw.outline(ctx, bx, by, bw, bh, survol ? Draw.ACCENT : Draw.LINE);
        Draw.centered(ctx, "Retour", bx + bw / 2, by + (bh - 8) / 2,
                      survol ? Draw.TEXT : Draw.TEXT2);
        hotspots.add(new Hotspot(bx, by, bw, bh, new Runnable() {
            public void run() { mc.setScreen(parent); }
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

    /** Molette : la liste des packs defile. */
    @Override
    public void handleMouse() {
        super.handleMouse();
        defiler(Molette.crans());
    }

    public void defiler(int crans) {
        if (crans == 0 || etat == null) return;
        offset -= crans;
        if (offset < 0) offset = 0;
        int max = Math.max(0, etat.packs.size() + 1 - visibles());
        if (offset > max) offset = max;
    }

    /**
     * Echap revient au menu EverGreen, jamais a l'ecran nul — voir
     * EverGreenScreen.keyPressed pour la raison.
     */
    @Override
    protected void keyPressed(char caractere, int touche) {
        if (touche == 1) {
            this.client.setScreen(parent);
            return;
        }
        super.keyPressed(caractere, touche);
    }
}
