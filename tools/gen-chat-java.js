"use strict";
/*
 * Genere les sources Java du chat en jeu pour les DEUX arbres de mods
 * (1.8.9 et 1.21) a partir d'un corps commun : seuls changent l'API des
 * ecrans de Minecraft et le type DrawContext. Un seul texte pour la mise en
 * page et le releve evite que les deux divergent.
 *
 *   node tools/gen-chat-java.js
 *
 * Les sources communes (ChatEverGreen, NotifsEverGreen) vivent dans
 * tools/chat-java/ ; le corps et les deux enveloppes de l'ecran sont dans ce
 * fichier.
 *
 * Les fichiers produits sont COMMITES : cet outil sert a les regenerer,
 * pas a les construire a chaque compilation.
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const chat = path.join(__dirname, "chat-java", "ChatEverGreen.java");
const notifs = path.join(__dirname, "chat-java", "NotifsEverGreen.java");
const ARBRES = {
  legacy: path.join(ROOT, "mods-source", "src", "main", "java", "fr", "evergreen", "mods"),
  moderne: path.join(ROOT, "mods-source-1.21", "src", "main", "java", "fr", "evergreen", "mods"),
};

const CORPS = `
    private static final int PAD = 16;
    private static final int CHAMP_H = 24;

    private final Screen parent;
    private final String uuid;
    private final String pseudo;
    private final boolean enLigne;

    /* Publies par les fils de chat, lus par le fil de rendu : volatile, sinon
       rien ne garantit que le rendu voie jamais l'affectation. */
    private volatile List<ChatEverGreen.Message> messages = new ArrayList<ChatEverGreen.Message>();
    private volatile String erreur = null;
    private volatile boolean charge = false;
    private volatile boolean releveEnCours = false;
    private volatile boolean envoiEnCours = false;
    private volatile long dernierReleve = 0;

    private String saisie = "";
    private int defil = 0;                 // messages ignores depuis le plus recent
    private String notice = null;
    private long noticeJusqua = 0;

    private final List<Zone> zones = new ArrayList<Zone>();

    private static final class Zone {
        final int x, y, w, h;
        final Runnable action;
        Zone(int x, int y, int w, int h, Runnable action) {
            this.x = x; this.y = y; this.w = w; this.h = h; this.action = action;
        }
    }

    /** Ce qu'on pose dans un fil : le plus recent en dernier. */
    private static final int MAX_EN_MEMOIRE = 200;

    private void demarrerFil() {
        releveEnCours = true;
        ChatEverGreen.lireFil(uuid, null, new ChatEverGreen.Recepteur<ChatEverGreen.Fil>() {
            public void recevoir(ChatEverGreen.Fil f) {
                erreur = f.erreur;
                if (f.erreur == null) messages = new ArrayList<ChatEverGreen.Message>(f.messages);
                charge = true;
                dernierReleve = System.currentTimeMillis();
                releveEnCours = false;
            }
        });
    }

    /** Un releve doux tant que l'ecran est ouvert : les messages d'ami arrivent seuls. */
    private void releverSiBesoin() {
        if (releveEnCours || !charge) return;
        if (System.currentTimeMillis() - dernierReleve < 2000) return;
        releveEnCours = true;
        final List<ChatEverGreen.Message> actuels = messages;
        final String dernier = actuels.isEmpty() ? null : actuels.get(actuels.size() - 1).id;
        ChatEverGreen.lireFil(uuid, dernier, new ChatEverGreen.Recepteur<ChatEverGreen.Fil>() {
            public void recevoir(ChatEverGreen.Fil f) {
                erreur = f.erreur;
                if (f.erreur == null && !f.messages.isEmpty()) {
                    List<ChatEverGreen.Message> suite = new ArrayList<ChatEverGreen.Message>(messages);
                    for (ChatEverGreen.Message m : f.messages) {
                        boolean connu = false;
                        for (ChatEverGreen.Message x : suite) if (x.id.equals(m.id)) { connu = true; break; }
                        if (!connu) suite.add(m);
                    }
                    while (suite.size() > MAX_EN_MEMOIRE) suite.remove(0);
                    messages = suite;
                }
                dernierReleve = System.currentTimeMillis();
                releveEnCours = false;
            }
        });
    }

    private void envoyer() {
        final String texte = saisie.trim();
        if (texte.length() == 0 || envoiEnCours) return;
        envoiEnCours = true;
        saisie = "";
        ChatEverGreen.envoyer(uuid, texte, new ChatEverGreen.Recepteur<String>() {
            public void recevoir(String err) {
                envoiEnCours = false;
                if (err != null) {
                    /* Le texte revient dans le champ : un message refuse ne se perd pas. */
                    if (saisie.length() == 0) saisie = texte;
                    montrer(err);
                } else {
                    defil = 0;
                    dernierReleve = 0;    // releve tout de suite : le message envoye s'affiche
                }
            }
        });
    }

    private void montrer(String texte) {
        notice = texte;
        noticeJusqua = System.currentTimeMillis() + 4000;
    }

    private void dessiner(DrawContext ctx, int mouseX, int mouseY) {
        zones.clear();
        releverSiBesoin();

        FondMenu.dessiner(ctx, width, height, 170);

        /* En-tete : le nom, et si la personne est en ligne. */
        Draw.text(ctx, Draw.truncate(pseudo, width - PAD * 2), PAD, PAD, Draw.TEXT);
        Draw.text(ctx, enLigne ? "en ligne" : "hors ligne", PAD, PAD + 12, enLigne ? Draw.ACCENT : Draw.MUTED);
        Draw.rect(ctx, PAD, PAD + 26, width - PAD * 2, 1, Draw.LINE);

        final int haut = PAD + 34;
        final int champY = height - 26 - 8 - CHAMP_H - 8;
        final int bas = champY - 8;

        dessinerMessages(ctx, haut, bas);
        dessinerChamp(ctx, mouseX, mouseY, champY);
        dessinerPied(ctx, mouseX, mouseY);
    }

    private void dessinerMessages(DrawContext ctx, int haut, int bas) {
        List<ChatEverGreen.Message> liste = messages;
        if (!charge) {
            Draw.centered(ctx, "Chargement...", width / 2, (haut + bas) / 2 - 4, Draw.MUTED);
            return;
        }
        if (erreur != null && liste.isEmpty()) {
            Draw.centered(ctx, Draw.truncate(erreur, width - PAD * 2), width / 2, (haut + bas) / 2 - 4, Draw.WARN);
            return;
        }
        if (liste.isEmpty()) {
            Draw.centered(ctx, "Aucun message. Dis bonjour !", width / 2, (haut + bas) / 2 - 4, Draw.MUTED);
            return;
        }

        final int largeurMax = Math.max(80, (width - PAD * 2) * 2 / 3);
        int maxDefil = Math.max(0, liste.size() - 1);
        if (defil > maxDefil) defil = maxDefil;
        if (defil < 0) defil = 0;

        /* De bas en haut : le plus recent colle au champ, les autres au-dessus. */
        int y = bas;
        for (int i = liste.size() - 1 - defil; i >= 0; i--) {
            ChatEverGreen.Message m = liste.get(i);
            List<String> lignes = ChatEverGreen.couper(m.texte, largeurMax - 12);
            int bw = 0;
            for (String l : lignes) bw = Math.max(bw, Draw.width(l));
            bw += 12;
            int bh = lignes.size() * 10 + 6;
            y -= bh;
            if (y < haut) break;              // ne dessine pas ce qui sortirait de la zone

            int bx = m.moi ? width - PAD - bw : PAD;
            Draw.roundRect(ctx, bx, y, bw, bh, 3,
                m.moi ? Draw.alpha(Draw.ACCENT, 70) : Draw.alpha(Draw.SURFACE, 225));
            Draw.outline(ctx, bx, y, bw, bh, m.moi ? Draw.alpha(Draw.ACCENT, 160) : Draw.LINE);
            for (int k = 0; k < lignes.size(); k++) {
                Draw.text(ctx, lignes.get(k), bx + 6, y + 4 + k * 10, Draw.TEXT);
            }
            y -= 4;
        }
        if (defil > 0) {
            Draw.centered(ctx, "molette : retour aux derniers messages", width / 2, haut, Draw.MUTED);
        }
    }

    private void dessinerChamp(DrawContext ctx, int mouseX, int mouseY, int y) {
        final int x = PAD;
        final int w = width - PAD * 2;
        final int bw = 80;
        final int cw = w - bw - 6;

        Draw.roundRect(ctx, x, y, cw, CHAMP_H, 2, Draw.alpha(Draw.BG, 220));
        Draw.outline(ctx, x, y, cw, CHAMP_H, Draw.ACCENT_T);

        /* On montre la FIN de la saisie : c'est la ou l'on tape. */
        String vu = saisie;
        while (vu.length() > 0 && Draw.width(vu) > cw - 14) vu = vu.substring(1);
        if (saisie.length() == 0) Draw.text(ctx, "ecris un message… (Entree pour envoyer)", x + 6, y + (CHAMP_H - 8) / 2, Draw.MUTED);
        else Draw.text(ctx, vu, x + 6, y + (CHAMP_H - 8) / 2, Draw.TEXT);
        if ((System.currentTimeMillis() / 500) % 2 == 0) {
            Draw.rect(ctx, x + 6 + Draw.width(vu) + 1, y + 4, 1, CHAMP_H - 8, Draw.ACCENT_T);
        }
        if (saisie.length() > ChatEverGreen.TEXTE_MAX - 60) {
            String n = saisie.length() + "/" + ChatEverGreen.TEXTE_MAX;
            Draw.text(ctx, n, x + cw - 6 - Draw.width(n), y - 10, Draw.MUTED);
        }

        final int bx = x + cw + 6;
        boolean survol = Draw.hover(mouseX, mouseY, bx, y, bw, CHAMP_H);
        Draw.roundRect(ctx, bx, y, bw, CHAMP_H, 2, survol ? Draw.alpha(Draw.SURFACE, 225) : Draw.alpha(Draw.BG2, 210));
        Draw.outline(ctx, bx, y, bw, CHAMP_H, survol ? Draw.ACCENT : Draw.LINE);
        Draw.centered(ctx, envoiEnCours ? "..." : "Envoyer", bx + bw / 2, y + (CHAMP_H - 8) / 2, survol ? Draw.TEXT : Draw.TEXT2);
        zones.add(new Zone(bx, y, bw, CHAMP_H, new Runnable() { public void run() { envoyer(); } }));
    }

    private void dessinerPied(DrawContext ctx, int mouseX, int mouseY) {
        final int by = height - 26;
        Draw.rect(ctx, PAD, by - 8, width - PAD * 2, 1, Draw.LINE);

        if (notice != null) {
            if (System.currentTimeMillis() > noticeJusqua) notice = null;
            else Draw.text(ctx, Draw.truncate(notice, width - PAD * 2 - 90), PAD, by + 4, Draw.WARN);
        }

        final int bw = 74;
        final int bx = width - PAD - bw;
        boolean survol = Draw.hover(mouseX, mouseY, bx, by, bw, 16);
        Draw.roundRect(ctx, bx, by, bw, 16, 2, survol ? Draw.alpha(Draw.SURFACE, 235) : Draw.alpha(Draw.BG2, 205));
        Draw.outline(ctx, bx, by, bw, 16, survol ? Draw.ACCENT : Draw.LINE);
        Draw.centered(ctx, "Retour", bx + bw / 2, by + 4, survol ? Draw.TEXT : Draw.TEXT2);
        zones.add(new Zone(bx, by, bw, 16, new Runnable() { public void run() { retour(); } }));
    }

    private void cliquer(int mouseX, int mouseY) {
        for (int i = zones.size() - 1; i >= 0; i--) {
            Zone z = zones.get(i);
            if (!Draw.hover(mouseX, mouseY, z.x, z.y, z.w, z.h)) continue;
            try {
                z.action.run();
            } catch (RuntimeException e) {
                EverGreenModsEntrypoint.LOGGER.warn("Action du chat en echec.");
            }
            return;
        }
    }

    private static boolean imprimable(char c) {
        return c >= 32 && c != 127 && !Character.isISOControl(c);
    }

    private void taper(char c) {
        if (imprimable(c) && saisie.length() < ChatEverGreen.TEXTE_MAX) saisie += c;
    }

    private void effacer() {
        if (saisie.length() > 0) saisie = saisie.substring(0, saisie.length() - 1);
    }

    private void defiler(int crans) {
        defil += crans;     // vers le haut = messages plus anciens
        if (defil < 0) defil = 0;
    }
