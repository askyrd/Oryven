package fr.evergreen.mods.screen;

import fr.evergreen.mods.AmisEverGreen;
import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.LauncherEverGreen;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.text.Text;

import java.util.ArrayList;
import java.util.List;

/**
 * Les amis, gerables sans quitter la partie.
 *
 * ------------------------------------------------------------------------
 * Pourquoi cet ecran existe en 1.21
 * ------------------------------------------------------------------------
 *
 * L'entree « Amis » du menu OUVRAIT le launcher. C'etait defendable pour la
 * boutique — catalogue, portefeuille, barrage de licence, apercu 3D : une
 * seconde boutique a maintenir aurait ete celle qu'on oublie de corriger.
 *
 * Les amis, non. La liste tient en un pseudo et un point de presence, les
 * actions en trois routes, et le geste est frequent : accepter une demande
 * pendant une partie ne devrait pas demander de basculer de fenetre, encore
 * moins de quitter le plein ecran. La 1.8.9 le faisait deja ; c'est la 1.21
 * qui etait en retard.
 *
 * ------------------------------------------------------------------------
 * Ce qui ne traverse jamais
 * ------------------------------------------------------------------------
 *
 * Les identifiants d'amitie. On nomme une PERSONNE, et le launcher retrouve
 * la relation dans sa propre liste — voir AmisEverGreen. Un jeton local vole
 * ne permet donc d'agir que sur les relations reelles du joueur.
 *
 * ------------------------------------------------------------------------
 * Rien ne bloque le rendu
 * ------------------------------------------------------------------------
 *
 * Chargement et actions tournent sur un fil demon ; l'ecran range le
 * resultat dans un champ volatile et le dessine au prochain rendu. Une
 * requete qui traine ralentit la liste, jamais l'image.
 */
public class EverGreenAmisScreen extends Screen {

    private static final int PAD = 24;
    private static final int ROW_H = 22;
    private static final int ROW_GAP = 3;

    private final Screen parent;
    private final List<Hotspot> hotspots = new ArrayList<>();

    private record Hotspot(int x, int y, int w, int h, Runnable action) {
    }

    /* Volatile : ecrit par le fil des amis, lu par le fil de rendu. Sans
       cela, le rendu pourrait continuer de voir l'ancienne valeur — une
       liste qui ne se rafraichit jamais, sans raison visible. */
    private volatile AmisEverGreen.Resultat resultat = null;
    private volatile boolean chargement = true;

    private String saisie = "";
    private boolean saisieActive = false;

    private String notice = null;
    private long noticeUntil = 0;

    private int offset = 0;

    public EverGreenAmisScreen(Screen parent) {
        super(Text.literal("Amis Oryven"));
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
        AmisEverGreen.charger((r) -> {
            resultat = r;
            chargement = false;
        });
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

        /* La video de fond des menus, voilee : la page reste lisible. */
        FondMenu.dessiner(ctx, width, height, 170);
        drawEntete(ctx);
        drawAjout(ctx, mouseX, mouseY);
        drawCorps(ctx, mouseX, mouseY);
        drawPied(ctx, mouseX, mouseY);
    }

    private void drawEntete(DrawContext ctx) {
        Draw.text(ctx, "AMIS", PAD, PAD, Draw.TEXT);

        final AmisEverGreen.Resultat r = resultat;
        String sous;
        if (chargement) {
            sous = "Chargement…";
        } else if (r == null || r.erreur() != null) {
            sous = r == null ? "Liste indisponible." : r.erreur();
        } else {
            int enLigne = 0;
            for (AmisEverGreen.Ami a : r.amis()) if (a.enLigne()) enLigne++;
            sous = r.amis().size() + " ami(s)  ·  " + enLigne + " en ligne";
            if (r.demandesRecues() > 0) sous += "  ·  " + r.demandesRecues() + " demande(s)";
        }
        Draw.text(ctx, sous, PAD, PAD + 12, Draw.TEXT2);
        Draw.rect(ctx, PAD, PAD + 26, width - PAD * 2, 1, Draw.LINE);
    }

