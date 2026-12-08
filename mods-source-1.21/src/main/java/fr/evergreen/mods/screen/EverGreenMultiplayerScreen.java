package fr.evergreen.mods.screen;

import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.StatutServeurs;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.screen.multiplayer.ConnectScreen;
import net.minecraft.client.gui.screen.multiplayer.MultiplayerScreen;
import net.minecraft.client.network.ServerAddress;
import net.minecraft.client.network.ServerInfo;
import net.minecraft.text.Text;

import java.util.ArrayList;
import java.util.List;

/**
 * Les serveurs du launcher, listes en jeu — et geres en jeu.
 *
 * ------------------------------------------------------------------------
 * Une seule liste, et c'est le point
 * ------------------------------------------------------------------------
 *
 * Les adresses viennent de `ModManager.servers()`, donc du config.json du
 * launcher. Ajouter ou retirer ICI passe par l'API locale du launcher
 * (`ModManager.ajouterServeur` / `retirerServeur`), qui ecrit ce fichier :
 * l'onglet Serveurs du launcher suit, sans synchronisation ni import.
 * Minecraft garde son `servers.dat` ; le bouton « Liste du jeu » y mene.
 *
 * ------------------------------------------------------------------------
 * Ce qui a change le 06/12/2026
 * ------------------------------------------------------------------------
 *
 * L'ecran ne savait que lister et rejoindre : une liste vide renvoyait au
 * launcher, et rien ne retirait un serveur. Il reprend maintenant la
 * disposition de la 1.8.9 — colonne des serveurs a gauche (nom et adresse),
 * panneau du serveur choisi a droite, un seul bouton plein (Rejoindre, en
 * blanc), champ d'ajout toujours present, retrait en deux clics.
 *
 * ------------------------------------------------------------------------
 * Pas de mesure de latence en jeu, dans AUCUN des deux arbres
 * ------------------------------------------------------------------------
 *
 * Elle ouvrirait une connexion par serveur depuis le fil de rendu. Le
 * launcher la mesure deja et l'affiche dans son onglet Serveurs.
 * `tests/menus-deux-arbres.test.js` tient la symetrie des deux ecrans.
 */
public class EverGreenMultiplayerScreen extends Screen {

    private static final int PAD = 24;
    private static final int RAIL_W = 196;
    private static final int TILE = 34;
    private static final int TILE_GAP = 2;
    private static final int LISTE_Y = 64;
    private static final int CHAMP_H = 26;

    private final Screen parent;
    private final List<Hotspot> hotspots = new ArrayList<>();

    private record Hotspot(int x, int y, int w, int h, Runnable action) {
    }

    /* Relue a l'ouverture et apres chaque ajout ou retrait, pas a chaque
       image : relire le disque soixante fois par seconde pour obtenir la
       meme liste serait du gaspillage pur. */
    private List<String> serveurs = List.of();

    private int offset = 0;
    private int selection = -1;

    private String saisie = "";
    private boolean saisieActive = false;

    private int retraitArme = -1;
    private long retraitJusqua = 0;

    private String notice = null;
    private long noticeJusqua = 0;

    public EverGreenMultiplayerScreen(Screen parent) {
        super(Text.literal("Serveurs Oryven"));
        this.parent = parent;
    }

    @Override
    public boolean shouldPause() {
        return true;
    }

    @Override
    protected void init() {
        relire();
        if (serveurs.isEmpty()) saisieActive = true;
    }

