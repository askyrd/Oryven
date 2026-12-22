package fr.evergreen.mods.screen;

import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.HudRenderer;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.ProfilsHud;
import fr.evergreen.mods.compat.DrawContext;
import com.mojang.blaze3d.platform.GlStateManager;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.util.Window;

import java.util.ArrayList;
import java.util.List;

/**
 * Placer soi-meme ce que les mods affichent.
 *
 * ------------------------------------------------------------------------
 * Ce qui manquait
 * ------------------------------------------------------------------------
 *
 * Chaque mod d'affichage portait deja un `x` et un `y` — choisis a
 * l'ecriture du mod, et jamais modifiables. Sur un serveur qui met son
 * propre affichage a gauche, le compteur de FPS se posait dessus, et le seul
 * recours etait d'eteindre le mod.
 *
 * ------------------------------------------------------------------------
 * Pourquoi l'ecran dessine les VRAIS mods
 * ------------------------------------------------------------------------
 *
 * Il aurait ete plus simple d'afficher des rectangles nommes. Mais on place
 * un affichage pour ce qu'il MESURE : un compteur de FPS occupe trois fois
 * moins de largeur qu'une ligne de coordonnees, et une liste de potions
 * grandit avec le nombre d'effets. Un rectangle generique aurait donne une
 * disposition juste dans l'editeur et fausse en jeu.
 *
 * ------------------------------------------------------------------------
 * Ce qui differe de la 1.21, et pourquoi
 * ------------------------------------------------------------------------
 *
 * Aucune Echelle ici — ni la-bas. Le HUD se dessine dans le repere du JEU :
 * l'agrandir comme les autres ecrans EverGreen placerait les blocs a un
 * endroit dans l'editeur et a un autre en partie, c'est-a-dire exactement ce
 * que cet ecran existe pour eviter.
 *
 * Les signatures sont celles de la 1.8.9 : `mouseDragged` recoit en plus la
 * duree depuis le clic, et `mouseReleased` un etat plutot qu'un bouton.
 * Relevees au javap sur le jar mappe, comme toujours — une signature
 * approchee compilerait sans @Override et ne serait jamais appelee.
 */
public class EverGreenHudScreen extends Screen {

    private static final int PAD = 16;

    /** Pas de la grille d'accrochage, en pixels de HUD. */
    private static final int GRILLE = 5;

    /**
     * Les teintes proposees.
     *
     * Douze, pas une roue chromatique : sur un HUD, ce qui compte est
     * qu une information se distingue des autres et du decor, pas qu on
     * puisse viser un ton exact. Douze couleurs franches se choisissent
     * d un clic ; un selecteur continu demanderait de viser au pixel avec
     * une souris qu on vient de liberer de la partie.
     *
     * Le blanc casse ouvre la liste parce que c est le defaut de HudMod, et
     * qu y revenir doit etre le geste le plus court.
     */
    private static final int[] PALETTE = {
        0xE9F0EB, 0xFFFFFF, 0xA8B7B0, 0x7BC96F,
        0x00FF00, 0x00FFFF, 0x55AAFF, 0xFF55FF,
        0xFFFF55, 0xFFAA00, 0xFF5555, 0xAA00FF,
    };

    private final Screen parent;

    /* Le mod en cours de deplacement, et l'ecart entre le coin du bloc et le
       point ou la souris l'a saisi : sans lui, le bloc saute pour coller son
       coin sous le curseur au premier mouvement. */
    private HudMod saisi = null;
    private int ecartX = 0;
    private int ecartY = 0;

    private boolean grille = true;

    /* Le bloc dont on regle la couleur. Selectionne par un clic SANS
       deplacement : un glissement deplace, un clic choisit. */
    private HudMod choisi = null;
    private boolean aBouge = false;

    /* Les zones cliquables de la palette, refaites a chaque rendu. */
    private final List<int[]> pastilles = new ArrayList<int[]>();

    private String notice = null;
    private long noticeUntil = 0;

    /* Les boutons du bandeau, refaits a chaque rendu.
     *
     * L'editeur ne se pilotait qu'au clavier : G, A, R, moins, plus. Les
     * touches etaient ecrites dans le bandeau, mais il faut les avoir lues
     * — et on arrive ici une souris a la main, justement pour deplacer des
     * choses a la souris. */
    private final List<Bouton> boutons = new ArrayList<Bouton>();

    private static final class Bouton {
        final int x, y, w, h;
        final String texte;
        final Runnable action;
        final boolean allume;

        Bouton(int x, int y, int w, int h, String texte, boolean allume, Runnable action) {
            this.x = x; this.y = y; this.w = w; this.h = h;
            this.texte = texte; this.allume = allume; this.action = action;
        }
    }

    /* Les reperes d'alignement du bloc en cours de deplacement : des
       abscisses et des ordonnees ou il s'est accroche. Vides le reste du
       temps — une grille permanente de reperes serait un quadrillage. */
    private final List<Integer> reperesX = new ArrayList<Integer>();
    private final List<Integer> reperesY = new ArrayList<Integer>();

    /** Distance, en pixels, sous laquelle un bord s'accroche a un autre. */
    private static final int AIMANT = 4;

