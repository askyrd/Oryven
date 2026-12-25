package fr.evergreen.mods.screen;

import fr.evergreen.mods.mods.WaypointsMod;
import fr.evergreen.mods.reperes.Reperes;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.text.Text;

import java.util.ArrayList;
import java.util.List;

/**
 * Gerer les reperes du monde courant : la liste (creer, modifier, colorer,
 * masquer, supprimer) et la fiche d'un repere (nom et coordonnees).
 */
public class ReperesScreen extends Screen {

    private static final int PAD = 16;
    private static final int LIGNE = 24;
    private static final String[] CHAMPS = { "Nom", "X", "Y", "Z" };

    private final Screen parent;
    private final long ouvertA = System.currentTimeMillis();

    /* La fiche ouverte, ou null pour la liste. */
    private Reperes.Repere fiche;
    private boolean neuf;
    private final String[] valeurs = new String[4];
    private int champ = 0;
    /* La valeur proposee est remplacee par la premiere frappe. */
    private boolean aRemplacer = true;

    private int defil = 0;
    private Reperes.Repere aSupprimer;
    private String notice = null;

    private final List<Zone> zones = new ArrayList<Zone>();

    private static final class Zone {
        final int x, y, w, h;
        final Runnable action;
        Zone(int x, int y, int w, int h, Runnable action) {
            this.x = x; this.y = y; this.w = w; this.h = h; this.action = action;
        }
    }

    public ReperesScreen(Screen parent, Reperes.Repere aCreer) {
        super(Text.literal("Reperes"));
        this.parent = parent;
        Reperes.charger(MinecraftClient.getInstance().runDirectory);
        if (aCreer != null) ouvrir(aCreer, true);
    }

    private void ouvrir(Reperes.Repere r, boolean creation) {
        fiche = r;
        neuf = creation;
        valeurs[0] = r.nom;
        valeurs[1] = String.valueOf(r.x);
        valeurs[2] = String.valueOf(r.y);
        valeurs[3] = String.valueOf(r.z);
        champ = 0;
        aRemplacer = true;
        aSupprimer = null;
        notice = null;
    }

    /* ------------------------------------------------------------------ */
    /* Dessin                                                              */
    /* ------------------------------------------------------------------ */

    private void dessiner(DrawContext ctx, int mouseX, int mouseY) {
        zones.clear();
        Draw.rect(ctx, 0, 0, width, height, 0xB0000000);
        final int w = Math.min(520, width - PAD * 2);
        final int x = (width - w) / 2;
        Draw.text(ctx, fiche == null ? "Reperes" : (neuf ? "Nouveau repere" : "Modifier le repere"),
                  x, PAD, Draw.TEXT);
        if (fiche == null) liste(ctx, mouseX, mouseY, x, w);
        else fiche(ctx, mouseX, mouseY, x, w);
        if (notice != null) Draw.centered(ctx, notice, width / 2, height - 52, Draw.AMBRE);
    }

    private void liste(DrawContext ctx, int mouseX, int mouseY, int x, int w) {
        final MinecraftClient client = MinecraftClient.getInstance();
        final boolean enJeu = client.player != null && client.world != null;
        if (!enJeu) {
            Draw.text(ctx, "Rejoins un monde ou un serveur pour voir ses reperes.",
                      x, PAD + 30, Draw.MUTED);
            bouton(ctx, mouseX, mouseY, x, height - 36, 90, "Fermer", Draw.TEXT, new Runnable() {
                public void run() { fermer(); }
            });
            return;
        }
        final String monde = WaypointsMod.monde();
        Draw.text(ctx, Draw.truncate(monde.replace("serveur:", "").replace("solo:", "Solo : "), w - 70),
                  x + 70, PAD, Draw.MUTED);

        final List<Reperes.Repere> tous = Reperes.duMonde(monde);
        final int haut = PAD + 18;
        final int visibles = Math.max(1, (height - 46 - haut - 8) / LIGNE);
        defil = Math.max(0, Math.min(defil, tous.size() - visibles));

        if (tous.isEmpty()) {
            Draw.text(ctx, "Aucun repere ici. « Creer ici » en pose un la ou tu te tiens.",
                      x, haut + 6, Draw.MUTED);
        }
        for (int i = defil; i < tous.size() && i < defil + visibles; i++) {
            ligne(ctx, mouseX, mouseY, x, haut + (i - defil) * LIGNE, w, tous.get(i));
        }
        if (tous.size() > visibles) {
            Draw.text(ctx, (defil + 1) + "-" + Math.min(tous.size(), defil + visibles)
                      + " / " + tous.size() + "  (molette)", x + w - 100, height - 32, Draw.MUTED);
        }
        bouton(ctx, mouseX, mouseY, x, height - 36, 90, "+ Creer ici", Draw.TEXT, new Runnable() {
            public void run() { ouvrir(WaypointsMod.nouveau(), true); }
        });
        bouton(ctx, mouseX, mouseY, x + 96, height - 36, 60, "Fermer", Draw.TEXT2, new Runnable() {
            public void run() { fermer(); }
        });
    }