    private void relire() {
        try {
            serveurs = ModManager.servers();
        } catch (Throwable t) {
            /* Une configuration illisible donne une liste vide, et l'ecran
               propose d'ajouter — exact et utilisable. */
            serveurs = List.of();
        }
        if (selection >= serveurs.size()) selection = serveurs.size() - 1;
        if (selection < 0 && !serveurs.isEmpty()) selection = 0;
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
            /* Restaures dans un finally : le reste du jeu lit ces deux
               champs, y compris apres une exception. */
            this.width = largeurReelle;
            this.height = hauteurReelle;
            Echelle.sortir(ctx, f);
        }
    }

    private void dessiner(DrawContext ctx, int mouseX, int mouseY) {
        hotspots.clear();
        if (retraitArme >= 0 && System.currentTimeMillis() > retraitJusqua) retraitArme = -1;

        /* La video de fond des menus, voilee : la page reste lisible. */
        FondMenu.dessiner(ctx, width, height, 170);
        int marge = Math.max(40, width / 8);
        Draw.hGradient(ctx, width - marge, 0, marge, height,
                       Draw.alpha(0xFF000000, 0), Draw.alpha(0xFF000000, 70));

        StatutServeurs.rafraichir(false);
        drawRail(ctx, mouseX, mouseY);
        drawEntete(ctx);
        drawPanneau(ctx, mouseX, mouseY);

        Draw.centered(ctx, "Oryven Client · Minecraft 1.21.11",
                      RAIL_W + (width - RAIL_W) / 2, height - 20, Draw.alpha(Draw.MUTED, 150));
        if (notice != null) {
            if (System.currentTimeMillis() > noticeJusqua) notice = null;
            else Draw.centered(ctx, notice, RAIL_W + (width - RAIL_W) / 2, height - 34, Draw.ACCENT_T);
        }
    }

    private int railVisibles() {
        int dispo = height - LISTE_Y - TILE - 24;
        return dispo <= 0 ? 0 : Math.max(0, dispo / (TILE + TILE_GAP));
    }

    private void drawRail(DrawContext ctx, int mouseX, int mouseY) {
        Draw.rect(ctx, 0, 0, RAIL_W, height, Draw.alpha(Draw.BG2, 200));
        Draw.rect(ctx, RAIL_W - 1, 0, 1, height, Draw.LINE);

        Draw.text(ctx, "SERVEURS", 14, 26, Draw.MUTED);
        String n = String.valueOf(serveurs.size());
        Draw.text(ctx, n, RAIL_W - 14 - Draw.width(n), 26, Draw.MUTED);
        Draw.rect(ctx, 14, 42, RAIL_W - 28, 1, Draw.LINE);

        final int visibles = railVisibles();
        int max = Math.max(0, serveurs.size() - visibles);
        if (offset > max) offset = max;
        if (offset < 0) offset = 0;

        int y = LISTE_Y;
        final int w = RAIL_W - 16;
        for (int i = offset; i < serveurs.size() && i < offset + visibles; i++) {
            final int index = i;
            final String adresse = serveurs.get(i);
            boolean survol = Draw.hover(mouseX, mouseY, 8, y, w, TILE);
            boolean choisi = index == selection;
            if (choisi) {
                Draw.roundRect(ctx, 8, y, w, TILE, 3, Draw.SURFACE);
                Draw.rect(ctx, 8, y + 6, 2, TILE - 12, Draw.TEXT);
            } else if (survol) {
                Draw.roundRect(ctx, 8, y, w, TILE, 3, Draw.alpha(Draw.SURFACE, 150));
            }
            Draw.text(ctx, Draw.truncate(motCle(adresse), w - 20), 18, y + 7,
                      choisi ? Draw.TEXT : Draw.TEXT2);
            Draw.textNoShadow(ctx, Draw.truncate(adresse, w - 20), 18, y + 19, Draw.MUTED);
            int point = Ui.couleurServeur(adresse);
            if (point != 0) Draw.rect(ctx, 8 + w - 12, y + 8, 5, 5, point);
            hotspots.add(new Hotspot(8, y, w, TILE, () -> {
                selection = index;
                retraitArme = -1;
            }));
            y += TILE + TILE_GAP;
        }
        if (offset > 0) Draw.centered(ctx, "▲", RAIL_W / 2, LISTE_Y - 14, Draw.MUTED);
        if (offset + visibles < serveurs.size()) Draw.centered(ctx, "▼", RAIL_W / 2, y + 2, Draw.MUTED);

        int ay = Math.min(y + 14, height - TILE - 16);
        boolean survol = Draw.hover(mouseX, mouseY, 8, ay, w, TILE);
        if (survol || saisieActive) Draw.roundRect(ctx, 8, ay, w, TILE, 3, Draw.SURFACE);
        Draw.text(ctx, "+  Ajouter un serveur", 18, ay + (TILE - 8) / 2,
                  saisieActive ? Draw.TEXT : Draw.TEXT2);
        hotspots.add(new Hotspot(8, ay, w, TILE, () -> saisieActive = true));
    }

    private void drawEntete(DrawContext ctx) {
        int x = RAIL_W + PAD;
        Draw.text(ctx, "MULTIJOUEUR", x, 24, Draw.ACCENT_T);
        String sous = serveurs.isEmpty()
            ? "Aucun serveur pour l'instant"
            : serveurs.size() + (serveurs.size() > 1 ? " serveurs" : " serveur")
              + "  ·  la meme liste que le launcher";
        Draw.text(ctx, sous, x, 40, Draw.TEXT2);

        String pseudo = ModManager.pseudo();
        if (pseudo != null && !pseudo.isEmpty()) {
            int pw = Draw.largeurPastilleCompte(pseudo, true);
            Draw.pastilleCompte(ctx, width - PAD - pw, 20, 26, pseudo, true);
        }
        Draw.rect(ctx, x, 60, Math.max(0, width - x - PAD), 1, Draw.LINE);
    }

    private void drawPanneau(DrawContext ctx, int mouseX, int mouseY) {
        final int x = RAIL_W + PAD;
        final int w = Math.max(160, Math.min(560, width - x - PAD));
        final int y = 80;

        if (serveurs.isEmpty()) {
            Draw.text(ctx, "Ajoute ton premier serveur", x, y + 4, Draw.TEXT);
            Draw.textNoShadow(ctx, "Tape son adresse puis Entree, par exemple play.hypixel.net.",
                              x, y + 20, Draw.MUTED);
            Draw.textNoShadow(ctx, "Il apparaitra aussi dans l'onglet Serveurs du launcher.",
                              x, y + 32, Draw.MUTED);
            drawAjout(ctx, x, y + 52, w, mouseX, mouseY);
            final int by = y + 52 + CHAMP_H + 12;
            bouton(ctx, "Retour", x, by, 96, 24, mouseX, mouseY, () -> this.client.setScreen(parent));
            bouton(ctx, "Liste du jeu", x + 102, by, 110, 24, mouseX, mouseY,
                   () -> this.client.setScreen(new MultiplayerScreen(this)));
            return;
        }

        if (selection < 0 || selection >= serveurs.size()) selection = 0;
        final String adresse = serveurs.get(selection);

        Draw.text(ctx, Draw.truncate(motCle(adresse), w), x, y + 4, Draw.TEXT);
        Draw.textNoShadow(ctx, Draw.truncate(adresse, w), x, y + 20, Draw.TEXT2);
        Ui.ligneServeur(ctx, x, y + 32, w, adresse);

        /* L'action principale : pleine, BLANCHE, seule de son espece. */
        final int by = y + 60;
        boolean survolJ = Draw.hover(mouseX, mouseY, x, by, w, 36);
        Draw.roundRect(ctx, x, by, w, 36, 3, survolJ ? 0xFFFFFFFF : Draw.TEXT);
        String j = "Rejoindre";
        Draw.textNoShadow(ctx, j, x + w / 2 - Draw.width(j) / 2, by + 14, Draw.BG);
        hotspots.add(new Hotspot(x, by, w, 36, () -> rejoindre(adresse)));

        final int sy = by + 44;
        final int sw = (w - 18) / 4;
        bouton(ctx, retraitArme == selection ? "Confirmer ?" : "Retirer", x, sy, sw, 24,
               mouseX, mouseY, () -> retirer(adresse));
        bouton(ctx, "Actualiser", x + (sw + 6), sy, sw, 24, mouseX, mouseY, () -> {
            ModManager.loadConfig();
            relire();
            StatutServeurs.rafraichir(true);
            montrer(serveurs.size() + " serveur(s) charge(s) depuis le launcher.");
        });
        bouton(ctx, "Liste du jeu", x + (sw + 6) * 2, sy, sw, 24, mouseX, mouseY,
               () -> this.client.setScreen(new MultiplayerScreen(this)));
        bouton(ctx, "Retour", x + (sw + 6) * 3, sy, w - (sw + 6) * 3, 24, mouseX, mouseY,
               () -> this.client.setScreen(parent));

        final int ay = sy + 40;
        Draw.rect(ctx, x, ay, w, 1, Draw.LINE);
        Draw.text(ctx, "Ajouter un serveur", x, ay + 12, Draw.TEXT2);
        drawAjout(ctx, x, ay + 28, w, mouseX, mouseY);
    }

    private void drawAjout(DrawContext ctx, int x, int y, int w, int mouseX, int mouseY) {
        final int bw = 86;
        final int cw = w - bw - 6;
        boolean survol = Draw.hover(mouseX, mouseY, x, y, cw, CHAMP_H);
        Draw.roundRect(ctx, x, y, cw, CHAMP_H, 3, Draw.BG2);
        Draw.outline(ctx, x, y, cw, CHAMP_H,
                     saisieActive ? Draw.ACCENT : (survol ? Draw.MUTED : Draw.LINE));

        String affiche = saisie.isEmpty() ? "adresse du serveur" : saisie;
        Draw.textNoShadow(ctx, Draw.truncate(affiche, cw - 14), x + 7, y + (CHAMP_H - 8) / 2,
                          saisie.isEmpty() ? Draw.MUTED : Draw.TEXT);
        if (saisieActive && (System.currentTimeMillis() / 500) % 2 == 0) {
            int cx = x + 7 + (saisie.isEmpty() ? 0 : Draw.width(Draw.truncate(saisie, cw - 14))) + 1;
            Draw.rect(ctx, cx, y + 5, 1, CHAMP_H - 10, Draw.ACCENT_T);
        }
        hotspots.add(new Hotspot(x, y, cw, CHAMP_H, () -> saisieActive = true));
        bouton(ctx, "Ajouter", x + cw + 6, y, bw, CHAMP_H, mouseX, mouseY, this::validerAjout);
    }

    private void bouton(DrawContext ctx, String label, int x, int y, int w, int h,
                        int mouseX, int mouseY, Runnable action) {
        boolean survol = Draw.hover(mouseX, mouseY, x, y, w, h);
        Draw.roundRect(ctx, x, y, w, h, 3, survol ? Draw.SURFACE : Draw.BG2);
        Draw.outline(ctx, x, y, w, h, survol ? Draw.MUTED : Draw.LINE);
        Draw.centered(ctx, label, x + w / 2, y + (h - 8) / 2, survol ? Draw.TEXT : Draw.TEXT2);
        hotspots.add(new Hotspot(x, y, w, h, action));
    }

    /* ------------------------------------------------------------------ */
    /* Actions                                                             */
    /* ------------------------------------------------------------------ */

    private void montrer(String s) {
        notice = s;
        noticeJusqua = System.currentTimeMillis() + 3000;
    }

    private void validerAjout() {
        String adresse = saisie.trim();
        if (adresse.isEmpty()) {
            saisieActive = true;
            montrer("Saisis une adresse avant d'ajouter.");
            return;
        }
        String erreur = ModManager.ajouterServeur(adresse);
        if (erreur != null) {
            montrer(erreur);
            return;
        }
        relire();
        int i = serveurs.indexOf(adresse);
        if (i >= 0) selection = i;
        saisie = "";
        saisieActive = false;
        montrer(motCle(adresse) + " ajoute a ta liste.");
    }

    /** Retrait en deux clics : le premier arme pour quatre secondes. */
    private void retirer(String adresse) {
        long maintenant = System.currentTimeMillis();
        if (retraitArme != selection || maintenant > retraitJusqua) {
            retraitArme = selection;
            retraitJusqua = maintenant + 4000;
            return;
        }
        retraitArme = -1;
        String erreur = ModManager.retirerServeur(adresse);
        if (erreur != null) {
            montrer(erreur);
            return;
        }
        relire();
        if (serveurs.isEmpty()) saisieActive = true;
        montrer(motCle(adresse) + " retire de ta liste.");
    }

    /**
     * Rejoint un serveur. `ServerAddress.parse` accepte « hote » comme
     * « hote:port » : la meme analyse que l'ecran du jeu.
     */
    private void rejoindre(String adresse) {
        if (this.client == null || adresse == null || adresse.isBlank()) return;
        try {
            ServerInfo infos = new ServerInfo(adresse, adresse, ServerInfo.ServerType.OTHER);
            ConnectScreen.connect(this, this.client, ServerAddress.parse(adresse),
                                  infos, false, null);
        } catch (Throwable t) {
            /* Une adresse illisible ne doit pas emporter l'ecran. */
            this.client.setScreen(this);
            montrer("Connexion impossible a " + adresse + ".");
        }
    }

    /**
     * Le mot qui identifie le serveur : « play.hypixel.net:25565 » donne
     * « Hypixel ». Meme regle que AdresseServeur.motCle() en 1.8.9, en
     * court : cet arbre n'a pas la classe, et l'IPv6 entre crochets y est
     * simplement montree telle quelle.
     */
    static String motCle(String adresse) {
        if (adresse == null) return "";
        String h = adresse.trim();
        if (h.startsWith("[")) return h;
        int deuxPoints = h.lastIndexOf(':');
        if (deuxPoints > 0) h = h.substring(0, deuxPoints);
        String bas = h.toLowerCase(java.util.Locale.ROOT);
        for (String p : new String[] {"play.", "mc.", "join.", "server.", "serveur.", "eu.", "fr.", "www."}) {
            if (bas.startsWith(p)) { h = h.substring(p.length()); break; }
        }
        int point = h.indexOf('.');
        if (point > 0) h = h.substring(0, point);
        if (h.isEmpty()) return adresse;
        return Character.toUpperCase(h.charAt(0)) + h.substring(1);
    }

    /* ------------------------------------------------------------------ */
    /* Entrees                                                             */
    /* ------------------------------------------------------------------ */

    /* La 1.21.11 passe un objet `Click` : signature reprise d'un ecran de cet
       arbre qui compile (EverGreenAmisScreen), pas devinee. */
    @Override
    public boolean mouseClicked(net.minecraft.client.gui.Click click, boolean doubleClic) {
        if (click.button() != 0) return super.mouseClicked(click, doubleClic);

        final float f = Echelle.facteur(this.width);
        final int mx = (int) (click.x() / f);
        final int my = (int) (click.y() / f);

        /* A l'envers : la derniere zone posee est celle du dessus. */
        for (int i = hotspots.size() - 1; i >= 0; i--) {
            Hotspot h = hotspots.get(i);
            if (mx >= h.x() && mx < h.x() + h.w() && my >= h.y() && my < h.y() + h.h()) {
                try {
                    h.action().run();
                } catch (Throwable t) {
                    montrer("Action impossible.");
                }
                return true;
            }
        }
        if (!serveurs.isEmpty()) saisieActive = false;
        return super.mouseClicked(click, doubleClic);
    }

    @Override
    public boolean charTyped(net.minecraft.client.input.CharInput input) {
        if (!saisieActive) return false;
        char c = input.codepoint() < Character.MIN_SUPPLEMENTARY_CODE_POINT
               ? (char) input.codepoint() : 0;
        /* 120 signes, la borne de l'API locale ; pas d'espace ni de
           caractere de controle dans une adresse. */
        if (saisie.length() < 120 && c > ' ' && c != 127) saisie += c;
        return true;
    }

    @Override
    public boolean keyPressed(net.minecraft.client.input.KeyInput input) {
        final int code = input.key();
        if (saisieActive) {
            if (code == 259) {                                  // Retour arriere
                if (!saisie.isEmpty()) saisie = saisie.substring(0, saisie.length() - 1);
                return true;
            }
            if (code == 257 || code == 335) {                   // Entree
                validerAjout();
                return true;
            }
            if (code == 256) {                                  // Echap rend d'abord le champ
                saisieActive = false;
                return true;
            }
        }
        return super.keyPressed(input);
    }

    /* Echap hors saisie : retour au menu Oryven, pas a un ecran vide. */
    @Override
    public void close() {
        if (this.client != null) this.client.setScreen(parent);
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
}
