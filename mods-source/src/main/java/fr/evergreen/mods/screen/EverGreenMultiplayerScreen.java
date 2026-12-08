package fr.evergreen.mods.screen;

import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.Fond;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.StatutServeurs;
import fr.evergreen.mods.compat.DrawContext;
import net.minecraft.client.gui.screen.ConnectScreen;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.util.Window;

import java.util.ArrayList;
import java.util.List;

/**
 * Liste de serveurs Oryven, en remplacement de l'ecran multijoueur de
 * Minecraft.
 *
 * ------------------------------------------------------------------------
 * D'ou viennent les serveurs
 * ------------------------------------------------------------------------
 *
 * Du config.json du launcher, cle « servers » — exactement le fichier que
 * ModManager lit deja pour savoir quels mods activer, et exactement la
 * liste que l'onglet Serveurs du launcher ecrit.
 *
 * C'est volontaire : il n'y a pas deux listes. Un serveur ajoute ou retire
 * ICI passe par l'API locale du launcher (ModManager.ajouterServeur /
 * retirerServeur), qui ecrit le fichier ; un serveur ajoute ou retire dans
 * le launcher apparait ou disparait ici au prochain « Actualiser ».
 * Minecraft garde son propre servers.dat ; on n'y touche pas.
 *
 * ------------------------------------------------------------------------
 * Ce que le joueur pouvait faire, et ce qu'il peut faire
 * ------------------------------------------------------------------------
 *
 * Avant le 06/12/2026, une liste VIDE n'affichait qu'un message renvoyant
 * au launcher : le champ d'ajout n'etait dessine qu'a cote d'un serveur
 * choisi, donc jamais quand on en avait le plus besoin. Et rien ne
 * permettait de retirer un serveur. Le proprietaire l'a releve en jeu :
 * « je peux rien faire ». Desormais :
 *
 *   - le champ d'ajout est TOUJOURS la, liste vide comprise ;
 *   - la ligne « + Ajouter un serveur » du rail lui donne la main ;
 *   - chaque serveur se retire, en deux clics (le premier arme, le second
 *     confirme) : un seul clic mal place viderait la liste sans retour.
 *
 * ------------------------------------------------------------------------
 * La mise en page
 * ------------------------------------------------------------------------
 *
 * Celle du launcher : une colonne a gauche qui liste les serveurs (nom et
 * adresse sur deux lignes), un panneau a droite pour celui qui est choisi,
 * un seul bouton plein — Rejoindre, en blanc comme Jouer dans le launcher.
 * Pas de lueur : le launcher les a toutes retirees, le jeu suit.
 *
 * ------------------------------------------------------------------------
 * Pas de mesure de latence en jeu, et pourquoi
 * ------------------------------------------------------------------------
 *
 * Elle demanderait MultiplayerServerListPinger, dont ni le nom ni la forme
 * ne sont confirmes pour la 1.8.9, et ouvrirait une connexion par serveur
 * depuis le fil de rendu. Le launcher la mesure deja, depuis la meme
 * machine, dans son onglet Serveurs. Rien ici ne pretend donc qu'un serveur
 * « repond » : le marqueur de la ligne choisie dit seulement qu'elle l'est.
 */
public class EverGreenMultiplayerScreen extends Screen {

    private static final int PAD      = 24;

    /* La colonne de gauche : une ligne par serveur, le nom au-dessus de
       l'adresse. Le nom seul ne suffisait pas : quatre serveurs en
       « play. » se ressemblent tous. */
    private static final int RAIL_W   = 196;
    private static final int TILE     = 34;
    private static final int TILE_GAP = 2;
    private static final int LISTE_Y  = 64;

    private final Screen parent;

    private List<String> servers = new ArrayList<String>();
    private int selected = -1;

    /** Premiere ligne affichee, pour les listes plus longues que l'ecran. */
    private int offset = 0;

    private final List<Hotspot> hotspots = new ArrayList<Hotspot>();