`;

const LEGACY = `package fr.evergreen.mods.screen;

import fr.evergreen.mods.ChatEverGreen;
import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.compat.DrawContext;
import net.minecraft.client.util.Window;
import net.minecraft.client.gui.screen.Screen;

import java.util.ArrayList;
import java.util.List;

/**
 * Conversation avec un ami, EN JEU (arbre 1.8.9).
 *
 * Genere par tools/gen-chat-java.js a partir du meme corps que l'arbre 1.21 :
 * ne pas editer a la main, relancer l'outil.
 *
 * Tout passe par le launcher (voir ChatEverGreen) ; l'ecran ne fait que
 * lire un fil et en publier les messages. Rien de reseau ne tourne sur le
 * fil de rendu.
 */
public class EverGreenChatScreen extends Screen {
${CORPS}
    public EverGreenChatScreen(Screen parent, String uuid, String pseudo, boolean enLigne) {
        this.parent = parent;
        this.uuid = uuid;
        this.pseudo = pseudo;
        this.enLigne = enLigne;
    }

    private void retour() {
        this.client.setScreen(parent);
    }

    @Override
    public boolean shouldPauseGame() {
        return true;
    }

    @Override
    public void init() {
        super.init();
        if (!charge && !releveEnCours) demarrerFil();
    }

