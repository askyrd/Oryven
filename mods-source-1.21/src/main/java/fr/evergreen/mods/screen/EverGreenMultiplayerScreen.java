package fr.evergreen.mods.screen;

import fr.evergreen.mods.ModManager;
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
 * Les serveurs du launcher, listes en jeu.
 *
 * ------------------------------------------------------------------------
 * Pourquoi cet ecran existe
 * ------------------------------------------------------------------------
 *
 * Le menu de cet arbre ouvrait le `MultiplayerScreen` DU JEU, qui lit
 * `servers.dat`. Un joueur en 1.21 ne voyait donc aucun des serveurs qu'il
 * avait ajoutes dans l'onglet Serveurs du launcher : deux listes, aucune
 * passerelle, et rien qui le dise.
 *
 * La 1.8.9 avait son ecran depuis le debut. C'est cet arbre-ci qui etait en
 * retard, et `tests/menus-deux-arbres.test.js` mesurait l'ecart.
 *
 * ------------------------------------------------------------------------
 * Une seule liste, et c'est le point
 * ------------------------------------------------------------------------
 *
 * Les adresses viennent de `ModManager.servers()`, donc du config.json du
 * launcher — exactement le fichier que `ModManager` lit deja pour savoir
 * quels mods activer. Un serveur ajoute dans le launcher apparait ici, un
 * serveur retire disparait, sans synchronisation ni import.
 *
 * Minecraft garde son `servers.dat` de son cote ; on n'y touche pas et on ne
 * le lit pas. Le bouton « Liste du jeu » y mene pour qui veut l'autre.
 *
 * ------------------------------------------------------------------------
 * Pas de ping en jeu, et dans AUCUN des deux arbres
 * ------------------------------------------------------------------------
 *
 * Ni cet ecran ni celui de la 1.8.9 ne pingue les serveurs depuis le jeu.
 * Des deux cotes c'est un choix : le ping ouvrirait une connexion par
 * serveur depuis le fil de rendu, et la 1.8.9 ajoute que le pingueur du
 * jeu n'y est confirme ni de nom ni de forme. Le launcher mesure deja la
 * latence, depuis la meme machine, et l'affiche dans son onglet Serveurs.
 *
 * Les pastilles ne pretendent donc PAS dire qu'un serveur repond : elles
 * marquent celui qui est choisi. Un indicateur qui affirmerait « en ligne »
 * sans l'avoir verifie serait pire qu'aucun indicateur.
 *
 * Ce paragraphe disait l'inverse jusqu'au 06/11/2026 : il presentait la
 * mesure de latence comme un acquis de la 1.8.9 que la 1.21 n'aurait pas.
 * L'en-tete de l'ecran 1.8.9 dit le contraire en toutes lettres, et la
 * phrase a tout de meme voyage jusque dans AUDIT.md et jusqu'au
 * proprietaire. C'est pourquoi `tests/menus-deux-arbres.test.js` mesure
 * desormais la symetrie des deux ecrans au lieu de croire leurs en-tetes.
 */
public class EverGreenMultiplayerScreen extends Screen {

    private static final int PAD = 24;
    private static final int ROW_H = 22;
    private static final int ROW_GAP = 3;

    private final Screen parent;
    private final List<Hotspot> hotspots = new ArrayList<>();

    private record Hotspot(int x, int y, int w, int h, Runnable action) {
    }

    /* Releves une fois a l'ouverture, pas a chaque image : la liste ne change
       pas pendant qu'on la regarde, et relire le disque soixante fois par
       seconde pour obtenir le meme resultat serait du gaspillage pur. */
    private List<String> serveurs = List.of();

    private int offset = 0;
    private int selection = -1;

    public EverGreenMultiplayerScreen(Screen parent) {
        super(Text.literal("Serveurs EverGreen"));
        this.parent = parent;
    }

    @Override
    public boolean shouldPause() {
        return true;
    }