    public EverGreenHudScreen(Screen parent) {
        this.parent = parent;
    }

    @Override
    public boolean shouldPauseGame() {
        return true;
    }

    /* ------------------------------------------------------------------ */

    /**
     * Les mods qui dessinent quelque chose, donc ceux qui se placent.
     *
     * Ce commentaire disait « donc ceux qui dessinent quelque chose » — mais
     * le filtre ne testait que l'activation. Sept mods agissent par mixin et
     * ne dessinent rien : la couleur d'un pseudo dans le chat, une cape, des
     * particules, un effet d'elimination, une infobulle, l'ecran-titre. Ils
     * apparaissaient ici comme des blocs qu'on pouvait saisir, trainer,
     * teinter — sans le moindre effet, et sans que rien ne le dise.
     *
     * `dessine()` repond a leur place, et le test derive la reponse du code
     * source plutot que d'une liste ecrite ici, qui aurait derive au premier
     * mod ajoute.
     */
    private List<HudMod> placables() {
        List<HudMod> out = new ArrayList<HudMod>();
        List<HudMod> tous = HudRenderer.tous();
        for (int i = 0; i < tous.size(); i++) {
            HudMod m = tous.get(i);
            if (!m.isEnabled()) continue;
            if (!m.dessine()) continue;   // sans dessin : rien a placer non plus
            out.add(m);
        }
        return out;
    }

    /**
     * La boite occupee par un mod.
     *
     * Estimee, et assumee comme telle : rien dans l'API ne dit ce qu'un
     * `render` va dessiner. Une boite trop juste rendrait certains mods
     * insaisissables ; c'est le seul defaut qu'on ne veut pas ici.
     *
     * Ce calcul etait fait ICI, et supposait que la boite d'un mod etait sa
     * position a deux pixels pres. Vrai de tous ceux qui se dessinent
     * eux-memes ; faux du tableau des scores, que vanilla place contre le
     * bord droit et dont la position stockee n'est qu'un ecart. Sa poignee
     * se retrouvait au milieu de l'ecran pendant que le tableau vivait a
     * droite — on tirait un bloc qui n'etait pas sous le curseur.
     *
     * L'editeur ne suppose donc plus rien : il demande.
     */
    private int[] boite(HudMod m) {
        return m.boiteEcran(width, height);
    }

    @Override
    public void render(int mouseX, int mouseY, float delta) {
        renderBackground();
        boutons.clear();

        DrawContext ctx = new DrawContext(new Window(this.client));
        dessinerGrille(ctx);

        /* Hors partie, la plupart des mods n'ont rien a mesurer.
         *
         * C'est le defaut que l'editeur montrait : ouvert depuis l'ecran-titre,
         * il affichait une trentaine de rectangles vides. Seuls le compteur
         * d'images, l'horloge et la memoire dessinaient quelque chose — les
         * autres attendent un joueur, un monde, une armure, des effets. On ne
         * savait donc pas ce qu'on deplacait.
         *
         * On pose alors le NOM du bloc au-dessus de lui, dans l'ecart qui l'en
         * separe. Au-dessus et non dedans : les trois mods qui dessinent
         * vraiment y ecriraient par-dessus leur propre affichage. */
        final boolean horsPartie = this.client == null || this.client.world == null;

        List<HudMod> liste = placables();
        List<Object[]> aEtiqueter = new ArrayList<Object[]>();
        for (int i = 0; i < liste.size(); i++) {
            HudMod m = liste.get(i);
            int[] b = boite(m);
            boolean survol = m == saisi
                || (saisi == null && Draw.hover(mouseX, mouseY, b[0], b[1], b[2], b[3]));
            boolean vise = m == choisi;

            Draw.roundRect(ctx, b[0], b[1], b[2], b[3], 2,
                Draw.alpha(survol ? Draw.SURFACE : Draw.BG2, survol ? 200 : 110));
            Draw.outline(ctx, b[0], b[1], b[2], b[3],
                vise ? Draw.WARN : (survol ? Draw.ACCENT_T : Draw.alpha(Draw.LINE, 170)));

            /* Le mod dessine LUI-MEME, par le meme chemin qu'en partie — et au MEME
               facteur que HudRenderer : la boite est deja en coordonnees d'ecran,
               echelle comprise. Sans ce facteur les blocs apparaissaient deux fois
               trop grands (HUD a 50 %) et debordaient de l'ecran. */
            final float facteurHud = ModManager.facteurEchelle();
            boolean rendu = true;
            GlStateManager.pushMatrix();
            try {
                if (facteurHud != 1.0f) GlStateManager.scale(facteurHud, facteurHud, 1.0f);
                m.render(ctx, null);
            } catch (Throwable t) {
                /* `render` recoit ici un compteur nul : un mod qui s'en sert
                   levera, et c'est acceptable — on montre alors son nom a la
                   place, plutot que de perdre l'editeur entier. */
                rendu = false;
            } finally {
                GlStateManager.popMatrix();
            }
            if (!rendu) {
                Draw.text(ctx, ModManager.nomMod(m.getModId()), b[0] + 4, b[1] + 3, Draw.TEXT2);
            }

            if (horsPartie || survol) {
                aEtiqueter.add(new Object[] { m, b, Boolean.valueOf(survol || vise) });
            }
        }

        dessinerReperes(ctx);
        dessinerInterface(ctx, mouseX, mouseY, horsPartie, liste.size(), aEtiqueter);
    }