    private String notice = null;
    private long noticeUntil = 0;

    /* Retrait en deux temps : l'index arme, et jusqu'a quand. */
    private int retraitArme = -1;
    private long retraitJusqua = 0;

    /* Java 8 : pas de record. */
    private static final class Hotspot {
        final int x, y, w, h;
        final Runnable action;

        Hotspot(int x, int y, int w, int h, Runnable action) {
            this.x = x; this.y = y; this.w = w; this.h = h; this.action = action;
        }
    }

    public EverGreenMultiplayerScreen(Screen parent) {
        this.parent = parent;
        this.servers = ModManager.servers();
        /* Un serveur choisi d'emblee : le panneau n'a de sens que s'il
           montre quelque chose. Liste vide : c'est le champ d'ajout qui a la
           main, puisque c'est la seule chose a faire. */
        if (!servers.isEmpty()) selected = 0;
        else saisieActive = true;
    }

    /* ------------------------------------------------------------------ */
    /* Cycle de vie                                                        */
    /* ------------------------------------------------------------------ */

    @Override
    public boolean shouldPauseGame() {
        return false;
    }

    /* ------------------------------------------------------------------ */
    /* Rendu                                                               */
    /* ------------------------------------------------------------------ */

    @Override
    public void render(int mouseX, int mouseY, float delta) {
        /* Rendu a une echelle plus fine que celle du jeu : la police du jeu
           est unique et son corps vient du reglage « Interface » du joueur.
           On dessine dans un repere agrandi qu'on reduit a l'affichage. Voir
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
            /* Restaure AVANT de sortir du repere, dans un finally : le reste
               du jeu lit ces deux champs. */
            this.width  = largeurReelle;
            this.height = hauteurReelle;
            Echelle.sortir(f);
        }
    }

    /**
     * Le rendu proprement dit, en coordonnees du repere agrandi.
     *
     * `delta` n'est pas transmis : une fraction de tick ne sert a rien sur
     * un ecran qui ne s'anime pas.
     */
    private void dessiner(int mouseX, int mouseY) {
        DrawContext ctx = new DrawContext(new Window(this.client));

        // Reconstruites a chaque image : la fenetre peut etre redimensionnee.
        hotspots.clear();

        if (retraitArme >= 0 && System.currentTimeMillis() > retraitJusqua) retraitArme = -1;

        StatutServeurs.rafraichir(false);
        drawFond(ctx);
        drawRail(ctx, mouseX, mouseY);
        drawEntete(ctx);
        drawPanneau(ctx, mouseX, mouseY);
        drawPied(ctx);
        drawNotice(ctx);
    }

    /**
     * Fond : un aplat et une vignette laterale. Pas de lueur derriere le
     * titre — le launcher n'en a plus nulle part, et le jeu doit lui
     * ressembler.
     */
    private void drawFond(DrawContext ctx) {
        /* La video de fond des menus, voilee : la page reste lisible. */
        FondMenu.dessiner(ctx, width, height, 170);
        int sombre = Draw.alpha(0xFF000000, 70);
        int rien   = Draw.alpha(0xFF000000, 0);
        int marge  = Math.max(40, width / 8);
        Draw.hGradient(ctx, width - marge, 0, marge, height, rien, sombre);
    }

    /* ------------------------------------------------------------------ */
    /* Colonne des serveurs                                                */
    /* ------------------------------------------------------------------ */

    private int railVisibles() {
        // Sous le titre de colonne, au-dessus de la ligne « Ajouter ».
        int dispo = height - LISTE_Y - TILE - 24;
        if (dispo <= 0) return 0;
        return Math.max(0, dispo / (TILE + TILE_GAP));
    }

    private void drawRail(DrawContext ctx, int mouseX, int mouseY) {
        Draw.rect(ctx, 0, 0, RAIL_W, height, Draw.alpha(Draw.BG2, 200));
        Draw.rect(ctx, RAIL_W - 1, 0, 1, height, Draw.LINE);

        Draw.text(ctx, "SERVEURS", 14, 26, Draw.MUTED);
        String n = String.valueOf(servers.size());
        Draw.text(ctx, n, RAIL_W - 14 - Draw.width(n), 26, Draw.MUTED);
        Draw.rect(ctx, 14, 42, RAIL_W - 28, 1, Draw.LINE);

        int visibles = railVisibles();

        /* Borner le defilement ici : la liste peut retrecir (retrait,
           relecture) ou la fenetre s'agrandir. */
        int maxOffset = Math.max(0, servers.size() - visibles);
        if (offset > maxOffset) offset = maxOffset;
        if (offset < 0) offset = 0;

        int y = LISTE_Y;
        for (int i = offset; i < servers.size() && i < offset + visibles; i++) {
            drawPastille(ctx, servers.get(i), i, 8, y, mouseX, mouseY);
            y += TILE + TILE_GAP;
        }

        if (offset > 0) {
            Draw.centered(ctx, "▲", RAIL_W / 2, LISTE_Y - 14, Draw.MUTED);
        }
        if (offset + visibles < servers.size()) {
            Draw.centered(ctx, "▼", RAIL_W / 2, y + 2, Draw.MUTED);
        }

        /* La ligne d'ajout, toujours sous la liste : c'est ici qu'on la
           cherche. Elle donne la main au champ du panneau. */
        int ay = Math.min(y + 14, height - TILE - 16);
        boolean survol = Draw.hover(mouseX, mouseY, 8, ay, RAIL_W - 16, TILE);
        if (survol || saisieActive) Draw.roundRect(ctx, 8, ay, RAIL_W - 16, TILE, 3, Draw.SURFACE);
        Draw.text(ctx, "+  Ajouter un serveur", 18, ay + (TILE - 8) / 2,
                  saisieActive ? Draw.TEXT : Draw.TEXT2);
        hotspots.add(new Hotspot(8, ay, RAIL_W - 16, TILE, new Runnable() {
            public void run() { saisieActive = true; }
        }));
    }

    private void drawPastille(DrawContext ctx, final String addr, final int index,
                              int x, int y, int mouseX, int mouseY) {
        final int w = RAIL_W - 16;
        boolean survol = Draw.hover(mouseX, mouseY, x, y, w, TILE);
        boolean actif  = index == selected;

        if (actif) {
            Draw.roundRect(ctx, x, y, w, TILE, 3, Draw.SURFACE);
            Draw.rect(ctx, x, y + 6, 2, TILE - 12, Draw.TEXT);
        } else if (survol) {
            Draw.roundRect(ctx, x, y, w, TILE, 3, Draw.alpha(Draw.SURFACE, 150));
        }

        /* Le nom au-dessus, l'adresse dessous : les deux se lisent dans
           l'adresse, sans rien interroger sur le reseau. */
        Draw.text(ctx, Draw.truncate(AdresseServeur.motCle(addr), w - 20),
                  x + 10, y + 7, actif ? Draw.TEXT : Draw.TEXT2);
        Draw.textNoShadow(ctx, Draw.truncate(addr, w - 20), x + 10, y + 19, Draw.MUTED);
        int point = Ui.couleurServeur(addr);
        if (point != 0) Draw.rect(ctx, x + w - 12, y + 8, 5, 5, point);

        hotspots.add(new Hotspot(x, y, w, TILE, new Runnable() {
            public void run() {
                selected = index;
                retraitArme = -1;
            }
        }));
    }

    /* ------------------------------------------------------------------ */
    /* Entete                                                              */
    /* ------------------------------------------------------------------ */

    private void drawEntete(DrawContext ctx) {
        int x = RAIL_W + PAD;

        Draw.text(ctx, "MULTIJOUEUR", x, 24, Draw.ACCENT_T);
        String sous = servers.isEmpty()
            ? "Aucun serveur pour l'instant"
            : servers.size() + (servers.size() > 1 ? " serveurs" : " serveur")
              + "  ·  la meme liste que le launcher";
        Draw.text(ctx, sous, x, 40, Draw.TEXT2);

        /* Pastille de compte, en haut a droite. Le pseudo vient de la
           session en cours, jamais d'un reglage. */
        String pseudo = pseudoCourant();
        if (pseudo != null) {
            final int H = 26;
            int pw = Draw.largeurPastilleCompte(pseudo, true);
            Draw.pastilleCompte(ctx, width - PAD - pw, 20, H, pseudo, true);
        }
        Draw.rect(ctx, x, 60, Math.max(0, width - x - PAD), 1, Draw.LINE);
    }

    /**
     * Pseudo affiche dans la pastille, ou null s'il n'est pas connu.
     *
     * Il vient du config.json du launcher : sur un ecran de menu il n'y a pas
     * de joueur, et l'API de session du client n'est pas confirmee pour la
     * 1.8.9 — ce serait un point d'API devine, pour une decoration.
     */
    private String pseudoCourant() {
        String n = ModManager.pseudo();
        return (n == null || n.length() == 0) ? null : n;
    }

    /* ------------------------------------------------------------------ */
    /* Panneau                                                             */
    /* ------------------------------------------------------------------ */

    private void drawPanneau(DrawContext ctx, int mouseX, int mouseY) {
        int x = RAIL_W + PAD;
        int w = Math.max(160, Math.min(560, width - x - PAD));
        int y = 80;

        if (servers.isEmpty()) {
            /* La liste vide n'est plus un cul-de-sac : on dit quoi faire, et
               le champ est juste en dessous, deja actif. */
            Draw.text(ctx, "Ajoute ton premier serveur", x, y + 4, Draw.TEXT);
            Draw.textNoShadow(ctx, "Tape son adresse puis Entree, par exemple play.hypixel.net.",
                              x, y + 20, Draw.MUTED);
            Draw.textNoShadow(ctx, "Il apparaitra aussi dans l'onglet Serveurs du launcher.",
                              x, y + 32, Draw.MUTED);
            drawAjout(ctx, x, y + 52, w, mouseX, mouseY);
            bouton(ctx, "Retour", x, y + 52 + CHAMP_H + 12, 96, 24, mouseX, mouseY, false,
                   new Runnable() { public void run() { retour(); } });
            return;
        }

        if (selected < 0 || selected >= servers.size()) selected = 0;
        final String addr = servers.get(selected);

        /* Le serveur choisi : son nom, son adresse, sa place dans la liste. */
        Draw.text(ctx, Draw.truncate(AdresseServeur.motCle(addr), w), x, y + 4, Draw.TEXT);
        Draw.textNoShadow(ctx, Draw.truncate(addr, w), x, y + 20, Draw.TEXT2);
        Ui.ligneServeur(ctx, x, y + 32, w, addr);

        /* L'action principale : pleine, BLANCHE, seule de son espece — comme
           Jouer dans le launcher. */
        int by = y + 60;
        bouton(ctx, "Rejoindre", x, by, w, 36, mouseX, mouseY, true,
               new Runnable() {
                   public void run() { rejoindre(servers.get(selected)); }
               });

        // Actions secondaires, sur une meme ligne.
        int sy = by + 44;
        int sw = (w - 12) / 3;
        final boolean arme = retraitArme == selected;
        bouton(ctx, arme ? "Confirmer ?" : "Retirer", x, sy, sw, 24, mouseX, mouseY, false,
               new Runnable() { public void run() { retirer(addr); } });
        bouton(ctx, "Actualiser", x + sw + 6, sy, sw, 24, mouseX, mouseY, false, actualiser());
        bouton(ctx, "Retour", x + (sw + 6) * 2, sy, w - (sw + 6) * 2, 24, mouseX, mouseY, false,
               new Runnable() { public void run() { retour(); } });

        // L'ajout, sous une ligne de separation.
        int ay = sy + 40;
        Draw.rect(ctx, x, ay, w, 1, Draw.LINE);
        Draw.text(ctx, "Ajouter un serveur", x, ay + 12, Draw.TEXT2);
        drawAjout(ctx, x, ay + 28, w, mouseX, mouseY);
    }

    /* ------------------------------------------------------------------ */
    /* Ajout et retrait, sans quitter la partie                            */
    /* ------------------------------------------------------------------ */

    /** Adresse en cours de saisie, et si le champ a le focus. */
    private String saisie = "";
    private boolean saisieActive = false;

    private static final int CHAMP_H = 26;

    /**
     * Champ de saisie et bouton d'ajout. La liste etant unique — le
     * config.json du launcher — l'ecrire d'ici la met a jour partout d'un
     * coup (voir ModManager.ajouterServeur).
     */
    private void drawAjout(DrawContext ctx, int x, int y, int w, int mouseX, int mouseY) {
        final int bw = 86;
        final int cw = w - bw - 6;

        boolean survolC = Draw.hover(mouseX, mouseY, x, y, cw, CHAMP_H);
        Draw.roundRect(ctx, x, y, cw, CHAMP_H, 3, Draw.BG2);
        Draw.outline(ctx, x, y, cw, CHAMP_H,
            saisieActive ? Draw.ACCENT : (survolC ? Draw.MUTED : Draw.LINE));

        String affiche = saisie.length() > 0 ? saisie : "adresse du serveur";
        int couleur = saisie.length() > 0 ? Draw.TEXT : Draw.MUTED;
        Draw.textNoShadow(ctx, Draw.truncate(affiche, cw - 14), x + 7, y + (CHAMP_H - 8) / 2, couleur);

        // Curseur clignotant, seulement quand le champ ecoute vraiment.
        if (saisieActive && (System.currentTimeMillis() / 500) % 2 == 0) {
            int cx = x + 7 + (saisie.length() > 0 ? Draw.width(Draw.truncate(saisie, cw - 14)) : 0) + 1;
            Draw.rect(ctx, cx, y + 5, 1, CHAMP_H - 10, Draw.ACCENT_T);
        }

        hotspots.add(new Hotspot(x, y, cw, CHAMP_H, new Runnable() {
            public void run() { saisieActive = true; }
        }));

        bouton(ctx, "Ajouter", x + cw + 6, y, bw, CHAMP_H, mouseX, mouseY, false,
               new Runnable() { public void run() { validerAjout(); } });
    }

    /** Envoie la saisie au launcher, et rend compte dans les deux cas. */
    private void validerAjout() {
        String addr = saisie.trim();
        if (addr.length() == 0) {
            saisieActive = true;
            montrerNotice("Saisis une adresse avant d'ajouter.");
            return;
        }

        if (envoiEnCours) return;
        envoiEnCours = true;
        montrerNotice("Ajout en cours...");

        /* En tache de fond : launcher ferme, la requete attendait son delai
           sur le fil de rendu et le jeu se figeait. Le resultat revient au
           fil client, qui seul touche a la liste et au champ. */
        final String fAddr = addr;
        Fond.executer("serveur-ajout", new Runnable() { public void run() {
            final String erreur = ModManager.ajouterServeur(fAddr);
            ModManager.surFilClient(new Runnable() { public void run() {
                envoiEnCours = false;
                if (erreur != null) {
                    montrerNotice(erreur);
                    return;
                }

                /* Le launcher a ecrit : on relit sa liste, on met en avant le
                   serveur qui vient d'etre ajoute, et on vide le champ. */
                servers = ModManager.servers();
                int i = servers.indexOf(fAddr);
                selected = i >= 0 ? i : (servers.isEmpty() ? -1 : servers.size() - 1);
                saisie = "";
                saisieActive = false;
                montrerNotice(AdresseServeur.motCle(fAddr) + " ajoute a ta liste.");
            } });
        } });
    }

    /* Une demande au launcher a la fois : deux clics sur « Ajouter » ne
       doivent pas partir deux fois. Lu et ecrit sur le fil client seul. */
    private boolean envoiEnCours = false;

    /**
     * Retire un serveur, en deux clics : le premier arme le bouton
     * (« Confirmer ? ») pour quatre secondes, le second retire. Un retrait
     * d'un seul clic, a cote de « Rejoindre », se ferait un jour par erreur.
     */
    private void retirer(String addr) {
        long maintenant = System.currentTimeMillis();
        if (retraitArme != selected || maintenant > retraitJusqua) {
            retraitArme = selected;
            retraitJusqua = maintenant + 4000;
            return;
        }
        retraitArme = -1;
        if (envoiEnCours) return;
        envoiEnCours = true;

        /* En fond, comme l'ajout ; le resultat revient au fil client. */
        final String fAddr = addr;
        Fond.executer("serveur-retrait", new Runnable() { public void run() {
            final String erreur = ModManager.retirerServeur(fAddr);
            ModManager.surFilClient(new Runnable() { public void run() {
                envoiEnCours = false;
                if (erreur != null) {
                    montrerNotice(erreur);
                    return;
                }
                servers = ModManager.servers();
                if (selected >= servers.size()) selected = servers.size() - 1;
                if (servers.isEmpty()) saisieActive = true;
                montrerNotice(AdresseServeur.motCle(fAddr) + " retire de ta liste.");
            } });
        } });
    }

    /**
     * Saisie au clavier, quand le champ a le focus. Echap et Entree sont
     * traitees avant tout le reste, sinon Echap fermerait l'ecran en pleine
     * saisie.
     */
    @Override
    protected void keyPressed(char caractere, int touche) {
        if (!saisieActive) {
            /* Hors saisie, Echap revient au menu Oryven. Le defaut de Screen
               en 1.8.9 est setScreen(null) : le menu d'origine se montrerait
               entre deux images. */
            if (touche == 1) {
                retour();
                return;
            }
            super.keyPressed(caractere, touche);
            return;
        }

        if (touche == 1) {                    // Echap : on rend la main au champ
            saisieActive = false;
            return;
        }
        if (touche == 28 || touche == 156) {  // Entree (pave principal ou numerique)
            validerAjout();
            return;
        }
        if (touche == 14) {                   // Retour arriere
            if (saisie.length() > 0) saisie = saisie.substring(0, saisie.length() - 1);
            return;
        }

        /* 120 signes : la borne que l'API locale applique. Refuser ici evite
           de faire saisir un texte qui serait rejete a l'envoi. */
        if (saisie.length() < 120 && caractere > ' ' && caractere != 127) {
            saisie = saisie + caractere;
        }
    }

    /**
     * Relit le config.json du launcher : un serveur ajoute dans le launcher
     * sans fermer le jeu apparait sans redemarrer Minecraft.
     */
    private Runnable actualiser() {
        return new Runnable() {
            public void run() {
                ModManager.loadConfig();
                servers = ModManager.servers();
                StatutServeurs.rafraichir(true);
                selected = servers.isEmpty() ? -1 : 0;
                offset = 0;
                retraitArme = -1;
                montrerNotice(servers.size() + " serveur(s) charge(s) depuis le launcher.");
            }
        };
    }

    /* ------------------------------------------------------------------ */
    /* Pied                                                                */
    /* ------------------------------------------------------------------ */

    private void drawPied(DrawContext ctx) {
        String s = "Oryven Client · Minecraft 1.8.9";
        Draw.centered(ctx, s, RAIL_W + (width - RAIL_W) / 2, height - 20, Draw.alpha(Draw.MUTED, 150));
    }

    /* ------------------------------------------------------------------ */
    /* Briques                                                             */
    /* ------------------------------------------------------------------ */

    private void bouton(DrawContext ctx, String label, int x, int y, int w, int h,
                        int mouseX, int mouseY, boolean primaire, Runnable action) {
        boolean survol = Draw.hover(mouseX, mouseY, x, y, w, h);

        if (primaire) {
            /* Blanc plein, libelle sombre : le bouton Jouer du launcher. */
            Draw.roundRect(ctx, x, y, w, h, 3, survol ? 0xFFFFFFFF : Draw.TEXT);
            int lx = x + w / 2 - Draw.width(label) / 2;
            Draw.textNoShadow(ctx, label, lx, y + (h - 8) / 2, Draw.BG);
        } else {
            Draw.roundRect(ctx, x, y, w, h, 3, survol ? Draw.SURFACE : Draw.BG2);
            Draw.outline(ctx, x, y, w, h, survol ? Draw.MUTED : Draw.LINE);
            Draw.centered(ctx, label, x + w / 2, y + (h - 8) / 2, survol ? Draw.TEXT : Draw.TEXT2);
        }

        hotspots.add(new Hotspot(x, y, w, h, action));
    }

    private void drawNotice(DrawContext ctx) {
        if (notice == null) return;
        if (System.currentTimeMillis() > noticeUntil) { notice = null; return; }
        Draw.centered(ctx, notice, RAIL_W + (width - RAIL_W) / 2, height - 34, Draw.ACCENT_T);
    }

    private void montrerNotice(String s) {
        notice = s;
        noticeUntil = System.currentTimeMillis() + 3000;
    }

    /* ------------------------------------------------------------------ */
    /* Actions                                                             */
    /* ------------------------------------------------------------------ */

    private void retour() {
        /* On revient au menu Oryven, jamais au TitleScreen d'origine :
           TitleScreenSwapper le remplacerait aussitot. */
        this.client.setScreen(parent != null ? parent : new EverGreenScreen(null));
    }

    private void rejoindre(String addr) {
        try {
            String hote = AdresseServeur.hote(addr);
            int port = AdresseServeur.port(addr);
            if (hote == null || hote.length() == 0) {
                montrerNotice("Adresse illisible : " + addr);
                return;
            }
            this.client.setScreen(new ConnectScreen(this, this.client, hote, port));
        } catch (Throwable t) {
            /* Une connexion qui echoue ne doit pas emporter l'ecran. */
            EverGreenModsEntrypoint.LOGGER.warn(
                "Connexion a " + addr + " impossible : " + t.getClass().getName()
                + " — " + t.getMessage());
            montrerNotice("Connexion impossible. Voir le journal.");
        }
    }

    /* ------------------------------------------------------------------ */
    /* Entrees                                                             */
    /* ------------------------------------------------------------------ */

    @Override
    protected void mouseClicked(int mouseXReel, int mouseYReel, int button) {
        /* Les clics arrivent dans le repere du jeu, l'ecran est dessine dans
           le repere agrandi : sans conversion ils tomberaient a cote. */
        final float f = Echelle.facteur(this.width);
        final int mouseX = Echelle.virtuel(mouseXReel, f);
        final int mouseY = Echelle.virtuel(mouseYReel, f);
        if (button != 0) return;

        for (Hotspot h : hotspots) {
            if (Draw.hover(mouseX, mouseY, h.x, h.y, h.w, h.h)) {
                try {
                    h.action.run();
                } catch (Throwable t) {
                    EverGreenModsEntrypoint.LOGGER.warn(
                        "Action du menu multijoueur en echec : " + t.getMessage());
                }
                return;
            }
        }
        /* Un clic dans le vide rend le clavier au jeu. */
        if (!servers.isEmpty()) saisieActive = false;
    }

    /** Molette : la liste des serveurs defile (voir Molette). */
    @Override
    public void handleMouse() {
        super.handleMouse();
        defiler(Molette.crans());
    }

    public void defiler(int crans) {
        if (crans == 0) return;
        offset -= crans;
        if (offset < 0) offset = 0;
        int max = Math.max(0, servers.size() - railVisibles());
        if (offset > max) offset = max;
    }
}