    @Override
    public void render(int mouseX, int mouseY, float delta) {
        final float f = Echelle.facteur(this.width);
        final int largeurReelle = this.width;
        final int hauteurReelle = this.height;

        Echelle.entrer(f);
        this.width  = Echelle.virtuel(largeurReelle, f);
        this.height = Echelle.virtuel(hauteurReelle, f);
        try {
            dessiner(new DrawContext(new Window(this.client)), Echelle.virtuel(mouseX, f), Echelle.virtuel(mouseY, f));
        } finally {
            this.width  = largeurReelle;
            this.height = hauteurReelle;
            Echelle.sortir(f);
        }
    }

    @Override
    protected void mouseClicked(int mouseXReel, int mouseYReel, int button) {
        final float f = Echelle.facteur(this.width);
        if (button != 0) {
            super.mouseClicked(mouseXReel, mouseYReel, button);
            return;
        }
        cliquer(Echelle.virtuel(mouseXReel, f), Echelle.virtuel(mouseYReel, f));
    }

    @Override
    public void handleMouse() {
        super.handleMouse();
        defiler(Molette.crans());
    }

    @Override
    protected void keyPressed(char caractere, int touche) {
        if (touche == 1) { retour(); return; }                       // Echap
        if (touche == 28 || touche == 156) { envoyer(); return; }    // Entree
        if (touche == 14) { effacer(); return; }                     // Retour arriere
        taper(caractere);
    }
}
`;

const MODERNE = `package fr.evergreen.mods.screen;