    /**
     * Le bandeau, les profils, la palette et les etiquettes, dans le repere
     * REDUIT des autres menus (voir Echelle).
     *
     * Les blocs restent dans le repere du jeu — c'est la ou ils se dessinent
     * en partie. Mais l'interface de l'editeur n'a aucune raison de grossir
     * avec l'echelle d'interface du jeu : a l'echelle 4, ses boutons
     * prenaient un quart de l'ecran qu'on essaie justement de composer.
     */
    private void dessinerInterface(DrawContext ctx, int mouseX, int mouseY,
                                   boolean horsPartie, int combien, List<Object[]> aEtiqueter) {
        final float f = Echelle.facteur(width);
        final int rw = width, rh = height;
        Echelle.entrer(f);
        width = Echelle.virtuel(rw, f);
        height = Echelle.virtuel(rh, f);
        try {
            for (Object[] e : aEtiqueter) {
                int[] b = (int[]) e[1];
                int[] v = { (int) (b[0] / f), (int) (b[1] / f), (int) (b[2] / f), (int) (b[3] / f) };
                etiquette(ctx, (HudMod) e[0], v, ((Boolean) e[2]).booleanValue());
            }
            final int vx = Echelle.virtuel(mouseX, f), vy = Echelle.virtuel(mouseY, f);
            dessinerProfils(ctx, vx, vy);
            dessinerBandeau(ctx, vx, vy, horsPartie, combien);
            dessinerPalette(ctx, vx, vy);
        } finally {
            width = rw;
            height = rh;
            Echelle.sortir(f);
        }
    }

    /**
     * Le nom d'un bloc, pose au-dessus de lui.
     *
     * Au-DESSUS, et replie dessous quand il n'y a pas la place en haut de
     * l'ecran : une etiquette dessinee hors cadre ne se voit pas, et c'est
     * precisement le bloc du coin superieur gauche — le plus courant — qui
     * en aurait fait les frais.
     */
    private void etiquette(DrawContext ctx, HudMod m, int[] b, boolean vif) {
        String nom = ModManager.nomMod(m.getModId());
        int w = Draw.width(nom) + 8;
        int x = Math.max(0, Math.min(b[0], width - w));
        int y = b[1] - 11;
        if (y < 0) y = b[1] + b[3] + 1;

        Draw.roundRect(ctx, x, y, w, 10, 1,
            Draw.alpha(vif ? Draw.ACCENT_T : Draw.BG, vif ? 215 : 190));
        Draw.text(ctx, nom, x + 4, y + 1, vif ? 0xFF0E1512 : Draw.TEXT2);
    }

    /** Les reperes d'accrochage du bloc en cours de deplacement. */
    private void dessinerReperes(DrawContext ctx) {
        for (int i = 0; i < reperesX.size(); i++) {
            Draw.rect(ctx, reperesX.get(i).intValue(), 0, 1, height, Draw.alpha(Draw.WARN, 150));
        }
        for (int i = 0; i < reperesY.size(); i++) {
            Draw.rect(ctx, 0, reperesY.get(i).intValue(), width, 1, Draw.alpha(Draw.WARN, 150));
        }
    }

    private void dessinerGrille(DrawContext ctx) {
        if (!grille) return;
        /* Une grille discrete : elle sert a aligner, pas a decorer. Plus
           serree, elle devient un quadrillage qui gene la lecture des blocs. */
        for (int x = 0; x < width; x += GRILLE * 4) {
            Draw.rect(ctx, x, 0, 1, height, Draw.alpha(Draw.LINE, 25));
        }
        for (int y = 0; y < height; y += GRILLE * 4) {
            Draw.rect(ctx, 0, y, width, 1, Draw.alpha(Draw.LINE, 25));
        }
    }

    /* ------------------------------------------------------------------ */
    /* Profils : Defaut, PvP, Practice, Perso (voir ProfilsHud)            */
    /* ------------------------------------------------------------------ */

    private boolean profilsLus;