    /**
     * Le champ d'ajout.
     *
     * Il se clique pour recevoir la frappe, au lieu d'ecouter en permanence
     * comme l'ecran des mods. La difference est voulue : la-bas toute frappe
     * FILTRE, geste sans consequence ; ici elle prepare un envoi a quelqu'un.
     * Un « e » tape par reflexe pour fermer l'inventaire ne doit pas commencer
     * a ecrire un pseudo.
     */
    private void drawAjout(DrawContext ctx, int mouseX, int mouseY) {
        final int y = PAD + 34;
        final int bw = 86;
        final int cw = Math.min(260, width - PAD * 2 - bw - 8);

        boolean survolChamp = Draw.hover(mouseX, mouseY, PAD, y, cw, 16);
        Draw.roundRect(ctx, PAD, y, cw, 16, 2, Draw.alpha(Draw.BG, 170));
        Draw.outline(ctx, PAD, y, cw, 16,
            saisieActive ? Draw.ACCENT_T : (survolChamp ? Draw.TEXT2 : Draw.LINE));

        String affiche = saisie.isEmpty() ? "pseudo a ajouter…" : saisie;
        Draw.text(ctx, Draw.truncate(affiche, cw - 12), PAD + 6, y + 4,
                  saisie.isEmpty() ? Draw.MUTED : Draw.TEXT);

        if (saisieActive && (System.currentTimeMillis() / 500) % 2 == 0) {
            int cx = PAD + 6 + Draw.width(Draw.truncate(saisie, cw - 12)) + 1;
            Draw.rect(ctx, cx, y + 3, 1, 10, Draw.TEXT);
        }
        hotspots.add(new Hotspot(PAD, y, cw, 16, () -> saisieActive = true));

        final int bx = PAD + cw + 8;
        boolean survol = Draw.hover(mouseX, mouseY, bx, y, bw, 16);
        boolean actif = !saisie.trim().isEmpty();
        Draw.roundRect(ctx, bx, y, bw, 16, 2,
            actif && survol ? Draw.alpha(Draw.SURFACE, 235) : Draw.alpha(Draw.BG2, 190));
        Draw.outline(ctx, bx, y, bw, 16, actif ? Draw.ACCENT_T : Draw.LINE);
        Draw.centered(ctx, "AJOUTER", bx + bw / 2, y + 4, actif ? Draw.TEXT : Draw.MUTED);
        if (actif) hotspots.add(new Hotspot(bx, y, bw, 16, this::envoyerDemande));
    }

    private void envoyerDemande() {
        final String nom = saisie.trim();
        if (nom.isEmpty()) return;
        saisie = "";
        saisieActive = false;
        montrer("Demande envoyee a " + nom + "…");
        AmisEverGreen.demander(nom, (err) -> {
            montrer(err == null ? "Demande envoyee a " + nom + "." : err);
            if (err == null) recharger();
        });
    }

    /* ------------------------------------------------------------------ */

    private int listeY() {
        return PAD + 60;
    }

    private void drawCorps(DrawContext ctx, int mouseX, int mouseY) {
        final AmisEverGreen.Resultat r = resultat;

        if (chargement && r == null) {
            Draw.centered(ctx, "Chargement de la liste…", width / 2, listeY() + 20, Draw.MUTED);
            return;
        }
        if (r == null) return;

        if (r.erreur() != null) {
            /* L'erreur EXACTE, pas « une erreur est survenue » : « lance le
               jeu depuis EverGreen » et « connecte-toi avec Microsoft »
               appellent deux gestes differents. */
            Draw.centered(ctx, r.erreur(), width / 2, listeY() + 20, Draw.WARN);
            return;
        }

        /* Les lignes a plat : demandes d'abord — ce sont elles qui attendent
           une reponse — puis les amis. Un en-tete compte comme une ligne,
           sans quoi le defilement couperait un groupe de son titre. */
        List<Object[]> lignes = new ArrayList<>();
        if (r.demandesRecues() > 0) {
            lignes.add(new Object[] { "titre", "DEMANDES RECUES", null });
            for (String p : r.demandes()) lignes.add(new Object[] { "demande", p, null });
        }
        lignes.add(new Object[] { "titre", "MES AMIS", null });
        if (r.amis().isEmpty()) {
            lignes.add(new Object[] { "vide", "Personne pour l'instant.", null });
        } else {
            for (AmisEverGreen.Ami a : r.amis()) lignes.add(new Object[] { "ami", a.pseudo(), a });
        }

        final int dispo = height - listeY() - 34;
        final int visibles = Math.max(1, dispo / (ROW_H + ROW_GAP));

        int max = Math.max(0, lignes.size() - visibles);
        if (offset > max) offset = max;
        if (offset < 0) offset = 0;

        int y = listeY();
        for (int i = offset; i < lignes.size() && i < offset + visibles; i++) {
            Object[] l = lignes.get(i);
            switch ((String) l[0]) {
                case "titre" -> {
                    Draw.text(ctx, (String) l[1], PAD, y + 6, Draw.ACCENT_T);
                    Draw.rect(ctx, PAD, y + ROW_H - 4, width - PAD * 2, 1,
                              Draw.alpha(Draw.LINE, 120));
                }
                case "vide" -> Draw.text(ctx, (String) l[1], PAD, y + 6, Draw.MUTED);
                case "demande" -> drawDemande(ctx, (String) l[1], y, mouseX, mouseY);
                default -> drawAmi(ctx, (AmisEverGreen.Ami) l[2], y, mouseX, mouseY);
            }
            y += ROW_H + ROW_GAP;
        }

        if (lignes.size() > visibles) {
            String pos = (offset + 1) + "-" + Math.min(lignes.size(), offset + visibles)
                       + " / " + lignes.size();
            Draw.text(ctx, pos, width - PAD - Draw.width(pos), PAD + 12, Draw.MUTED);
        }
    }