import fr.evergreen.mods.ChatEverGreen;
import fr.evergreen.mods.EverGreenModsEntrypoint;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.text.Text;

import java.util.ArrayList;
import java.util.List;

/**
 * Conversation avec un ami, EN JEU (arbre 1.21).
 *
 * Genere par tools/gen-chat-java.js a partir du meme corps que l'arbre 1.8.9 :
 * ne pas editer a la main, relancer l'outil.
 *
 * Tout passe par le launcher (voir ChatEverGreen) ; l'ecran ne fait que
 * lire un fil et en publier les messages. Rien de reseau ne tourne sur le
 * fil de rendu.
 */
public class EverGreenChatScreen extends Screen {
${CORPS}
    public EverGreenChatScreen(Screen parent, String uuid, String pseudo, boolean enLigne) {
        super(Text.literal("Conversation"));
        this.parent = parent;
        this.uuid = uuid;
        this.pseudo = pseudo;
        this.enLigne = enLigne;
    }

    private void retour() {
        this.client.setScreen(parent);
    }

    @Override
    public boolean shouldPause() {
        return true;
    }

    @Override
    protected void init() {
        if (!charge && !releveEnCours) demarrerFil();
    }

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

    @Override
    public boolean mouseClicked(net.minecraft.client.gui.Click click, boolean doubleClic) {
        final float f = Echelle.facteur(this.width);
        if (click.button() != 0) return super.mouseClicked(click, doubleClic);
        cliquer((int) (click.x() / f), (int) (click.y() / f));
        return true;
    }

    @Override
    public boolean mouseScrolled(double mx, double my, double h, double v) {
        defiler((int) Math.signum(v));
        return true;
    }

    @Override
    public boolean charTyped(net.minecraft.client.input.CharInput input) {
        if (input.codepoint() < Character.MIN_SUPPLEMENTARY_CODE_POINT) taper((char) input.codepoint());
        return true;
    }

    @Override
    public boolean keyPressed(net.minecraft.client.input.KeyInput input) {
        final int code = input.key();
        if (code == 256) { retour(); return true; }                  // Echap
        if (code == 257 || code == 335) { envoyer(); return true; }  // Entree
        if (code == 259) { effacer(); return true; }                 // Retour arriere
        return super.keyPressed(input);
    }

    @Override
    public void close() {
        retour();
    }
}
`;

function ecrire(arbre, nom, texte) {
  const dir = ARBRES[arbre];
  const cible = nom.startsWith("screen/") ? path.join(dir, "screen", nom.slice(7)) : path.join(dir, nom);
  fs.writeFileSync(cible, texte);
  console.log("ecrit", path.relative(ROOT, cible));
}

const chatTexte = fs.readFileSync(chat, "utf8");
const notifsTexte = fs.readFileSync(notifs, "utf8");
for (const arbre of ["legacy", "moderne"]) {
  ecrire(arbre, "ChatEverGreen.java", chatTexte);
  ecrire(arbre, "NotifsEverGreen.java", notifsTexte
    .replace("import @@DRAWCONTEXT@@;", arbre === "legacy" ? "import fr.evergreen.mods.compat.DrawContext;" : "import net.minecraft.client.gui.DrawContext;")
    .replace("@@DRAWCONTEXTCLASS@@", "DrawContext"));
}
ecrire("legacy", "screen/EverGreenChatScreen.java", LEGACY);
ecrire("moderne", "screen/EverGreenChatScreen.java", MODERNE);