    /**
     * Les quatre emplacements, en haut au centre. Un emplacement vide
     * s'enregistre au premier clic ; un plein s'applique, et l'editeur relit
     * la disposition. « Enregistrer » ecrase le profil actif.
     */
    private void dessinerProfils(DrawContext ctx, int mouseX, int mouseY) {
        if (!profilsLus) { profilsLus = true; ProfilsHud.rafraichir(); }
        if (ProfilsHud.consommerRechargement()) ModManager.loadConfig();
        String m = ProfilsHud.message();
        if (m != null) montrer(m);

        final String titre = "PROFIL";
        int total = Draw.width(titre) + 10;
        for (String p : ProfilsHud.EMPLACEMENTS) total += Math.max(22, Draw.width(p) + 14) + 4;
        final String actif = ProfilsHud.actif();
        final String enreg = "Enregistrer";
        if (actif != null) total += Math.max(22, Draw.width(enreg) + 14) + 8;
        int x = width / 2 - total / 2;
        final int y = 8;
        Draw.roundRect(ctx, x - 8, y - 5, total + 12, 26, 3, Draw.alpha(Draw.BG, 225));
        Draw.outline(ctx, x - 8, y - 5, total + 12, 26, Draw.alpha(Draw.LINE, 150));
        Draw.text(ctx, titre, x, y + 4, Draw.MUTED);
        x += Draw.width(titre) + 10;
        for (final String p : ProfilsHud.EMPLACEMENTS) {
            String libelle = ProfilsHud.existe(p) ? p : p + " +";
            x = bouton(ctx, x, y, mouseX, mouseY, libelle, p.equals(actif),
                ProfilsHud.enCours() ? null : new Runnable() { public void run() { ProfilsHud.choisir(p); } });
        }
        if (actif != null) {
            x += 4;
            bouton(ctx, x, y, mouseX, mouseY, enreg, false,
                ProfilsHud.enCours() ? null : new Runnable() { public void run() { ProfilsHud.enregistrer(actif); } });
        }
    }

    /**
     * Le bandeau du bas : ce qu'on peut faire, et de quoi le faire.
     *
     * ------------------------------------------------------------------------
     * Ce qu'il remplace
     * ------------------------------------------------------------------------
     *
     * Un panneau de quarante-quatre pixels de haut sur trois cents de large,
     * qui enumerait cinq raccourcis clavier en toutes lettres — « G : grille
     * active · A : ranger · - / + : echelle · R : remettre · Echap ». Il
     * fallait les lire, puis les retenir, dans un ecran qu'on ouvre une
     * souris a la main precisement pour deplacer des choses a la souris.
     *
     * Les raccourcis fonctionnent toujours, et sont rappeles DANS les boutons
     * plutot qu'en legende : on les apprend en s'en servant.
     *
     * Le bandeau tient maintenant sur une bande de vingt-six pixels, posee
     * contre le bas. Il n'y a aucune raison qu'un panneau d'aide occupe un
     * dixieme de l'ecran de jeu qu'on essaie justement de composer.
     */
    private void dessinerBandeau(DrawContext ctx, int mouseX, int mouseY,
                                 boolean horsPartie, int combien) {
        final int h = 26;
        final int y = height - h - 6;

        Draw.roundRect(ctx, 6, y, width - 12, h, 3, Draw.alpha(Draw.BG, 225));
        Draw.outline(ctx, 6, y, width - 12, h, Draw.alpha(Draw.LINE, 150));

        int bx = 14;
        bx = bouton(ctx, bx, y + 5, mouseX, mouseY, grille ? "Grille ON" : "Grille OFF", grille,
            new Runnable() { public void run() { grille = !grille; } });
        bx = bouton(ctx, bx, y + 5, mouseX, mouseY, "Ranger", false,
            new Runnable() { public void run() { ranger(); } });
        bx = bouton(ctx, bx, y + 5, mouseX, mouseY, "Remettre", false,
            new Runnable() { public void run() { remettre(); } });

        /* Deux echelles, et elles sont NOMMEES.
         *
         * Le bandeau n'en portait qu'une, sans dire laquelle : « - / + :
         * echelle ». Elle ne concernait que le HUD, et la taille des menus
         * EverGreen — celle dont le joueur s'est plaint — n'etait reglable
         * nulle part. Deux groupes etiquetes valent mieux qu'un reglage
         * anonyme et un reglage absent. */
        bx += 8;
        bx = groupeEchelle(ctx, bx, y, mouseX, mouseY, "HUD", ModManager.echelle(),
            new Runnable() { public void run() { echelle(-5); } },
            new Runnable() { public void run() { echelle(5); } });

        bx = groupeEchelle(ctx, bx, y, mouseX, mouseY, "Menus", Echelle.pourcents(),
            new Runnable() { public void run() { echelleMenus(-5); } },
            new Runnable() { public void run() { echelleMenus(5); } });

        final int fw = Draw.width("Termine") + 18;
        bouton(ctx, width - 14 - fw, y + 5, mouseX, mouseY, "Termine", true,
            new Runnable() { public void run() { client.setScreen(parent); } });

        /* La ligne d'etat partage la bande avec les boutons : un message
           passager prime sur le decompte, qui ne change pas. */
        boolean message = notice != null && System.currentTimeMillis() < noticeUntil;
        String ligne = message ? notice
            : horsPartie
                ? combien + " blocs  ·  hors partie, ils portent leur nom"
                : combien + " blocs  ·  glisse-les, clique pour la teinte";
        int dispo = width - 14 - fw - bx - 12;
        if (dispo > 40) {
            Draw.text(ctx, Draw.truncate(ligne, dispo), bx + 6, y + 9,
                      message ? Draw.WARN : Draw.MUTED);
        }
    }