    private void drawDemande(DrawContext ctx, String pseudo, int y, int mouseX, int mouseY) {
        final int w = width - PAD * 2;
        Draw.roundRect(ctx, PAD, y, w, ROW_H, 2, Draw.alpha(Draw.BG2, 210));
        Draw.rect(ctx, PAD, y, 2, ROW_H, Draw.WARN);
        Draw.text(ctx, Draw.truncate(pseudo, w - 170), PAD + 10, y + 7, Draw.TEXT);

        bouton(ctx, PAD + w - 150, y + 3, 70, "ACCEPTER", mouseX, mouseY, Draw.ACCENT_T,
            () -> repondre(pseudo, "accept", "Demande de " + pseudo + " acceptee."));
        bouton(ctx, PAD + w - 76, y + 3, 68, "REFUSER", mouseX, mouseY, Draw.LINE,
            () -> repondre(pseudo, "decline", "Demande de " + pseudo + " refusee."));
    }

    private void drawAmi(DrawContext ctx, AmisEverGreen.Ami a, int y, int mouseX, int mouseY) {
        final int w = width - PAD * 2;
        Draw.roundRect(ctx, PAD, y, w, ROW_H, 2, Draw.alpha(Draw.BG2, 160));

        /* Le point de presence AVANT le pseudo : c'est l'information qu'on
           vient chercher, et la lire suppose de ne pas parcourir la ligne. */
        Draw.rect(ctx, PAD + 8, y + ROW_H / 2 - 2, 4, 4,
                  a.enLigne() ? Draw.ACCENT_T : Draw.alpha(Draw.LINE, 200));
        Draw.text(ctx, Draw.truncate(a.pseudo(), w - 200), PAD + 18, y + 7,
                  a.enLigne() ? Draw.TEXT : Draw.TEXT2);

        if (!a.enLigne()) {
            String m = "hors ligne";
            Draw.text(ctx, m, PAD + w - 140 - Draw.width(m), y + 7, Draw.MUTED);
        }

        /* Le chat avec cet ami : ouvre la conversation, sans quitter la partie. */
        bouton(ctx, PAD + w - 130, y + 3, 50, "CHAT", mouseX, mouseY, Draw.ACCENT_T,
            () -> this.client.setScreen(new EverGreenChatScreen(this, a.uuid(), a.pseudo(), a.enLigne())));

        bouton(ctx, PAD + w - 76, y + 3, 68, "RETIRER", mouseX, mouseY, Draw.LINE,
            () -> AmisEverGreen.retirer(a.pseudo(), (err) -> {
                montrer(err == null ? a.pseudo() + " retire de ta liste." : err);
                if (err == null) recharger();
            }));
    }

    private void repondre(String pseudo, String action, String succes) {
        AmisEverGreen.repondre(pseudo, action, (err) -> {
            montrer(err == null ? succes : err);
            if (err == null) recharger();
        });
    }

    private void bouton(DrawContext ctx, int x, int y, int w, String libelle,
                        int mouseX, int mouseY, int accent, Runnable action) {
        boolean survol = Draw.hover(mouseX, mouseY, x, y, w, 16);
        Draw.roundRect(ctx, x, y, w, 16, 2,
            survol ? Draw.alpha(Draw.SURFACE, 235) : Draw.alpha(Draw.BG, 170));
        Draw.outline(ctx, x, y, w, 16, survol ? accent : Draw.LINE);
        Draw.centered(ctx, libelle, x + w / 2, y + 4, survol ? Draw.TEXT : Draw.TEXT2);
        hotspots.add(new Hotspot(x, y, w, 16, action));
    }

    /* ------------------------------------------------------------------ */

