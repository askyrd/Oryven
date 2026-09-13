package fr.evergreen.mods.screen;

import fr.evergreen.mods.AmisEverGreen;
import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.Fond;
import fr.evergreen.mods.compat.DrawContext;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.util.Window;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Liste d'amis, consultable EN JEU.
 *
 * ------------------------------------------------------------------------
 * Ce qu'elle fait, et ce qu'elle ne fait pas
 * ------------------------------------------------------------------------
 *
 * Elle MONTRE : qui sont mes amis, lesquels sont en ligne, combien de
 * demandes m'attendent. C'est ce qu'on veut savoir en pleine partie —
 * « est-ce que quelqu'un est connecte ? ».
 *
 * Elle n'AGIT pas : ni ajout, ni acceptation, ni suppression. Ces trois-la
 * restent dans le launcher, et c'est un choix, pas un oubli.
 *
 * Agir demanderait de faire transiter par l'API locale les identifiants
 * d'amitie ET le pouvoir de les modifier. Or ce que le jeton local protege
 * reellement, c'est ce qui ne peut pas lire un fichier du disque (voir le
 * bloc « Jeton de l'API locale » dans main.js) — il ne protege pas d'un
 * programme local. Elargir cette surface pour eviter un aller-retour vers
 * le launcher, sur une action qu'on fait trois fois par mois, serait un
 * mauvais echange. Consulter, en revanche, ne coute rien a personne : la
 * reponse ne porte qu'un pseudo et un UUID.
 *
 * ------------------------------------------------------------------------
 * Deux sources, a dessein
 * ------------------------------------------------------------------------
 *
 * La liste vient du launcher (elle demande le jeton Minecraft, que le mod
 * n'a pas). La presence vient du relais partage, que le mod interroge deja
 * pour le badge du TAB. Savoir QUI sont mes amis demande mon identite ;
 * savoir qui est en ligne n'est qu'une consultation.
 *
 * Si la seconde echoue, la premiere s'affiche quand meme, tout le monde
 * hors ligne — une liste sans pastilles vaut mieux qu'un ecran vide.
 */
public class EverGreenAmisScreen extends Screen {

    private static final int PAD = 16;
    private static final int ROW_H = 20;
    private static final int ROW_GAP = 3;

    private final Screen parent;

    /* Publie d'un bloc par le fil de chargement, lu par le fil de rendu.
       volatile : sans lui, rien ne garantit que le fil de rendu voie jamais
       l'affectation faite par l'autre. */
    private volatile AmisEverGreen.Resultat resultat = null;
    private volatile boolean enCours = false;

    private int offset = 0;

    /* Saisie du pseudo a ajouter, et si le champ ecoute le clavier.
     *
     * Il n'existe pas de widget de champ texte reutilisable ici en 1.8.9 :
     * on lit les touches soi-meme, comme l'ecran multijoueur le fait deja
     * pour les adresses de serveur. */
    private String saisie = "";
    private boolean saisieActive = false;
    private static final int CHAMP_H = 24;

    /* Une action en cours : le temps d'un aller-retour au launcher, on
       n'accepte pas un second clic — deux demandes simultanees pour la meme
       personne se terminent par un refus incomprehensible. */
    private volatile boolean action = false;

    private String notice = null;
    private long noticeUntil = 0;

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

    public EverGreenAmisScreen(Screen parent) {
        this.parent = parent;
    }

    @Override
    public boolean shouldPauseGame() {
        return true;
    }

    /**
     * Le chargement part a l'ouverture, pas au premier rendu.
     *
     * render() tourne soixante fois par seconde : y declencher la requete
     * demanderait un drapeau pour ne pas la lancer soixante fois — un
     * garde-fou pour un probleme qu'on peut simplement ne pas creer.
     */
    @Override
    public void init() {
        super.init();
        if (resultat == null && !enCours) recharger();
    }

    private void recharger() {
        enCours = true;
        AmisEverGreen.charger(new AmisEverGreen.Recepteur() {
            public void recevoir(AmisEverGreen.Resultat r) {
                resultat = r;
                enCours = false;
            }
        });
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

        Draw.vGradient(ctx, 0, 0, width, height, Draw.BARK, Draw.NEEDLE);
        Draw.vGradient(ctx, 0, 0, width, 74,
                       Draw.alpha(Draw.LICHEN, 20), Draw.alpha(Draw.LICHEN, 0));

        drawEntete(ctx);
        drawAjout(ctx, mouseX, mouseY);
        drawCorps(ctx, mouseX, mouseY);
        drawPied(ctx, mouseX, mouseY);

        if (notice != null) {
            if (System.currentTimeMillis() > noticeUntil) notice = null;
            else Draw.centered(ctx, notice, width / 2, height - 44, Draw.EMBER);
        }
    }

    private void drawEntete(DrawContext ctx) {
        Draw.text(ctx, "AMIS", PAD, PAD, Draw.FROST);

        AmisEverGreen.Resultat r = resultat;
        String sous;
        if (r == null) {
            sous = "Chargement...";
        } else if (r.erreur != null) {
            sous = r.erreur;
        } else {
            int enLigne = 0;
            for (AmisEverGreen.Ami a : r.amis) if (a.enLigne) enLigne++;
            sous = enLigne + " en ligne sur " + r.amis.size();
            if (r.demandesRecues() > 0) {
                sous += "  ·  " + r.demandesRecues() + " demande"
                      + (r.demandesRecues() > 1 ? "s" : "") + " en attente";
            }
        }
        Draw.text(ctx, sous, PAD, PAD + 12,
                  (r != null && r.erreur != null) ? Draw.EMBER : Draw.HAZE);

        Draw.rect(ctx, PAD, PAD + 26, width - PAD * 2, 1, Draw.RULE);
    }

    private int listeY() {
        return PAD + 34 + CHAMP_H + 8;
    }

    /**
     * Champ de saisie et bouton d'ajout.
     *
     * Ajouter quelqu'un imposait de quitter la partie, d'ouvrir l'onglet
     * Amis du launcher, puis de revenir — ce que l'ecran annoncait lui-meme
     * par « Ajoute quelqu'un depuis le launcher ». C'est precisement le
     * genre d'aller-retour qui n'a pas lieu d'etre sur un serveur de survie.
     */
    private void drawAjout(DrawContext ctx, int mouseX, int mouseY) {
        final int x = PAD;
        final int y = PAD + 34;
        final int w = width - PAD * 2;
        final int bw = 90;
        final int cw = w - bw - 6;

        boolean survolC = Draw.hover(mouseX, mouseY, x, y, cw, CHAMP_H);
        Draw.roundRect(ctx, x, y, cw, CHAMP_H, 2, Draw.alpha(Draw.BARK, 220));
        Draw.outline(ctx, x, y, cw, CHAMP_H,
            saisieActive ? Draw.LICHEN : (survolC ? Draw.LICHEN_D : Draw.RULE));

        String affiche = saisie.length() > 0 ? saisie : "pseudo a ajouter…";
        Draw.text(ctx, Draw.truncate(affiche, cw - 12), x + 6, y + (CHAMP_H - 8) / 2,
                  saisie.length() > 0 ? Draw.FROST : Draw.MUTE);

        if (saisieActive && (System.currentTimeMillis() / 500) % 2 == 0) {
            int cx = x + 6 + Draw.width(Draw.truncate(saisie, cw - 12)) + 1;
            Draw.rect(ctx, cx, y + 4, 1, CHAMP_H - 8, Draw.LICHEN);
        }

        hotspots.add(new Hotspot(x, y, cw, CHAMP_H, new Runnable() {
            public void run() { saisieActive = true; }
        }, "champ"));

        boolean survolB = Draw.hover(mouseX, mouseY, x + cw + 6, y, bw, CHAMP_H);
        Draw.roundRect(ctx, x + cw + 6, y, bw, CHAMP_H, 2,
            survolB ? Draw.alpha(Draw.MOSS, 225) : Draw.alpha(Draw.NEEDLE, 210));
        Draw.outline(ctx, x + cw + 6, y, bw, CHAMP_H, survolB ? Draw.LICHEN_D : Draw.RULE);
        Draw.centered(ctx, "Ajouter", x + cw + 6 + bw / 2, y + (CHAMP_H - 8) / 2,
                      survolB ? Draw.FROST : Draw.HAZE);
        hotspots.add(new Hotspot(x + cw + 6, y, bw, CHAMP_H, new Runnable() {
            public void run() { validerAjout(); }
        }, "ajouter"));
    }

    private void validerAjout() {
        final String nom = saisie.trim();
        if (nom.length() == 0) {
            montrerNotice("Saisis un pseudo avant d'ajouter.");
            return;
        }
        lancer("Demande envoyee a " + nom + ".", new Appel() {
            public String run() { return AmisEverGreen.demander(nom); }
        });
        saisie = "";
        saisieActive = false;
    }

    /** Ce qu'une action rend : null si tout va bien, un message sinon. */
    private interface Appel {
        String run();
    }

    /**
     * Lance une action au launcher hors du fil de rendu, puis recharge.
     *
     * Bloquer le fil de rendu sur une requete reseau fige l'image — et une
     * image figee pendant qu'on joue est pire qu'une action lente. */
    private void lancer(final String succes, final Appel appel) {
        if (action) return;
        action = true;
        montrerNotice("…");
        Fond.executer("amis", new Runnable() { public void run() {
            String erreur;
            try { erreur = appel.run(); }
            catch (RuntimeException e) { erreur = "Action impossible."; }
            action = false;
            montrerNotice(erreur != null ? erreur : succes);
            recharger();
        } });
    }

    private void montrerNotice(String message) {
        notice = message;
        noticeUntil = System.currentTimeMillis() + 3600;
    }

    private int visibles() {
        int dispo = height - listeY() - 34;
        return Math.max(1, dispo / (ROW_H + ROW_GAP));
    }

    private void drawCorps(DrawContext ctx, int mouseX, int mouseY) {
        AmisEverGreen.Resultat r = resultat;

        if (r == null) {
            Draw.centered(ctx, "Chargement de la liste...", width / 2, height / 2 - 4, Draw.MUTE);
            return;
        }
        if (r.erreur != null) {
            /* L'erreur est deja en entete : ici on donne la SUITE, pas le
               constat. Un message qui dit seulement « ca n'a pas marche »
               laisse le joueur sans rien a faire. */
            Draw.centered(ctx, "La liste se gere dans le launcher EverGreen.",
                          width / 2, height / 2 - 4, Draw.MUTE);
            return;
        }
        if (r.amis.isEmpty()) {
            Draw.centered(ctx, "Aucun ami pour l'instant.", width / 2, height / 2 - 10, Draw.HAZE);
            Draw.centered(ctx, "Ajoute quelqu'un depuis le launcher.",
                          width / 2, height / 2 + 2, Draw.MUTE);
            return;
        }

        final List<AmisEverGreen.Ami> amis = r.amis;
        final int n = visibles();

        int max = Math.max(0, amis.size() - n);
        if (offset > max) offset = max;
        if (offset < 0) offset = 0;

        int y = listeY();
        for (int i = offset; i < amis.size() && i < offset + n; i++) {
            drawAmi(ctx, amis.get(i), y, mouseX, mouseY);
            y += ROW_H + ROW_GAP;
        }

        if (amis.size() > n) {
            String pos = (offset + 1) + "-" + Math.min(amis.size(), offset + n)
                       + " / " + amis.size();
            Draw.text(ctx, pos, width - PAD - Draw.width(pos), PAD + 12, Draw.MUTE);
        }
    }

    private void drawAmi(DrawContext ctx, AmisEverGreen.Ami a, int y, int mouseX, int mouseY) {
        final int x = PAD;
        final int w = width - PAD * 2;

        Draw.roundRect(ctx, x, y, w, ROW_H, 2, Draw.alpha(Draw.NEEDLE, 190));

        /* Pastille de presence a gauche. La couleur porte l'information ;
           le texte a droite la repete, parce qu'une couleur seule n'est pas
           lisible par tout le monde. */
        Draw.rect(ctx, x, y, 2, ROW_H, a.enLigne ? Draw.LICHEN : Draw.RULE);
        Draw.roundRect(ctx, x + 8, y + ROW_H / 2 - 2, 4, 4, 1,
                       a.enLigne ? Draw.LICHEN : Draw.alpha(Draw.RULE, 160));

        Draw.text(ctx, Draw.truncate(a.pseudo, w - 90), x + 18, y + (ROW_H - 8) / 2,
                  a.enLigne ? Draw.FROST : Draw.HAZE);

        String etat = a.enLigne ? "en ligne" : "hors ligne";
        Draw.text(ctx, etat, x + w - 8 - Draw.width(etat), y + (ROW_H - 8) / 2,
                  a.enLigne ? Draw.LICHEN_D : Draw.MUTE);
    }

    private void drawPied(DrawContext ctx, int mouseX, int mouseY) {
        final MinecraftClient mc = this.client;
        final int by = height - 26;

        Draw.rect(ctx, PAD, by - 8, width - PAD * 2, 1, Draw.RULE);

        final int bw = 74;

        // Rafraichir, a gauche du retour.
        final int rx = width - PAD - bw * 2 - 6;
        boolean survolR = Draw.hover(mouseX, mouseY, rx, by, bw, 16);
        Draw.roundRect(ctx, rx, by, bw, 16, 2,
            survolR ? Draw.alpha(Draw.MOSS, 235) : Draw.alpha(Draw.NEEDLE, 205));
        Draw.outline(ctx, rx, by, bw, 16, survolR ? Draw.LICHEN_D : Draw.RULE);
        Draw.centered(ctx, enCours ? "..." : "Actualiser", rx + bw / 2, by + 4,
                      survolR ? Draw.FROST : Draw.HAZE);
        if (!enCours) {
            hotspots.add(new Hotspot(rx, by, bw, 16, new Runnable() {
                public void run() { resultat = null; recharger(); }
            }, "Actualiser"));
        }

        final int bx = width - PAD - bw;
        boolean survol = Draw.hover(mouseX, mouseY, bx, by, bw, 16);
        Draw.roundRect(ctx, bx, by, bw, 16, 2,
            survol ? Draw.alpha(Draw.MOSS, 235) : Draw.alpha(Draw.NEEDLE, 205));
        Draw.outline(ctx, bx, by, bw, 16, survol ? Draw.LICHEN_D : Draw.RULE);
        Draw.centered(ctx, "Retour", bx + bw / 2, by + 4, survol ? Draw.FROST : Draw.HAZE);
        hotspots.add(new Hotspot(bx, by, bw, 16, new Runnable() {
            public void run() { mc.setScreen(parent); }
        }, "Retour"));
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
        for (int i = hotspots.size() - 1; i >= 0; i--) {
            Hotspot h = hotspots.get(i);
            if (!Draw.hover(mouseX, mouseY, h.x, h.y, h.w, h.h)) continue;
            try {
                h.action.run();
            } catch (Exception e) {
                EverGreenModsEntrypoint.LOGGER.warn("Action « " + h.label + " » en echec.");
            }
            return;
        }
        super.mouseClicked(mouseXReel, mouseYReel, button);
    }


    /**
     * Molette : la liste des amis defile.
     *
     * Sans cette surcharge, defiler() n'etait jamais appele et la liste
     * restait figee sur ce qui tenait a l'ecran (voir Molette).
     */
    @Override
    public void handleMouse() {
        super.handleMouse();
        defiler(Molette.crans());
    }

    public void defiler(int crans) {
        if (crans == 0) return;
        AmisEverGreen.Resultat r = resultat;
        int taille = (r == null || r.amis == null) ? 0 : r.amis.size();
        offset -= crans;
        if (offset < 0) offset = 0;
        int max = Math.max(0, taille - visibles());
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
        /* Hors saisie, Echap revient au menu. En saisie, il rend d'abord le
           clavier au jeu : sinon taper un pseudo puis se raviser fermerait
           l'ecran entier. */
        if (touche == 1) {
            if (saisieActive) { saisieActive = false; saisie = ""; return; }
            this.client.setScreen(parent);
            return;
        }

        if (saisieActive) {
            if (touche == 28 || touche == 156) {      // Entree
                validerAjout();
                return;
            }
            if (touche == 14) {                       // Retour arriere
                if (saisie.length() > 0) saisie = saisie.substring(0, saisie.length() - 1);
                return;
            }
            /* Seuls les caracteres d'un pseudo Minecraft sont acceptes a la
               frappe : filtrer ici evite d'avoir a expliquer ensuite pourquoi
               un nom refuse l'etait. */
            if (saisie.length() < 16
                && ((caractere >= 'a' && caractere <= 'z')
                 || (caractere >= 'A' && caractere <= 'Z')
                 || (caractere >= '0' && caractere <= '9')
                 || caractere == '_')) {
                saisie += caractere;
            }
            return;
        }

        super.keyPressed(caractere, touche);
    }
}