    /** Un bouton du bandeau. Rend l'abscisse du suivant. */
    private int bouton(DrawContext ctx, int x, int y, int mouseX, int mouseY,
                       String texte, boolean allume, Runnable action) {
        final int w = Math.max(22, Draw.width(texte) + 14);
        final int h = 16;
        boolean survol = action != null && Draw.hover(mouseX, mouseY, x, y, w, h);

        Draw.roundRect(ctx, x, y, w, h, 2,
            allume ? Draw.alpha(Draw.ACCENT_T, 70)
                   : Draw.alpha(survol ? Draw.SURFACE : Draw.BG2, survol ? 235 : 180));
        Draw.outline(ctx, x, y, w, h,
            allume ? Draw.ACCENT_T : (survol ? Draw.ACCENT : Draw.alpha(Draw.LINE, 130)));
        Draw.centered(ctx, texte, x + w / 2, y + 4,
            action == null ? Draw.MUTED : (survol || allume ? Draw.TEXT : Draw.TEXT2));

        if (action != null) boutons.add(new Bouton(x, y, w, h, texte, allume, action));
        return x + w + 4;
    }

    /** Un libelle, moins, la valeur, plus. Rend l'abscisse du suivant. */
    private int groupeEchelle(DrawContext ctx, int x, int y, int mouseX, int mouseY,
                              String titre, int valeur,
                              Runnable moins, Runnable plus) {
        Draw.text(ctx, titre, x, y + 9, Draw.MUTED);
        int bx = x + Draw.width(titre) + 5;
        bx = bouton(ctx, bx, y + 5, mouseX, mouseY, "−", false, moins);
        bx = bouton(ctx, bx, y + 5, mouseX, mouseY, valeur + " %", false, null);
        bx = bouton(ctx, bx, y + 5, mouseX, mouseY, "+", false, plus);
        return bx + 6;
    }

    private void echelle(int pas) {
    /* Le resultat de `setEchelle` n'etait pas lu, et le bandeau annoncait
       la nouvelle valeur dans tous les cas.

       Ce que la methode renvoie, c'est « le reglage a-t-il ete ENREGISTRE »
       — elle rend le resultat de persisterHud, et false s'il n'y a aucun
       mod connu par ou faire passer l'ecriture. La valeur, elle, est bien
       appliquee en memoire : c'est tout le piege. Le joueur voyait son
       changement, le bandeau le confirmait, et au lancement suivant
       l'echelle etait revenue sans que rien ne l'explique.

       C'est la forme de defaut la plus couteuse, et Cosmetiques.java la
       nomme deja dans son en-tete : celle qui affirme que tout va bien. */
        final boolean envoye = ModManager.setEchelle(ModManager.echelle() + pas,
            new ModManager.Retour() {
                public void fait(boolean retenu) {
                    if (!retenu) montrer("Echelle du HUD : " + ModManager.echelle() + " %"
                                         + NON_ENREGISTRE);
                }
            });
        montrer("Echelle du HUD : " + ModManager.echelle() + " %"
                + (envoye ? "" : NON_ENREGISTRE));
    }

    /**
     * Le rappel d'une ecriture partie en fond (voir ModManager.envoyer).
     *
     * Le message immediat dit ce qui est applique ; si le launcher n'a pas
     * retenu le reglage, ce rappel — rendu au fil client, donc apres lui —
     * le remplace par la meme phrase suivie de NON_ENREGISTRE.
     */
    private ModManager.Retour siPerdu(final String texte) {
        return new ModManager.Retour() {
            public void fait(boolean retenu) {
                if (!retenu) montrer(texte + NON_ENREGISTRE);
            }
        };
    }

    /**
     * L'echelle des ecrans EverGreen.
     *
     * Elle ne touche pas au HUD, et pas davantage a CET ecran : l'editeur
     * dessine dans le repere du jeu, delibere — l'agrandir placerait les
     * blocs a un endroit ici et a un autre en partie, c'est-a-dire
     * exactement ce qu'il existe pour eviter.
     *
     * Le changement se voit donc en revenant au menu des mods, pas ici. Le
     * bandeau porte la valeur pour que le reglage soit au moins ATTEIGNABLE :
     * il ne l'etait nulle part.
     */
    private void echelleMenus(int pas) {
        final boolean envoye = ModManager.setEchelleMenus(Echelle.pourcents() + pas,
            new ModManager.Retour() {
                public void fait(boolean retenu) {
                    if (!retenu) montrer("Echelle des menus : " + Echelle.pourcents() + " %"
                                         + NON_ENREGISTRE);
                }
            });
        montrer("Echelle des menus : " + Echelle.pourcents() + " %"
                + (envoye ? "" : NON_ENREGISTRE));
    }