    @Override
    protected void init() {
        try {
            serveurs = ModManager.servers();
        } catch (Throwable t) {
            /* Une configuration illisible donne une liste vide, et l'ecran
               affiche son message « aucun serveur » — exact et lisible. */
            serveurs = List.of();
        }
        if (selection >= serveurs.size()) selection = -1;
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
               champs, et les lui laisser fausses ferait deriver tout ce qui
               suit, y compris apres une exception. */
            this.width = largeurReelle;
            this.height = hauteurReelle;
            Echelle.sortir(ctx, f);
        }
    }

    private void dessiner(DrawContext ctx, int mouseX, int mouseY) {
        /* Les zones cliquables sont reconstruites au rendu : la fenetre peut
           etre redimensionnee, et une zone calculee une seule fois
           deviendrait fausse. */
        hotspots.clear();

        Draw.vGradient(ctx, 0, 0, width, height, Draw.BARK, Draw.NEEDLE);
        drawEntete(ctx);
        drawListe(ctx, mouseX, mouseY);
        drawPied(ctx, mouseX, mouseY);
    }

    private void drawEntete(DrawContext ctx) {
        Draw.text(ctx, "SERVEURS", PAD, PAD, Draw.FROST);

        String sous = serveurs.isEmpty()
            ? "Aucun serveur. Ajoute-les dans l'onglet Serveurs du launcher."
            : serveurs.size() + " serveur(s) — la meme liste que le launcher";
        Draw.text(ctx, sous, PAD, PAD + 12, Draw.HAZE);
        Draw.rect(ctx, PAD, PAD + 26, width - PAD * 2, 1, Draw.RULE);
    }

    private int listeY() {
        return PAD + 36;
    }

    private int lignesVisibles() {
        int dispo = height - listeY() - 44;
        return Math.max(1, dispo / (ROW_H + ROW_GAP));
    }

    private void drawListe(DrawContext ctx, int mouseX, int mouseY) {
        if (serveurs.isEmpty()) {
            Draw.text(ctx, "Le launcher et le jeu partagent une seule liste :",
                      PAD, listeY() + 8, Draw.MUTE);
            Draw.text(ctx, "ce qui est ajoute la-bas apparait ici.",
                      PAD, listeY() + 20, Draw.MUTE);
            return;
        }

        final int max = lignesVisibles();
        if (offset > Math.max(0, serveurs.size() - max)) {
            offset = Math.max(0, serveurs.size() - max);
        }
        if (offset < 0) offset = 0;

        int y = listeY();
        for (int i = offset; i < serveurs.size() && i < offset + max; i++) {
            final int index = i;
            final String adresse = serveurs.get(i);
            final int largeur = width - PAD * 2;

            boolean survol = Draw.hover(mouseX, mouseY, PAD, y, largeur, ROW_H);
            boolean choisi = index == selection;

            Draw.roundRect(ctx, PAD, y, largeur, ROW_H, 2,
                choisi ? Draw.alpha(Draw.MOSS, 210)
                       : Draw.alpha(Draw.BARK, survol ? 210 : 160));
            Draw.outline(ctx, PAD, y, largeur, ROW_H,
                choisi ? Draw.LICHEN : (survol ? Draw.HAZE : Draw.RULE));

            Draw.text(ctx, Draw.truncate(adresse, largeur - 90), PAD + 8, y + 7, Draw.FROST);

            /* Le bouton de connexion sur la ligne meme : la 1.8.9 fait de
               meme, et chercher un bouton commun en bas de page pour une
               ligne qu'on vient de cliquer est un geste de plus pour rien. */
            final int bw = 72;
            final int bx = PAD + largeur - bw - 6;
            boolean survolBouton = Draw.hover(mouseX, mouseY, bx, y + 3, bw, 16);
            Draw.roundRect(ctx, bx, y + 3, bw, 16, 2,
                survolBouton ? Draw.alpha(Draw.MOSS, 235) : Draw.alpha(Draw.NEEDLE, 190));
            Draw.outline(ctx, bx, y + 3, bw, 16, survolBouton ? Draw.LICHEN : Draw.RULE);
            Draw.centered(ctx, "REJOINDRE", bx + bw / 2, y + 7, Draw.FROST);

            hotspots.add(new Hotspot(bx, y + 3, bw, 16, () -> rejoindre(adresse)));
            hotspots.add(new Hotspot(PAD, y, largeur - bw - 10, ROW_H,
                () -> selection = index));

            y += ROW_H + ROW_GAP;
        }

        if (serveurs.size() > max) {
            Draw.text(ctx, (offset + 1) + "–" + Math.min(serveurs.size(), offset + max)
                      + " sur " + serveurs.size() + "  ·  molette",
                      PAD, y + 4, Draw.MUTE);
        }
    }

    private void drawPied(DrawContext ctx, int mouseX, int mouseY) {
        final int by = height - PAD - 16;

        final int lw = 108;
        boolean survolListe = Draw.hover(mouseX, mouseY, PAD, by, lw, 16);
        Draw.roundRect(ctx, PAD, by, lw, 16, 2,
            survolListe ? Draw.alpha(Draw.NEEDLE, 235) : Draw.alpha(Draw.BARK, 190));
        Draw.outline(ctx, PAD, by, lw, 16, survolListe ? Draw.HAZE : Draw.RULE);
        Draw.centered(ctx, "LISTE DU JEU", PAD + lw / 2, by + 4, Draw.HAZE);
        hotspots.add(new Hotspot(PAD, by, lw, 16,
            () -> this.client.setScreen(new MultiplayerScreen(this))));

        final int bw = 86;
        final int bx = width - PAD - bw;
        boolean survol = Draw.hover(mouseX, mouseY, bx, by, bw, 16);
        Draw.roundRect(ctx, bx, by, bw, 16, 2,
            survol ? Draw.alpha(Draw.NEEDLE, 235) : Draw.alpha(Draw.BARK, 190));
        Draw.outline(ctx, bx, by, bw, 16, survol ? Draw.HAZE : Draw.RULE);
        Draw.centered(ctx, "RETOUR", bx + bw / 2, by + 4, Draw.FROST);
        hotspots.add(new Hotspot(bx, by, bw, 16, () -> this.client.setScreen(parent)));
    }

    /* ------------------------------------------------------------------ */
    /* Actions                                                             */
    /* ------------------------------------------------------------------ */

    /**
     * Rejoint un serveur.
     *
     * `ServerAddress.parse` accepte « hote » comme « hote:port » et pose le
     * port par defaut au besoin — c'est la meme analyse que l'ecran du jeu,
     * donc une adresse qui marche la-bas marche ici.
     */
    private void rejoindre(String adresse) {
        if (this.client == null || adresse == null || adresse.isBlank()) return;
        try {
            ServerInfo infos = new ServerInfo(adresse, adresse, ServerInfo.ServerType.OTHER);
            ConnectScreen.connect(this, this.client, ServerAddress.parse(adresse),
                                  infos, false, null);
        } catch (Throwable t) {
            /* Une adresse qu'on ne sait pas analyser ne doit pas emporter
               l'ecran : le joueur reste sur sa liste et peut en choisir une
               autre. */
            this.client.setScreen(this);
        }
    }

    /* La 1.21.11 passe un objet `Click` la ou les versions precedentes
       passaient (x, y, bouton). La signature est reprise d'un ecran de cet
       arbre qui compile — EverGreenAmisScreen — plutot que devinee : une
       methode qui ne redefinit rien ne leve aucune erreur, elle n'est
       simplement jamais appelee, et l'ecran serait reste muet au clic. */
    @Override
    public boolean mouseClicked(net.minecraft.client.gui.Click click, boolean doubleClic) {
        if (click.button() != 0) return super.mouseClicked(click, doubleClic);

        final float f = Echelle.facteur(this.width);
        final int mx = (int) (click.x() / f);
        final int my = (int) (click.y() / f);

        /* A l'envers : les zones sont empilees dans l'ordre du dessin, et la
           derniere posee est celle du dessus. Le bouton « Rejoindre » est
           pose apres la ligne qui le porte. */
        for (int i = hotspots.size() - 1; i >= 0; i--) {
            Hotspot h = hotspots.get(i);
            if (mx >= h.x() && mx < h.x() + h.w() && my >= h.y() && my < h.y() + h.h()) {
                h.action().run();
                return true;
            }
        }
        return super.mouseClicked(click, doubleClic);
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
