package fr.evergreen.mods.screen;

import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.compat.DrawContext;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.ConnectScreen;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.util.Window;

import java.util.ArrayList;
import java.util.List;

/**
 * Liste de serveurs EverGreen, en remplacement de l'ecran multijoueur de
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
 * C'est volontaire, et c'est le point important de la conception : il n'y a
 * pas deux listes. Un serveur ajoute dans le launcher apparait ici, un
 * serveur retire disparait, sans synchronisation, sans import, sans risque
 * de divergence. Minecraft garde son propre servers.dat de son cote ; on
 * n'y touche pas et on ne le lit pas.
 *
 * ------------------------------------------------------------------------
 * Pas de ping en jeu, et pourquoi
 * ------------------------------------------------------------------------
 *
 * Un vrai ping demanderait MultiplayerServerListPinger, dont ni le nom ni
 * la forme ne sont confirmes pour la 1.8.9, et qui ouvrirait une connexion
 * par serveur depuis le fil de rendu. Le launcher mesure deja la latence,
 * depuis la meme machine, et l'affiche dans son onglet Serveurs.
 *
 * Dupliquer cette mesure ici ajouterait une API incertaine et du reseau sur
 * le fil de rendu pour redire ce qui est deja affiche ailleurs. On s'en
 * passe : l'ecran sert a CHOISIR et a REJOINDRE, ce qui n'a pas besoin de
 * la latence.
 *
 * ------------------------------------------------------------------------
 * Ce qui reste a confirmer
 * ------------------------------------------------------------------------
 *
 * ConnectScreen est la seule API de ce fichier qui ne soit pas deja
 * exercee ailleurs dans le projet (voir le commentaire du bouchon dans
 * tools/make-api-stubs.py). Si son nom ou sa signature differe en 1.8.9,
 * le ./gradlew build la refusera — echec bruyant a la compilation, pas
 * panne muette en jeu.
 */
public class EverGreenMultiplayerScreen extends Screen {

    private static final int PAD = 14;
    private static final int ROW_H = 34;
    private static final int ROW_GAP = 4;

    private final Screen parent;

    private List<String> servers = new ArrayList<String>();
    private int selected = -1;

    /** Premiere ligne affichee, pour les listes plus longues que l'ecran. */
    private int offset = 0;

    private final List<Hotspot> hotspots = new ArrayList<Hotspot>();

    private String notice = null;
    private long noticeUntil = 0;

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
        DrawContext ctx = new DrawContext(new Window(this.client));

        // Reconstruites a chaque image : la fenetre peut etre redimensionnee,
        // et des zones calculees une seule fois deviendraient fausses.
        hotspots.clear();

        Draw.vGradient(ctx, 0, 0, width, height, Draw.BARK, Draw.NEEDLE);