    /**
     * La palette du bloc selectionne.
     *
     * Elle n'apparait qu'apres un CLIC sur un bloc : l'afficher en permanence
     * demanderait de deviner a quoi elle s'applique.
     */
    private void dessinerPalette(DrawContext ctx, int mouseX, int mouseY) {
        pastilles.clear();
        if (choisi == null) return;

        /* Posee JUSTE AU-DESSUS du bandeau, et centree.
         *
         * Elle vivait a `PAD + 312`, c'est-a-dire a droite d'un panneau
         * d'aide large de trois cents pixels qui n'existe plus. Sur une
         * fenetre etroite elle sortait de l'ecran, et la seule facon de
         * choisir une couleur etait d'agrandir la fenetre. */
        final int larg = Math.min(width - 12, PALETTE.length * 16 + 16);
        final int haut = 32;
        final int x = (width - larg) / 2;
        final int y = height - 26 - 6 - haut - 4;

        Draw.roundRect(ctx, x, y, larg, haut, 3, Draw.alpha(Draw.BG, 230));
        Draw.outline(ctx, x, y, larg, haut, Draw.alpha(Draw.LINE, 150));
        Draw.text(ctx, Draw.truncate(ModManager.nomMod(choisi.getModId()), larg - 20),
                  x + 10, y + 3, Draw.TEXT);

        /* Un mod dont la couleur ne lui appartient pas n'a pas de palette.
           Le cadre et son nom restent — sans eux, le clic sur le bloc
           n'aurait aucune reponse et on le croirait ignore — mais on dit ou
           va chercher la couleur plutot que d'offrir seize pastilles qui ne
           changent rien. C'est le meme defaut que les blocs fantomes d'a
           cote, en plus discret.

           La raison vient du mod, pas d'ici : le tableau des scores repond
           « le serveur », un autre repondra autre chose, et une phrase
           ecrite en dur mentirait des le deuxieme. */
        if (!choisi.teintable()) {
            Draw.text(ctx, Draw.truncate(choisi.raisonSansTeinte(), larg - 20),
                      x + 10, y + 17, Draw.MUTED);
            return;
        }

        for (int i = 0; i < PALETTE.length; i++) {
            int couleur = PALETTE[i];
            int cx = x + 10 + i * 16;
            int cy = y + 16;
            boolean survol = Draw.hover(mouseX, mouseY, cx, cy, 12, 12);
            boolean courante = (choisi.getColor() & 0xFFFFFF) == couleur;

            Draw.rect(ctx, cx, cy, 12, 12, 0xFF000000 | couleur);
            Draw.outline(ctx, cx - 1, cy - 1, 14, 14,
                courante ? Draw.TEXT : (survol ? Draw.ACCENT_T : Draw.alpha(Draw.LINE, 120)));

            pastilles.add(new int[] { cx, cy, couleur });
        }
    }

    private void poserCouleur(int couleur) {
        if (choisi == null) return;
        final String id = choisi.getModId();
        boolean pose = ModManager.setCouleur(id, couleur, new ModManager.Retour() {
            public void fait(boolean retenu) {
                if (!retenu) montrer(ModManager.nomMod(id)
                                     + " : couleur changee — pour cette partie seulement.");
            }
        });
        if (pose) montrer(ModManager.nomMod(id) + " : couleur changee.");
    }

    /* Dit ce qui s'est reellement passe : applique maintenant, perdu au
       prochain lancement. Annoncer « echec » serait faux — le reglage
       est bien pris en compte pour cette partie. */
    private static final String NON_ENREGISTRE =
        "  (applique, mais NON enregistre — perdu au prochain lancement)";

    private void montrer(String texte) {
        notice = texte;
        noticeUntil = System.currentTimeMillis() + 3000;
    }

    /* ------------------------------------------------------------------ */

    @Override
    protected void mouseClicked(int mouseX, int mouseY, int button) {
        if (button != 0) {
            super.mouseClicked(mouseX, mouseY, button);
            return;
        }

        /* Le bandeau D'ABORD, puis la palette, puis les blocs : l'ordre du
           clic est l'inverse de l'ordre du dessin. Un bouton pose au-dessus
           d'un bloc doit agir, pas attraper ce qui est dessous. */
        /* Boutons et pastilles sont dans le repere REDUIT (dessinerInterface). */
        final float fu = Echelle.facteur(width);
        final int ux = Echelle.virtuel(mouseX, fu), uy = Echelle.virtuel(mouseY, fu);
        for (int i = 0; i < boutons.size(); i++) {
            Bouton b = boutons.get(i);
            if (Draw.hover(ux, uy, b.x, b.y, b.w, b.h)) {
                try {
                    b.action.run();
                } catch (Throwable t) {
                    /* Un bouton fautif ne doit ni fermer l'editeur ni figer
                       le jeu : on le dit, et la disposition reste. */
                    montrer("Action « " + b.texte + " » indisponible.");
                }
                return;
            }
        }

        /* La palette ENSUITE : elle est dessinee par-dessus les blocs, et un
           clic sur une pastille posee au-dessus d'un bloc doit choisir la
           couleur, pas attraper le bloc. */
        for (int i = 0; i < pastilles.size(); i++) {
            int[] p = pastilles.get(i);
            if (ux >= p[0] && ux <= p[0] + 12
                && uy >= p[1] && uy <= p[1] + 12) {
                poserCouleur(p[2]);
                return;
            }
        }

        /* Du DERNIER au premier : les blocs dessines en dernier sont au-dessus,
           et c'est celui qu'on voit qu'on veut attraper. */
        List<HudMod> liste = placables();
        for (int i = liste.size() - 1; i >= 0; i--) {
            HudMod m = liste.get(i);
            int[] b = boite(m);
            if (mouseX >= b[0] && mouseX <= b[0] + b[2]
                && mouseY >= b[1] && mouseY <= b[1] + b[3]) {
                saisi = m;
                aBouge = false;
                /* Par rapport a la BOITE, pas a la position : c'est la boite
                   qu'on voit et qu'on tire, et pour le tableau des scores
                   les deux n'ont rien a voir l'une avec l'autre. */
                ecartX = mouseX - b[0];
                ecartY = mouseY - b[1];
                return;
            }
        }
        super.mouseClicked(mouseX, mouseY, button);
    }