    private void ligne(DrawContext ctx, int mouseX, int mouseY, int x, int y, int w,
                       final Reperes.Repere r) {
        final MinecraftClient client = MinecraftClient.getInstance();
        Draw.rect(ctx, x, y, w, LIGNE - 2, 0x80202824);
        bouton(ctx, mouseX, mouseY, x + 3, y + 4, 14, "", Draw.TEXT, new Runnable() {
            public void run() {
                r.couleur = Reperes.couleurSuivante(r.couleur);
                sauver();
            }
        });
        Draw.rect(ctx, x + 6, y + 7, 8, 8, 0xFF000000 | r.couleur);

        final boolean memeDim = r.dimension.equals(WaypointsMod.dimension());
        final double dx = r.x + 0.5 - client.player.getX();
        final double dy = r.y - client.player.getY();
        final double dz = r.z + 0.5 - client.player.getZ();
        final String ou = r.x + " " + r.y + " " + r.z + "  "
            + (memeDim ? Math.round(Math.sqrt(dx * dx + dy * dy + dz * dz)) + " m" : r.dimension);
        final int boutons = 176;
        Draw.text(ctx, Draw.truncate(r.nom, w - boutons - 26), x + 22, y + 2,
                  r.visible ? Draw.TEXT : Draw.MUTED);
        Draw.text(ctx, Draw.truncate(ou, w - boutons - 26), x + 22, y + 12, Draw.MUTED);

        final int bx = x + w - boutons;
        bouton(ctx, mouseX, mouseY, bx, y + 4, 52, r.visible ? "Masquer" : "Voir", Draw.TEXT2,
               new Runnable() {
                   public void run() {
                       r.visible = !r.visible;
                       sauver();
                   }
               });
        bouton(ctx, mouseX, mouseY, bx + 56, y + 4, 52, "Modifier", Draw.TEXT2, new Runnable() {
            public void run() { ouvrir(r, false); }
        });
        final boolean sur = aSupprimer == r;
        bouton(ctx, mouseX, mouseY, bx + 112, y + 4, 60, sur ? "Sur ?" : "Supprimer",
               sur ? Draw.ROUGE : Draw.TEXT2, new Runnable() {
                   public void run() {
                       /* Deux clics : un repere supprime ne se retrouve pas. */
                       if (aSupprimer != r) { aSupprimer = r; return; }
                       Reperes.retirer(r);
                       aSupprimer = null;
                       sauver();
                   }
               });
    }

    private void fiche(DrawContext ctx, int mouseX, int mouseY, int x, int w) {
        int y = PAD + 24;
        for (int i = 0; i < CHAMPS.length; i++) {
            final int n = i;
            final boolean actif = champ == i;
            Draw.text(ctx, CHAMPS[i], x, y + 5, Draw.TEXT2);
            Draw.rect(ctx, x + 36, y, w - 36, 18, actif ? 0xE0304038 : 0x90202824);
            final boolean curseur = actif && (System.currentTimeMillis() / 500) % 2 == 0;
            Draw.text(ctx, valeurs[i] + (curseur ? "_" : ""), x + 42, y + 5, Draw.TEXT);
            zones.add(new Zone(x + 36, y, w - 36, 18, new Runnable() {
                public void run() { champ = n; aRemplacer = false; }
            }));
            y += 22;
        }
        Draw.text(ctx, "Entree enregistre  ·  Tab champ suivant  ·  Echap annule", x, y + 4, Draw.MUTED);
        bouton(ctx, mouseX, mouseY, x, y + 20, 90, "Enregistrer", Draw.TEXT, new Runnable() {
            public void run() { valider(); }
        });
        bouton(ctx, mouseX, mouseY, x + 96, y + 20, 60, "Annuler", Draw.TEXT2, new Runnable() {
            public void run() { echap(); }
        });
    }

    private void bouton(DrawContext ctx, int mouseX, int mouseY, int x, int y, int w,
                        String texte, int couleur, Runnable action) {
        final boolean survol = Draw.hover(mouseX, mouseY, x, y, w, 14);
        Draw.rect(ctx, x, y, w, 14, survol ? 0xF0405048 : 0xC0182019);
        if (texte.length() > 0) Draw.centered(ctx, texte, x + w / 2, y + 3, couleur);
        zones.add(new Zone(x, y, w, 14, action));
    }