    private void drawPied(DrawContext ctx, int mouseX, int mouseY) {
        final int by = height - 26;
        Draw.rect(ctx, PAD, by - 8, width - PAD * 2, 1, Draw.LINE);

        if (notice != null) {
            if (System.currentTimeMillis() > noticeUntil) {
                notice = null;
            } else {
                Draw.text(ctx, Draw.truncate(notice, width - PAD * 2 - 240),
                          PAD, by + 4, Draw.WARN);
            }
        }

        if (notice == null) {
            final int aw = 130;
            boolean sv = Draw.hover(mouseX, mouseY, PAD, by, aw, 16);
            Draw.roundRect(ctx, PAD, by, aw, 16, 2,
                sv ? Draw.alpha(Draw.SURFACE, 235) : Draw.alpha(Draw.BG2, 190));
            Draw.outline(ctx, PAD, by, aw, 16, sv ? Draw.WARN : Draw.LINE);
            Draw.centered(ctx, "OUVRIR LE LAUNCHER", PAD + aw / 2, by + 4,
                          sv ? Draw.TEXT : Draw.TEXT2);
            hotspots.add(new Hotspot(PAD, by, aw, 16,
                () -> LauncherEverGreen.ouvrir("friends", this::montrer)));
        }

        final int rw = 84;
        final int rx = width - PAD - rw - 82;
        boolean sr = Draw.hover(mouseX, mouseY, rx, by, rw, 16);
        Draw.roundRect(ctx, rx, by, rw, 16, 2,
            sr ? Draw.alpha(Draw.SURFACE, 235) : Draw.alpha(Draw.BG2, 190));
        Draw.outline(ctx, rx, by, rw, 16, sr ? Draw.ACCENT_T : Draw.LINE);
        Draw.centered(ctx, "ACTUALISER", rx + rw / 2, by + 4, sr ? Draw.TEXT : Draw.TEXT2);
        hotspots.add(new Hotspot(rx, by, rw, 16, this::recharger));

        final int bw = 74;
        final int bx = width - PAD - bw;
        boolean sb = Draw.hover(mouseX, mouseY, bx, by, bw, 16);
        Draw.roundRect(ctx, bx, by, bw, 16, 2,
            sb ? Draw.alpha(Draw.SURFACE, 235) : Draw.alpha(Draw.BG2, 190));
        Draw.outline(ctx, bx, by, bw, 16, sb ? Draw.ACCENT_T : Draw.LINE);
        Draw.centered(ctx, "RETOUR", bx + bw / 2, by + 4, sb ? Draw.TEXT : Draw.TEXT2);
        hotspots.add(new Hotspot(bx, by, bw, 16, () -> this.client.setScreen(parent)));
    }

    private void montrer(String texte) {
        notice = texte;
        noticeUntil = System.currentTimeMillis() + 4000;
    }

    /* ------------------------------------------------------------------ */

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

        /* Un clic hors du champ le rend inactif : sans cela, la frappe
           continuerait d'aller au champ apres avoir clique ailleurs. */
        boolean surChamp = false;

        for (Hotspot h : hotspots) {
            if (mx >= h.x() && mx <= h.x() + h.w() && my >= h.y() && my <= h.y() + h.h()) {
                surChamp = true;
                try {
                    h.action().run();
                } catch (Throwable t) {
                    /* Une action fautive ne doit pas emporter l'ecran : le
                       joueur doit pouvoir revenir au jeu. */
                    EverGreenModsEntrypoint.LOGGER.warn("Action Amis en echec.", t);
                    montrer("Action impossible.");
                }
                return true;
            }
        }
        if (!surChamp) saisieActive = false;
        return super.mouseClicked(click, doubleClic);
    }

    @Override
    public boolean charTyped(net.minecraft.client.input.CharInput input) {
        if (!saisieActive) return false;

        char c = input.codepoint() < Character.MIN_SUPPLEMENTARY_CODE_POINT
               ? (char) input.codepoint() : 0;

        /* Le filtre est celui d'un pseudo Minecraft. Refuser a la frappe
           plutot qu'a l'envoi evite de taper seize caracteres pour apprendre
           qu'un seul ne convenait pas. */
        if (saisie.length() < 16
            && (Character.isLetterOrDigit(c) || c == '_')
            && c < 128) {
            saisie += c;
        }
        return true;
    }

    @Override
    public boolean keyPressed(net.minecraft.client.input.KeyInput input) {
        final int code = input.key();

        if (saisieActive) {
            if (code == 259 && !saisie.isEmpty()) {            // Retour arriere
                saisie = saisie.substring(0, saisie.length() - 1);
                return true;
            }
            if (code == 257 || code == 335) {                  // Entree
                envoyerDemande();
                return true;
            }
            if (code == 256) {                                 // Echap
                /* Echap rend d'abord le champ, et ne ferme l'ecran qu'ensuite :
                   fermer d'un coup ferait perdre une saisie en cours. */
                saisieActive = false;
                saisie = "";
                return true;
            }
        }

        return super.keyPressed(input);
    }

    /* Echap passe par close(), qui par defaut ferme TOUT et rend la partie.
       On revient au menu d'ou l'on vient, comme le bouton Retour. */
    @Override
    public void close() {
        if (this.client != null) this.client.setScreen(parent);
    }
}