    @Override
    protected void mouseDragged(int mouseX, int mouseY, int button, long depuis) {
        if (saisi == null) {
            super.mouseDragged(mouseX, mouseY, button, depuis);
            return;
        }

        /* On raisonne en BOITE, plus en position. L ecran posait
           directement setPosition(souris - ecart), ce qui confondait les
           deux : pour un mod qui se dessine lui-meme elles ne different
           que de deux pixels, mais la position du tableau des scores est
           un ECART par rapport a l endroit ou vanilla dessine. */
        int[] avant = boite(saisi);

        int x = mouseX - ecartX;
        int y = mouseY - ecartY;

        if (grille) {
            x = Math.round(x / (float) GRILLE) * GRILLE;
            y = Math.round(y / (float) GRILLE) * GRILLE;
        }

        /* Borne a l'ecran : un bloc pose dehors serait invisible ET
           insaisissable — il faudrait editer config.json pour le recuperer. */
        x = Math.max(0, Math.min(x, width - 20));
        y = Math.max(0, Math.min(y, height - 12));

        /* L'aimant, APRES la grille et le bornage.
         *
         * La grille accroche tous les cinq pixels, ce qui aligne grossierement
         * mais jamais exactement : deux blocs poses a gauche finissaient a 0 et
         * a 5, et l'oeil voit la marche. L'aimant, lui, aligne sur ce qui
         * existe — les bords de l'ecran, son milieu, et les bords des autres
         * blocs — c'est-a-dire sur ce avec quoi on cherche a s'aligner.
         *
         * Il s'applique en DERNIER pour avoir le dernier mot : accroche avant
         * le bornage, un bloc aimante au bord droit en serait ressorti. */
        x = aimanter(x, avant[2], true);
        y = aimanter(y, avant[3], false);

        /* Un deplacement d un pixel est un tremblement, pas un geste :
           sans ce seuil, un clic un peu long compterait comme un
           glissement et la palette ne s ouvrirait jamais. */
        if (Math.abs(x - avant[0]) > 1 || Math.abs(y - avant[1]) > 1) {
            aBouge = true;
        }
        saisi.deplacerBoite(x - avant[0], y - avant[1]);
    }

    /**
     * Accroche une coordonnee a ce qui l'entoure, et retient le repere.
     *
     * Trois familles de cibles, par ordre de priorite d'ecriture — la
     * premiere trouvee gagne, et les suivantes ne sont pas testees :
     *
     *   les bords et le milieu de l'ecran, qui ne bougent jamais ;
     *   les bords des AUTRES blocs, qui sont ce avec quoi on aligne.
     *
     * On compare le bord gauche au bord gauche ET au bord droit : poser un
     * bloc contre le flanc d'un autre est aussi courant que les aligner.
     */
    private int aimanter(int v, int taille, boolean horizontal) {
        final int ecran = horizontal ? width : height;
        final List<Integer> reperes = horizontal ? reperesX : reperesY;
        reperes.clear();

        int[] cibles = new int[] { 0, ecran / 2 - taille / 2, ecran - taille };
        for (int i = 0; i < cibles.length; i++) {
            if (Math.abs(v - cibles[i]) <= AIMANT) {
                reperes.add(Integer.valueOf(i == 0 ? 0 : (i == 1 ? ecran / 2 : ecran - 1)));
                return cibles[i];
            }
        }

        List<HudMod> liste = placables();
        for (int i = 0; i < liste.size(); i++) {
            HudMod autre = liste.get(i);
            if (autre == saisi) continue;
            int[] b = boite(autre);
            int debut = horizontal ? b[0] : b[1];
            int fin = debut + (horizontal ? b[2] : b[3]);

            if (Math.abs(v - debut) <= AIMANT) {
                reperes.add(Integer.valueOf(debut));
                return debut;
            }
            if (Math.abs(v - fin) <= AIMANT) {
                reperes.add(Integer.valueOf(fin));
                return fin;
            }
            if (Math.abs(v + taille - fin) <= AIMANT) {
                reperes.add(Integer.valueOf(fin));
                return fin - taille;
            }
        }
        return v;
    }