    /* ------------------------------------------------------------------ */
    /* Actions                                                             */
    /* ------------------------------------------------------------------ */

    private void sauver() {
        if (!Reperes.enregistrer()) notice = "Impossible d'ecrire evergreen/waypoints.json";
    }

    private void valider() {
        if (fiche == null) return;
        final String nom = valeurs[0].trim();
        final int[] c = new int[3];
        try {
            for (int i = 0; i < 3; i++) c[i] = Integer.parseInt(valeurs[i + 1].trim());
        } catch (NumberFormatException e) {
            notice = "X, Y et Z doivent etre des nombres entiers";
            return;
        }
        if (nom.length() == 0) {
            notice = "Donne un nom au repere";
            return;
        }
        fiche.nom = nom;
        fiche.x = c[0];
        fiche.y = c[1];
        fiche.z = c[2];
        if (neuf && !Reperes.ajouter(fiche)) {
            notice = "Ce monde a deja " + Reperes.MAX_PAR_MONDE + " reperes";
            return;
        }
        final boolean creation = neuf;
        fiche = null;
        sauver();
        /* Pose au clavier en jouant : on retourne au jeu. */
        if (creation && parent == null && notice == null) fermer();
    }

    private void echap() {
        if (fiche == null) { fermer(); return; }
        final boolean creation = neuf;
        fiche = null;
        notice = null;
        if (creation && parent == null) fermer();
    }

    private void fermer() {
        MinecraftClient.getInstance().setScreen(parent);
    }

    private void champSuivant() {
        if (fiche == null) return;
        champ = (champ + 1) % CHAMPS.length;
        aRemplacer = false;
    }

    private void effacer() {
        if (fiche == null) return;
        aRemplacer = false;
        if (valeurs[champ].length() > 0) {
            valeurs[champ] = valeurs[champ].substring(0, valeurs[champ].length() - 1);
        }
    }

    private void taper(char c) {
        /* La touche qui vient d'ouvrir l'ecran ne doit pas s'ecrire dedans. */
        if (fiche == null || System.currentTimeMillis() - ouvertA < 150) return;
        if (c < ' ' || c == 127 || c == '\u00a7') return;
        if (champ > 0 && !(c >= '0' && c <= '9') && c != '-') return;
        if (aRemplacer) {
            valeurs[champ] = "";
            aRemplacer = false;
        }
        final int max = champ == 0 ? Reperes.NOM_MAX : 9;
        if (valeurs[champ].length() < max) valeurs[champ] += c;
    }

    private void cliquer(int mouseX, int mouseY) {
        for (int i = zones.size() - 1; i >= 0; i--) {
            final Zone z = zones.get(i);
            if (Draw.hover(mouseX, mouseY, z.x, z.y, z.w, z.h)) {
                z.action.run();
                return;
            }
        }
        aSupprimer = null;
    }

    private void defiler(int crans) {
        if (fiche == null) defil = Math.max(0, defil - crans);
    }

    @Override
    public void render(DrawContext ctx, int mouseX, int mouseY, float delta) {
        final float f = Echelle.facteur(this.width);
        final int largeurReelle = this.width, hauteurReelle = this.height;
        this.width = Echelle.virtuel(largeurReelle, f);
        this.height = Echelle.virtuel(hauteurReelle, f);
        Echelle.entrer(ctx, f);
        try {
            dessiner(ctx, Echelle.virtuel(mouseX, f), Echelle.virtuel(mouseY, f));
        } finally {
            Echelle.sortir(ctx, f);
            this.width = largeurReelle;
            this.height = hauteurReelle;
        }
    }

    /* Le fond est le notre (voir dessiner) : celui de vanilla flouterait
       le monde par-dessus. */
    @Override
    public void renderBackground(DrawContext ctx, int mouseX, int mouseY, float delta) {
    }

    @Override
    public boolean mouseClicked(net.minecraft.client.gui.Click click, boolean doubleClic) {
        if (click.button() != 0) return super.mouseClicked(click, doubleClic);
        final float f = Echelle.facteur(this.width);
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
        if (code == 256) { echap(); return true; }
        if (code == 257 || code == 335) { valider(); return true; }
        if (code == 258) { champSuivant(); return true; }
        if (code == 259) { effacer(); return true; }
        return super.keyPressed(input);
    }

    @Override
    public boolean shouldPause() {
        return false;
    }
}
