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
    private static final int ROW_H   = 24;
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

        Draw.rect(ctx, PAD, PAD + 26, width - PAD * 2, 1, Draw.RULE);
    }

    /** Ordonnee de la premiere ligne. */
    private int listeY() {
        return PAD + 34;
    }

    /** Nombre de lignes qui tiennent a l'ecran. */
    private int visibles() {
        int dispo = height - listeY() - 34;   // 34 : la place du pied
        return Math.max(1, dispo / (ROW_H + ROW_GAP));
    }

    private void drawListe(DrawContext ctx, int mouseX, int mouseY) {
        final List<String> ids = ModManager.modsConnus();
        final int n = visibles();

        /* Bornage a chaque rendu, pas seulement au defilement : la fenetre
           peut etre redimensionnee, et un offset calcule pour une hauteur
           qui n'existe plus laisserait une liste vide sous les yeux du
           joueur. */
        int max = Math.max(0, ids.size() - n);
        if (offset > max) offset = max;
        if (offset < 0) offset = 0;

        int y = listeY();
        for (int i = offset; i < ids.size() && i < offset + n; i++) {
            drawLigne(ctx, ids.get(i), y, mouseX, mouseY);
            y += ROW_H + ROW_GAP;
        }

        /* Reperes de defilement. Sans eux, rien ne distingue « fin de la
           liste » de « la liste s'arrete la ». */
        if (ids.size() > n) {
            String pos = (offset + 1) + "-" + Math.min(ids.size(), offset + n)
                       + " / " + ids.size();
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

        /* Liseré d'etat a gauche : la couleur d'une ligne entiere se lit de
           loin, la seule pastille a droite demande de chercher. */
        Draw.rect(ctx, x, y, 2, ROW_H, actif ? Draw.LICHEN : Draw.RULE);

        String nom = Draw.truncate(ModManager.nomMod(id), w - PILL_W - 24);
        Draw.text(ctx, nom, x + 10, y + (ROW_H - 8) / 2,
                  actif ? Draw.FROST : Draw.HAZE);

        int px = x + w - PILL_W - 6;
        int py = y + (ROW_H - PILL_H) / 2;

        if (!reglable) {
            /* Deux raisons distinctes de ne pas etre reglable, et les
               confondre laisserait le joueur croire que « Replay » est
               toujours actif alors qu'il ne fait rien du tout. */
            boolean sansEffet = ModManager.indisponible(id);
            Draw.roundRect(ctx, px, py, PILL_W, PILL_H, 2, Draw.alpha(Draw.RULE, 90));
            Draw.centered(ctx, sansEffet ? "INDISPONIBLE" : "TOUJOURS",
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
        hotspots.add(new Hotspot(x, y, w, ROW_H, new Runnable() {
            public void run() { basculer(id); }
        }, id));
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

    /** Molette : defilement de la liste. */
    public void defiler(int crans) {
        if (crans == 0) return;
        offset -= crans;
        if (offset < 0) offset = 0;
        int max = Math.max(0, ModManager.modsConnus().size() - visibles());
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
            this.client.setScreen(parent);
            return;
        }
        super.keyPressed(caractere, touche);
    }
}