    @Override
    protected void mouseReleased(int mouseX, int mouseY, int etat) {
        /* Les reperes ne survivent pas au relachement : ils disent ou le
           bloc s'accroche PENDANT qu'on le tire, et laisses a l'ecran ils
           deviendraient un quadrillage dont on ne saurait plus d'ou il
           vient. */
        reperesX.clear();
        reperesY.clear();

        if (saisi == null) {
            super.mouseReleased(mouseX, mouseY, etat);
            return;
        }

        /* ECRIT au relachement, pas a chaque pixel : un seul glissement
           enverrait sinon une centaine de requetes au launcher. */
        final HudMod m = saisi;
        saisi = null;

        /* Relache sans avoir bouge : c est un clic, donc une selection. */
        if (!aBouge) {
            choisi = (choisi == m) ? null : m;
            return;
        }

        boolean pose = ModManager.setPosition(m.getModId(), m.getX(), m.getY(),
            new ModManager.Retour() {
                public void fait(boolean retenu) {
                    if (!retenu) montrer(ModManager.nomMod(m.getModId())
                        + " deplace — pour cette partie seulement (launcher injoignable).");
                }
            });
        if (pose) montrer(ModManager.nomMod(m.getModId()) + " deplace.");
    }

    @Override
    protected void keyPressed(char caractere, int touche) {
        if (touche == 34) {                 // G
            grille = !grille;
            return;
        }
        if (touche == 30) {                 // A
            ranger();
            return;
        }
        /* L echelle du HUD EverGreen, independante de celle du jeu. Codes
           LWJGL2 : 12 et 13 sont le moins et le plus du pave principal, 74
           et 78 ceux du pave numerique. */
        if (touche == 12 || touche == 74) {
            echelle(-5);
            return;
        }
        if (touche == 13 || touche == 78) {
            echelle(5);
            return;
        }
        if (touche == 19) {                 // R
            remettre();
            return;
        }
        if (touche == 1) {                  // Echap
            this.client.setScreen(parent);
            return;
        }
        super.keyPressed(caractere, touche);
    }

    /**
     * Remet chaque bloc a la position d'origine de son mod.
     *
     * Utile quand une disposition a mal tourne : sans cela, retrouver les
     * valeurs choisies a l'ecriture demanderait de lire le code source.
     */
    /**
     * Range les blocs en colonnes, sans chevauchement, chat epargne.
     *
     * Les positions par defaut etaient ecrites a la main, tous les quinze
     * pixels, comme si chaque mod tenait sur une ligne. Faux de plusieurs :
     * les effets de potion en dessinent un par effet, l armure une par
     * piece, les joueurs proches un par joueur. Avec dix effets actifs, la
     * liste couvrait cent cinquante pixels et passait par-dessus les quatre
     * mods ranges dessous, puis par-dessus le chat.
     *
     * On empile donc selon la hauteur REELLE que chaque mod declare, et on
     * s arrete avant la bande du bas, la ou le jeu ecrit. Une colonne
     * pleine renvoie a la suivante.
     *
     * Les mods non rangeables sont laisses tranquilles : le tableau des
     * scores est place par vanilla contre le bord droit, l empiler a gauche
     * reviendrait a le deplacer de la moitie de l ecran.
     */
    private void ranger() {
        final int MARGE = 6;
        /* La bande du bas appartient au chat et a la barre d objets. */
        final int bas = height - 70;

        int colonneX = MARGE;
        int curseurY = MARGE;
        int largeurColonne = 0;
        int n = 0;
        final ModManager.Retour perdu = siPerdu("Blocs ranges");

        for (HudMod m : placables()) {
            if (!m.rangeable()) continue;

            int h = Math.max(10, m.hauteur());
            int l = Math.max(40, m.largeur());

            if (curseurY + h > bas && curseurY > MARGE) {
                colonneX += largeurColonne + MARGE;
                curseurY = MARGE;
                largeurColonne = 0;
            }

            /* En BOITE, comme le glissement : le mod sait ce que cela veut
               dire pour lui. */
            int[] b = boite(m);
            m.deplacerBoite(colonneX - b[0], curseurY - b[1]);
            ModManager.setPosition(m.getModId(), m.getX(), m.getY(), perdu);

            curseurY += h + MARGE;
            largeurColonne = Math.max(largeurColonne, l);
            n++;
        }
        montrer(n + " bloc(s) ranges, sans chevauchement.");
    }

    private void remettre() {
        int n = 0;
        final ModManager.Retour perdu = siPerdu("Blocs remis a leur place d'origine");
        List<HudMod> liste = placables();
        for (int i = 0; i < liste.size(); i++) {
            HudMod m = liste.get(i);
            /* L origine relevee a l enregistrement, et non un second
               exemplaire construit pour l occasion : plusieurs mods se
               publient dans un champ statique `instance` a la construction,
               et le double ecrasait l exemplaire vivant (le tableau des
               scores restait fige sur un objet que plus rien ne deplacait). */
            /* Un mod rangeable revient dans le rangement automatique (coin 6,6 = non deplace). */
            int[] o = m.rangeable() ? new int[] { 6, 6 } : m.origine();
            if (o == null) {
                /* Origine jamais relevee : le mod garde sa position, on ne
                   peut pas la deviner autrement. */
                EverGreenModsEntrypoint.LOGGER.warn(
                    "Position d'origine inconnue pour " + m.getModId() + ".");
                continue;
            }
            if (ModManager.setPosition(m.getModId(), o[0], o[1], perdu)) n++;
            else m.setPosition(o[0], o[1]);
        }
        montrer(n + " bloc(s) remis a leur place d'origine.");
    }
}