        drawEntete(ctx);
        drawListe(ctx, mouseX, mouseY);
        drawBarreBasse(ctx, mouseX, mouseY);
        drawNotice(ctx);
    }

    private void drawEntete(DrawContext ctx) {
        Draw.rect(ctx, 0, 0, width, 46, Draw.alpha(Draw.BARK, 235));
        Draw.rect(ctx, 0, 45, width, 1, Draw.RULE);

        Draw.text(ctx, "MULTIJOUEUR", PAD, 16, Draw.FROST);
        Draw.text(ctx, "EverGreen Client", PAD, 28, Draw.LICHEN);
        Draw.rect(ctx, PAD, 40, 40, 1, Draw.EMBER);

        String compte = servers.size() + (servers.size() > 1 ? " serveurs" : " serveur");
        Draw.text(ctx, compte, width - PAD - Draw.width(compte), 22, Draw.MUTE);
    }

    /** Hauteur disponible pour la liste, entre l'entete et la barre basse. */
    private int hauteurListe() {
        return height - 46 - 44;
    }

    private int lignesVisibles() {
        int h = hauteurListe();
        if (h <= 0) return 0;
        return Math.max(0, h / (ROW_H + ROW_GAP));
    }

    private void drawListe(DrawContext ctx, int mouseX, int mouseY) {
        if (servers.isEmpty()) {
            String t = "Aucun serveur";
            String s = "Ajoute une adresse dans l'onglet Serveurs du launcher.";
            Draw.centered(ctx, t, width / 2, height / 2 - 10, Draw.FROST);
            Draw.centered(ctx, s, width / 2, height / 2 + 6, Draw.HAZE);
            return;
        }

        int visibles = lignesVisibles();

        /* Borner le defilement ici plutot qu'au moment ou il change : la
           liste peut aussi retrecir (relecture de configuration) ou la
           fenetre s'agrandir, et un offset devenu trop grand afficherait
           une liste vide sans que rien ne l'explique. */
        int maxOffset = Math.max(0, servers.size() - visibles);
        if (offset > maxOffset) offset = maxOffset;
        if (offset < 0) offset = 0;

        int y = 46 + ROW_GAP;
        for (int i = offset; i < servers.size() && i < offset + visibles; i++) {
            drawLigne(ctx, servers.get(i), i, PAD, y, width - PAD * 2, mouseX, mouseY);
            y += ROW_H + ROW_GAP;
        }

        // Reperes de defilement, seulement s'il y a vraiment quelque chose
        // au-dela : une fleche qui ne mene nulle part est un mensonge.
        if (offset > 0) {
            Draw.centered(ctx, "▲", width / 2, 46 + 2, Draw.MUTE);
        }
        if (offset + visibles < servers.size()) {
            Draw.centered(ctx, "▼", width / 2, height - 44 - 10, Draw.MUTE);
        }
    }

    private void drawLigne(DrawContext ctx, final String addr, final int index,
                           int x, int y, int w, int mouseX, int mouseY) {
        boolean survol = Draw.hover(mouseX, mouseY, x, y, w, ROW_H);
        boolean actif = index == selected;

        int fond = actif ? Draw.MOSS : (survol ? Draw.alpha(Draw.MOSS, 170) : Draw.alpha(Draw.NEEDLE, 200));
        Draw.panel(ctx, x, y, w, ROW_H, fond, actif ? Draw.LICHEN : Draw.RULE);

        // Liseré à gauche sur la ligne choisie : repère lisible même pour
        // qui distingue mal les nuances de fond.
        if (actif) Draw.rect(ctx, x, y, 2, ROW_H, Draw.EMBER);

        String nom = AdresseServeur.nomAffiche(addr);
        Draw.text(ctx, Draw.truncate(nom, w - 100), x + 10, y + 9, Draw.FROST);
        Draw.text(ctx, Draw.truncate(addr, w - 100), x + 10, y + 21, Draw.HAZE);

        String action = "Rejoindre";
        int aw = Draw.width(action) + 16;
        int ax = x + w - aw - 8;
        int ay = y + 8;
        boolean survolAction = Draw.hover(mouseX, mouseY, ax, ay, aw, 18);
        Draw.panel(ctx, ax, ay, aw, 18,
                   survolAction ? Draw.alpha(Draw.LICHEN, 40) : Draw.alpha(Draw.BARK, 120),
                   survolAction ? Draw.LICHEN : Draw.RULE);
        Draw.centered(ctx, action, ax + aw / 2, ay + 5,
                      survolAction ? Draw.FROST : Draw.LICHEN_D);

        hotspots.add(new Hotspot(ax, ay, aw, 18, new Runnable() {
            public void run() { rejoindre(addr); }
        }));

        // La ligne entiere selectionne ; le bouton, ajoute AVANT, gagne sur
        // la zone qu'il recouvre (voir mouseClicked : premiere zone touchee).
        hotspots.add(new Hotspot(x, y, w, ROW_H, new Runnable() {
            public void run() { selected = index; }
        }));
    }

    private void drawBarreBasse(DrawContext ctx, int mouseX, int mouseY) {
        int y = height - 44;
        Draw.rect(ctx, 0, y, width, 44, Draw.alpha(Draw.BARK, 235));
        Draw.rect(ctx, 0, y, width, 1, Draw.RULE);

        int bw = 100, bh = 22;
        int by = y + 11;

        bouton(ctx, "Rejoindre", PAD, by, bw, bh, mouseX, mouseY, new Runnable() {
            public void run() {
                if (selected < 0 || selected >= servers.size()) {
                    montrerNotice("Choisis d'abord un serveur dans la liste.");
                    return;
                }
                rejoindre(servers.get(selected));
            }
        });

        bouton(ctx, "Actualiser", PAD + bw + 8, by, bw, bh, mouseX, mouseY, new Runnable() {
            public void run() {
                /* Relit le config.json du launcher. Utile quand le joueur
                   ajoute un serveur dans le launcher sans fermer le jeu :
                   sans ce bouton il faudrait redemarrer Minecraft pour le
                   voir apparaitre. */
                ModManager.loadConfig();
                servers = ModManager.servers();
                selected = -1;
                offset = 0;
                montrerNotice(servers.size() + " serveur(s) charge(s) depuis le launcher.");
            }
        });

        bouton(ctx, "Retour", width - PAD - bw, by, bw, bh, mouseX, mouseY, new Runnable() {
            public void run() { retour(); }
        });
    }

    private void bouton(DrawContext ctx, String label, int x, int y, int w, int h,
                        int mouseX, int mouseY, Runnable action) {
        boolean survol = Draw.hover(mouseX, mouseY, x, y, w, h);
        Draw.panel(ctx, x, y, w, h,
                   survol ? Draw.alpha(Draw.LICHEN, 40) : Draw.alpha(Draw.NEEDLE, 200),
                   survol ? Draw.LICHEN : Draw.RULE);
        Draw.centered(ctx, label, x + w / 2, y + (h - 8) / 2, survol ? Draw.FROST : Draw.LICHEN_D);
        hotspots.add(new Hotspot(x, y, w, h, action));
    }

    private void drawNotice(DrawContext ctx) {
        if (notice == null) return;
        if (System.currentTimeMillis() > noticeUntil) { notice = null; return; }
        Draw.centered(ctx, notice, width / 2, height - 58, Draw.EMBER);
    }

    private void montrerNotice(String s) {
        notice = s;
        noticeUntil = System.currentTimeMillis() + 3000;
    }

    /* ------------------------------------------------------------------ */
    /* Actions                                                             */
    /* ------------------------------------------------------------------ */

    private void retour() {
        /* On revient au menu EverGreen, jamais au TitleScreen d'origine :
           TitleScreenSwapper le remplacerait aussitot, ce qui produirait un
           aller-retour visible. */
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
            /* Une connexion qui echoue ne doit pas emporter l'ecran : le
               joueur doit pouvoir en essayer un autre. */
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
    protected void mouseClicked(int mouseX, int mouseY, int button) {
        if (button != 0) return;

        // Premiere zone touchee : les zones ajoutees en premier gagnent, ce
        // qui met les boutons au-dessus de la ligne qui les porte.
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
    }

    /** Molette : defilement de la liste. */
    public void defiler(int crans) {
        if (crans == 0) return;
        offset -= crans;
        if (offset < 0) offset = 0;
        int max = Math.max(0, servers.size() - lignesVisibles());
        if (offset > max) offset = max;
    }
}
