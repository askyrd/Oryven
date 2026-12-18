package fr.evergreen.mods.screen;

import fr.evergreen.mods.AmisEverGreen;
import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.Fond;
import fr.evergreen.mods.compat.DrawContext;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.util.Window;

import java.util.ArrayList;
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
 * Elle AGIT aussi : ajouter, accepter, refuser, retirer.
 *
 * Ce commentaire disait longtemps l'inverse — « ni ajout, ni acceptation, ni
 * suppression, et c'est un choix, pas un oubli ». L'argument etait qu'agir
 * elargirait la surface de l'API locale pour un geste rare. Il a cesse de
 * tenir en pratique : l'ajout a ete branche ici, l'arbre 1.21 a les quatre
 * actions, et les trois routes existent cote launcher de toute facon. Un
 * commentaire qui decrit un choix abandonne est pire qu'un commentaire
 * absent : on s'y fie pour conclure qu'une absence est voulue.
 *
 * Ce qui RESTE vrai de l'argument, et qui vaut d'etre garde : le jeton local
 * ne protege pas d'un programme tournant sur la meme machine (voir le bloc
 * « Jeton de l'API locale » dans main.js). Ces routes ne doivent donc jamais
 * porter autre chose qu'un pseudo — ni jeton Minecraft, ni identifiant
 * d'amitie — et c'est le launcher, qui detient la session, qui tranche.
 *
 * L'etat du branchement, lui, se verifie : les trois appels etaient ecrits et
 * la liste des demandes etait deja transmise PAR PSEUDO, expressement « pour
 * repondre d'ici ». Seule l'interface manquait. Une chaine cablee d'un seul
 * cote ne se signale jamais toute seule.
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

    /* Volatiles : les actions de fond y publient leur resultat. */
    private volatile String notice = null;
    private volatile long noticeUntil = 0;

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
            dessiner(Echelle.virtuel(mouseX, f), Echelle.virtuel(mouseY, f));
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
        Draw.vGradient(ctx, 0, 0, width, 74,
                       Draw.alpha(Draw.ACCENT_T, 20), Draw.alpha(Draw.ACCENT_T, 0));

        drawEntete(ctx);
        drawAjout(ctx, mouseX, mouseY);
        /* Les demandes AVANT la liste : elles attendent une reponse, la liste
           ne demande rien. `listeY()` tient compte de la place qu'elles
           prennent, donc l'ordre de dessin suffit a les enchainer. */
        drawDemandes(ctx, mouseX, mouseY);
        drawCorps(ctx, mouseX, mouseY);
        drawPied(ctx, mouseX, mouseY);

        if (notice != null) {
            if (System.currentTimeMillis() > noticeUntil) notice = null;
            else Draw.centered(ctx, notice, width / 2, height - 44, Draw.WARN);
        }
    }

    private void drawEntete(DrawContext ctx) {
        Draw.text(ctx, "AMIS", PAD, PAD, Draw.TEXT);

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
                  (r != null && r.erreur != null) ? Draw.WARN : Draw.TEXT2);

        Draw.rect(ctx, PAD, PAD + 26, width - PAD * 2, 1, Draw.LINE);
    }

    private int listeY() {
        return PAD + 34 + CHAMP_H + 8 + hauteurDemandes();
    }

    /* Combien de demandes on montre au plus.
     *
     * Les demandes passent AVANT la liste parce qu'elles attendent une
     * reponse, alors que la liste ne demande rien. Mais elles ne doivent pas
     * manger l'ecran : au-dela de trois, le compte en entete dit le reste et
     * le launcher les montre toutes. */
    private static final int DEMANDES_MAX = 3;

    private int demandesVues() {
        AmisEverGreen.Resultat r = resultat;
        if (r == null || r.erreur != null || r.demandes == null) return 0;
        return Math.min(DEMANDES_MAX, r.demandes.size());
    }

    private int hauteurDemandes() {
        final int n = demandesVues();
        if (n == 0) return 0;
        /* 12 pour l'intitule, puis une ligne par demande, puis une
           respiration avant la liste des amis. */
        return 12 + n * (ROW_H + ROW_GAP) + 6;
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
        Draw.roundRect(ctx, x, y, cw, CHAMP_H, 2, Draw.alpha(Draw.BG, 220));
        Draw.outline(ctx, x, y, cw, CHAMP_H,
            saisieActive ? Draw.ACCENT_T : (survolC ? Draw.ACCENT : Draw.LINE));

        String affiche = saisie.length() > 0 ? saisie : "pseudo a ajouter…";
        Draw.text(ctx, Draw.truncate(affiche, cw - 12), x + 6, y + (CHAMP_H - 8) / 2,
                  saisie.length() > 0 ? Draw.TEXT : Draw.MUTED);

        if (saisieActive && (System.currentTimeMillis() / 500) % 2 == 0) {
            int cx = x + 6 + Draw.width(Draw.truncate(saisie, cw - 12)) + 1;
            Draw.rect(ctx, cx, y + 4, 1, CHAMP_H - 8, Draw.ACCENT_T);
        }

        hotspots.add(new Hotspot(x, y, cw, CHAMP_H, new Runnable() {
            public void run() { saisieActive = true; }
        }, "champ"));

        boolean survolB = Draw.hover(mouseX, mouseY, x + cw + 6, y, bw, CHAMP_H);
        Draw.roundRect(ctx, x + cw + 6, y, bw, CHAMP_H, 2,
            survolB ? Draw.alpha(Draw.SURFACE, 225) : Draw.alpha(Draw.BG2, 210));
        Draw.outline(ctx, x + cw + 6, y, bw, CHAMP_H, survolB ? Draw.ACCENT : Draw.LINE);
        Draw.centered(ctx, "Ajouter", x + cw + 6 + bw / 2, y + (CHAMP_H - 8) / 2,
                      survolB ? Draw.TEXT : Draw.TEXT2);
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
        boolean parti = lancer("Demande envoyee a " + nom + ".", new Appel() {
            public String run() { return AmisEverGreen.demander(nom); }
        });
        /* Le champ n'est vide que si la demande est vraiment partie : une
           action deja en cours la refuse, et le pseudo tape se perdait. */
        if (!parti) {
            montrerNotice("Une action est deja en cours — reessaie dans un instant.");
            return;
        }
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
     * image figee pendant qu'on joue est pire qu'une action lente.
     *
     * @return false si une autre action est deja en cours : rien n'est parti. */
    private boolean lancer(final String succes, final Appel appel) {
        if (action) return false;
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
        return true;
    }

    private void montrerNotice(String message) {
        notice = message;
        noticeUntil = System.currentTimeMillis() + 3600;
    }

    private int visibles() {
        int dispo = height - listeY() - 34;
        return Math.max(1, dispo / (ROW_H + ROW_GAP));
    }

    /**
     * Les demandes recues, avec de quoi y repondre.
     *
     * Elles n'etaient qu'un NOMBRE en entete — « 2 demandes en attente » —
     * ce qui informe sans permettre d'agir : accepter obligeait a quitter la
     * partie pour ouvrir le launcher. Les pseudos arrivaient pourtant deja,
     * et le commentaire de `Resultat.demandes` dit mot pour mot pourquoi.
     */
    private void drawDemandes(DrawContext ctx, int mouseX, int mouseY) {
        final int n = demandesVues();
        if (n == 0) return;

        final AmisEverGreen.Resultat r = resultat;
        final int x = PAD;
        final int w = width - PAD * 2;
        int y = PAD + 34 + CHAMP_H + 8;

        Draw.text(ctx, n == 1 ? "Demande recue" : "Demandes recues",
                  x, y, Draw.ACCENT);
        y += 12;

        for (int i = 0; i < n; i++) {
            final String pseudo = r.demandes.get(i);

            /* Teinte d'ambre, et non celle des amis : une demande est une
               chose a traiter, pas un etat a consulter. */
            Draw.roundRect(ctx, x, y, w, ROW_H, 2, Draw.alpha(Draw.SURFACE, 190));
            Draw.rect(ctx, x, y, 2, ROW_H, Draw.WARN);

            final int bw = 60;
            final int bh = 14;
            final int by = y + (ROW_H - bh) / 2;
            final int bxRefus = x + w - 6 - bw;
            final int bxAccept = bxRefus - 4 - bw;

            Draw.text(ctx, Draw.truncate(pseudo, w - bw * 2 - 40), x + 10,
                      y + (ROW_H - 8) / 2, Draw.TEXT);

            bouton(ctx, mouseX, mouseY, bxAccept, by, bw, bh, "Accepter",
                   Draw.ACCENT_T, new Runnable() {
                       public void run() { repondre(pseudo, "accept",
                           "Demande de " + pseudo + " acceptee."); }
                   });
            bouton(ctx, mouseX, mouseY, bxRefus, by, bw, bh, "Refuser",
                   Draw.ROUGE, new Runnable() {
                       public void run() { repondre(pseudo, "decline",
                           "Demande de " + pseudo + " refusee."); }
                   });

            y += ROW_H + ROW_GAP;
        }
    }

    /**
     * Un petit bouton de ligne, dessine et rendu cliquable d'un coup.
     *
     * Les deux allaient de pair a quatre endroits, et c'est exactement la
     * forme ou l'on finit par dessiner un bouton sans poser sa zone — un
     * bouton qui se voit et ne repond pas, sans rien qui le signale.
     */
    private void bouton(DrawContext ctx, int mouseX, int mouseY,
                        int x, int y, int w, int h,
                        String libelle, int teinte, Runnable quand) {
        final boolean survol = Draw.hover(mouseX, mouseY, x, y, w, h);
        Draw.roundRect(ctx, x, y, w, h, 2,
            survol ? Draw.alpha(Draw.SURFACE, 240) : Draw.alpha(Draw.BG2, 210));
        Draw.outline(ctx, x, y, w, h, survol ? teinte : Draw.LINE);
        Draw.centered(ctx, libelle, x + w / 2, y + (h - 8) / 2,
                      survol ? Draw.TEXT : Draw.TEXT2);

        /* Pendant un aller-retour au launcher, on ne pose aucune zone : un
           second clic produirait un refus incomprehensible. */
        if (!action) hotspots.add(new Hotspot(x, y, w, h, quand, libelle));
    }

    private void repondre(final String pseudo, final String action2,
                          final String succes) {
        lancer(succes, new Appel() {
            public String run() { return AmisEverGreen.repondre(pseudo, action2); }
        });
    }

    /* Le pseudo dont le retrait est ARME, et jusqu'a quand.
     *
     * Retirer un ami demande une seconde confirmation : c'est le seul geste
     * de cet ecran qu'un clic de travers rend penible a defaire — il faut
     * redemander, et attendre que l'autre accepte. Une modale serait
     * disproportionnee en pleine partie ; un second clic suffit. */
    private String retraitArme = null;
    private long retraitArmeJusqu = 0;

    private boolean retraitArme(String pseudo) {
        if (retraitArme == null) return false;
        if (System.currentTimeMillis() > retraitArmeJusqu) {
            retraitArme = null;
            return false;
        }
        return retraitArme.equals(pseudo);
    }

    private void basculerRetrait(final String pseudo) {
        if (retraitArme(pseudo)) {
            retraitArme = null;
            lancer(pseudo + " retire de tes amis.", new Appel() {
                public String run() { return AmisEverGreen.retirer(pseudo); }
            });
            return;
        }
        retraitArme = pseudo;
        retraitArmeJusqu = System.currentTimeMillis() + 4000;
        montrerNotice("Clique encore pour retirer " + pseudo + ".");
    }

    private void drawCorps(DrawContext ctx, int mouseX, int mouseY) {
        AmisEverGreen.Resultat r = resultat;

        if (r == null) {
            Draw.centered(ctx, "Chargement de la liste...", width / 2, height / 2 - 4, Draw.MUTED);
            return;
        }
        if (r.erreur != null) {
            /* L'erreur est deja en entete : ici on donne la SUITE, pas le
               constat. Un message qui dit seulement « ca n'a pas marche »
               laisse le joueur sans rien a faire. */
            Draw.centered(ctx, "La liste se gere dans le launcher Oryven.",
                          width / 2, height / 2 - 4, Draw.MUTED);
            return;
        }
        if (r.amis.isEmpty()) {
            Draw.centered(ctx, "Aucun ami pour l'instant.", width / 2, height / 2 - 10, Draw.TEXT2);
            Draw.centered(ctx, "Ajoute quelqu'un depuis le launcher.",
                          width / 2, height / 2 + 2, Draw.MUTED);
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
            Draw.text(ctx, pos, width - PAD - Draw.width(pos), PAD + 12, Draw.MUTED);
        }
    }

    private void drawAmi(DrawContext ctx, AmisEverGreen.Ami a, int y, int mouseX, int mouseY) {
        final int x = PAD;
        final int w = width - PAD * 2;

        Draw.roundRect(ctx, x, y, w, ROW_H, 2, Draw.alpha(Draw.BG2, 190));

        /* Pastille de presence a gauche. La couleur porte l'information ;
           le texte a droite la repete, parce qu'une couleur seule n'est pas
           lisible par tout le monde. */
        Draw.rect(ctx, x, y, 2, ROW_H, a.enLigne ? Draw.ACCENT_T : Draw.LINE);
        Draw.roundRect(ctx, x + 8, y + ROW_H / 2 - 2, 4, 4, 1,
                       a.enLigne ? Draw.ACCENT_T : Draw.alpha(Draw.LINE, 160));

        final boolean arme = retraitArme(a.pseudo);

        Draw.text(ctx, Draw.truncate(a.pseudo, w - 190), x + 18, y + (ROW_H - 8) / 2,
                  a.enLigne ? Draw.TEXT : Draw.TEXT2);

        /* Le bouton de retrait, puis l'etat a sa gauche.
         *
         * Arme, il porte « Confirmer » : le libelle dit ce que fera le clic
         * suivant, pas ce qu'on vient de faire. */
        final int bw = arme ? 62 : 46;
        final int bh = 14;
        final int bx = x + w - 6 - bw;
        final int by = y + (ROW_H - bh) / 2;

        final String pseudo = a.pseudo;
        bouton(ctx, mouseX, mouseY, bx, by, bw, bh,
               arme ? "Confirmer" : "Retirer",
               Draw.ROUGE, new Runnable() {
                   public void run() { basculerRetrait(pseudo); }
               });

        /* Le chat avec cet ami : ouvre la conversation, sans quitter la partie. */
        final int cw = 40;
        final int cx = bx - 6 - cw;
        final String uuidAmi = a.uuid;
        final boolean enLigneAmi = a.enLigne;
        bouton(ctx, mouseX, mouseY, cx, by, cw, bh, "Chat", Draw.ACCENT_T, new Runnable() {
            public void run() {
                EverGreenAmisScreen.this.client.setScreen(
                    new EverGreenChatScreen(EverGreenAmisScreen.this, uuidAmi, pseudo, enLigneAmi));
            }
        });

        String etat = a.enLigne ? "en ligne" : "hors ligne";
        Draw.text(ctx, etat, cx - 8 - Draw.width(etat), y + (ROW_H - 8) / 2,
                  a.enLigne ? Draw.ACCENT : Draw.MUTED);
    }

    private void drawPied(DrawContext ctx, int mouseX, int mouseY) {
        final MinecraftClient mc = this.client;
        final int by = height - 26;

        Draw.rect(ctx, PAD, by - 8, width - PAD * 2, 1, Draw.LINE);

        final int bw = 74;

        // Rafraichir, a gauche du retour.
        final int rx = width - PAD - bw * 2 - 6;
        boolean survolR = Draw.hover(mouseX, mouseY, rx, by, bw, 16);
        Draw.roundRect(ctx, rx, by, bw, 16, 2,
            survolR ? Draw.alpha(Draw.SURFACE, 235) : Draw.alpha(Draw.BG2, 205));
        Draw.outline(ctx, rx, by, bw, 16, survolR ? Draw.ACCENT : Draw.LINE);
        Draw.centered(ctx, enCours ? "..." : "Actualiser", rx + bw / 2, by + 4,
                      survolR ? Draw.TEXT : Draw.TEXT2);
        if (!enCours) {
            hotspots.add(new Hotspot(rx, by, bw, 16, new Runnable() {
                public void run() { resultat = null; recharger(); }
            }, "Actualiser"));
        }

        final int bx = width - PAD - bw;
        boolean survol = Draw.hover(mouseX, mouseY, bx, by, bw, 16);
        Draw.roundRect(ctx, bx, by, bw, 16, 2,
            survol ? Draw.alpha(Draw.SURFACE, 235) : Draw.alpha(Draw.BG2, 205));
        Draw.outline(ctx, bx, by, bw, 16, survol ? Draw.ACCENT : Draw.LINE);
        Draw.centered(ctx, "Retour", bx + bw / 2, by + 4, survol ? Draw.TEXT : Draw.TEXT2);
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
        /* visibles() dans le repere AGRANDI, celui du dessin (voir render). */
        final int largeurReelle = this.width;
        final int hauteurReelle = this.height;
        final float f = Echelle.facteur(largeurReelle);
        this.width  = Echelle.virtuel(largeurReelle, f);
        this.height = Echelle.virtuel(hauteurReelle, f);
        try {
            offset -= crans;
            if (offset < 0) offset = 0;
            int max = Math.max(0, taille - visibles());
            if (offset > max) offset = max;
        } finally {
            this.width  = largeurReelle;
            this.height = hauteurReelle;
        }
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
