package fr.evergreen.mods.screen;

import fr.evergreen.mods.BoutiqueEverGreen;
import fr.evergreen.mods.Fond;
import fr.evergreen.mods.LauncherEverGreen;
import fr.evergreen.mods.PortefeuilleEverGreen;
import fr.evergreen.mods.compat.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.screen.ingame.SurvivalInventoryScreen;
import net.minecraft.client.util.Window;

import java.util.ArrayList;
import java.util.List;

/**
 * Boutique de cosmetiques, en jeu.
 *
 * ------------------------------------------------------------------------
 * Ce qu'elle permet, et sur quel serveur
 * ------------------------------------------------------------------------
 *
 * Acheter et equiper sans quitter la partie. C'etait la demande : sur un
 * serveur de survie, changer de cape ne devrait pas couter sa place.
 *
 * Hors ligne, l'achat passe par le launcher lui-meme et fonctionne des
 * maintenant. En mode Microsoft il passera par le relais, comme dans
 * l'onglet Boutique — c'est le launcher qui tranche, pas cet ecran.
 *
 * ------------------------------------------------------------------------
 * Ce qu'elle ne montre pas
 * ------------------------------------------------------------------------
 *
 * Pas d'apercu 3D. Le launcher en a un ; le reproduire ici demanderait de
 * rendre un modele de joueur dans un ecran, avec les textures des pieces —
 * un travail de rendu a part entiere, pour une decision que le nom, la
 * rarete et le prix suffisent a prendre.
 *
 * Le catalogue est long (plus de deux cents pieces) : la molette defile, et
 * le compteur en tete dit ou l'on se trouve, pour qu'on ne croie pas la
 * liste terminee au premier ecran.
 */
public class EverGreenBoutiqueScreen extends Screen {

    private static final int PAD    = 24;
    private static final int ROW_H  = 24;
    private static final int ROW_GAP = 3;

    /* La grille.
     *
     * Trois cent huit pieces en lignes pleine largeur, c'est onze pieces par
     * ecran et une colonne de texte qui laisse les trois quarts de la place
     * vides. En cartes, le meme ecran en montre une trentaine, et l'oeil
     * compare des voisines plutot que de descendre une liste.
     *
     * Le nombre de colonnes se deduit de la largeur disponible et non d'une
     * constante : cet ecran est deja mis a l'echelle (voir Echelle), et une
     * grille figee a quatre colonnes se serait chevauchee des que le facteur
     * change. */
    /* Largeur reservee a l'apercu, a droite. Le joueur y porte ce qu'il a
       equipe : la cape passe par PlayerCapeMixin et les ailes par
       WingsRenderer, tous deux appliques a l'entite elle-meme. Il n'y a donc
       rien a dessiner de plus — c'est le meme personnage que celui qu'on voit
       en jeu, et c'est precisement ce qu'on veut montrer. */
    private static final int APERCU_W = 110;

    private static final int CARTE_W = 132;
    private static final int CARTE_H = 52;
    private static final int CARTE_GAP = 6;

    private final Screen parent;
    private final List<Hotspot> hotspots = new ArrayList<Hotspot>();

    /* volatile : le fil de fond ecrit, le fil de rendu lit. Sans lui, rien
       ne garantit que le rendu voie jamais le resultat. */
    private volatile BoutiqueEverGreen.Etat etat;
    private volatile boolean enCours = false;

    /* ------------------------------------------------------------------ */
    /* Filtres                                                             */
    /* ------------------------------------------------------------------ */

    /*
     * Des pastilles a cliquer, pas un champ de saisie.
     *
     * Taper du texte dans un ecran Minecraft demande de gerer soi-meme le
     * curseur, la selection, le collage et les touches mortes — et le
     * joueur a une manette de jeu sous les doigts, pas un formulaire. Trois
     * pastilles qui defilent au clic donnent le meme resultat en un geste,
     * et se lisent sans mode d'emploi.
     *
     * La recherche par texte reste dans le launcher, ou elle a sa place :
     * on y prepare son equipement au calme, avec un clavier.
     */
    private static final String[] RARETES = { "Toutes", "Commun", "Rare", "Epique", "Legendaire" };
    private static final String[] POSSESSION = { "Tout", "Non possedees", "Possedees" };
    private static final String[] TRIS = { "Rarete", "Prix croissant", "Prix decroissant", "Nom" };

    private int fRarete = 0;

    /* Casier : l'emplacement choisi (cape, back, hat...), ou null pour tout. */
    private String onglet = null;

    private static final java.util.Map<String, String> LIBELLES = new java.util.LinkedHashMap<String, String>();
    static {
        LIBELLES.put("cape", "Capes");
        LIBELLES.put("back", "Ailes");
        LIBELLES.put("hat", "Chapeaux");
        LIBELLES.put("head", "Halos");
        LIBELLES.put("pet", "Compagnons");
        LIBELLES.put("aura", "Auras");
        LIBELLES.put("trail", "Trainees");
        LIBELLES.put("footstep", "Empreintes");
        LIBELLES.put("kill", "Eliminations");
        LIBELLES.put("nametag", "Etiquettes");
        LIBELLES.put("crosshair", "Viseurs");
        LIBELLES.put("animation", "Animations");
        LIBELLES.put("emote", "Emotes");
        LIBELLES.put("background", "Fonds");
    }

    /** L'emplacement d'une piece, lu dans le catalogue ; "" s'il est inconnu. */
    private static String emplacement(BoutiqueEverGreen.Piece p) {
        fr.evergreen.mods.CosmeticLibrary.Piece c = fr.evergreen.mods.CosmeticLibrary.piece(p.id);
        return c == null || c.slot == null ? "" : c.slot;
    }
    private int fPossession = 0;
    private int fTri = 0;

    /**
     * Les pieces reellement affichees, filtres et tri appliques.
     *
     * Recalculee a chaque rendu plutot que mise en cache : la liste source
     * change a chaque achat, et un cache demanderait de l'invalider a trois
     * endroits — dont un qu'on oublierait. Deux cents pieces filtrees et
     * triees ne coutent rien a l'echelle d'un ecran de menu, qui n'est pas
     * une boucle de jeu.
     */
    private List<BoutiqueEverGreen.Piece> visible() {
        BoutiqueEverGreen.Etat e = etat;
        if (e == null) return java.util.Collections.emptyList();

        List<BoutiqueEverGreen.Piece> out = new ArrayList<BoutiqueEverGreen.Piece>();
        for (BoutiqueEverGreen.Piece p : e.pieces) {
            /* En mode coffre, la possession n'est pas un filtre parmi
               d'autres : c'est la definition de l'ecran. */
            if (coffre && !p.possedee) continue;
            if (coffre && onglet != null && !onglet.equals(emplacement(p))) continue;
            if (fRarete != 0 && !RARETES[fRarete].equalsIgnoreCase(p.rarete)) continue;
            if (!coffre && fPossession == 1 && p.possedee) continue;
            if (!coffre && fPossession == 2 && !p.possedee) continue;
            out.add(p);
        }

        final int tri = fTri;
        java.util.Collections.sort(out, new java.util.Comparator<BoutiqueEverGreen.Piece>() {
            public int compare(BoutiqueEverGreen.Piece a, BoutiqueEverGreen.Piece b) {
                switch (tri) {
                    case 1: return Integer.compare(a.prix, b.prix);
                    case 2: return Integer.compare(b.prix, a.prix);
                    case 3: return a.nom.compareToIgnoreCase(b.nom);
                    default:
                        /* Rarete : du plus rare au plus commun, parce que
                           c'est ce qu'on vient regarder. A rarete egale, le
                           prix departage — sinon l'ordre depend de celui du
                           serveur, qui n'a aucune raison d'etre stable. */
                        int ra = rang(a.rarete), rb = rang(b.rarete);
                        if (ra != rb) return Integer.compare(rb, ra);
                        return Integer.compare(b.prix, a.prix);
                }
            }
        });
        return out;
    }

    private static int rang(String rarete) {
        if (rarete == null) return 0;
        for (int i = 1; i < RARETES.length; i++) {
            if (RARETES[i].equalsIgnoreCase(rarete)) return i;
        }
        return 0;
    }
    private int offset = 0;

    private String notice = null;
    private long noticeUntil = 0;

    private static final class Hotspot {
        final int x, y, w, h;
        final Runnable action;

        Hotspot(int x, int y, int w, int h, Runnable action) {
            this.x = x; this.y = y; this.w = w; this.h = h; this.action = action;
        }
    }

    /* Mode COFFRE : ne montrer que ce qui est possede.
     *
     * L'ecran servait les deux boutons du menu — « Cosmetiques » et
     * « Boutique » — et montrait le catalogue entier dans les deux cas. Avec
     * trois cents pieces, retrouver les seize qu'on possede demandait de
     * faire defiler quinze ecrans.
     *
     * Le catalogue, lui, a change de porte : il vit dans le launcher, ou les
     * dessins des capes se voient. Cet ecran-ci garde ce qu'il fait le mieux
     * — equiper sans quitter la partie. */
    private final boolean coffre;

    public EverGreenBoutiqueScreen(Screen parent) {
        this(parent, false);
    }

    public EverGreenBoutiqueScreen(Screen parent, boolean coffre) {
        this.parent = parent;
        this.coffre = coffre;
    }

    /**
     * Le catalogue se charge a l'ouverture, hors du fil de rendu.
     *
     * Il se chargeait dans le CONSTRUCTEUR, donc pendant le clic qui ouvre
     * l'ecran : si le launcher ne repondait pas, le jeu se figeait le temps
     * du delai d'attente avant meme d'afficher quoi que ce soit.
     */
    @Override
    public void init() {
        super.init();
        if (etat == null && !enCours) recharger();
    }

    private void recharger() {
        enCours = true;
        Fond.executer("boutique", new Runnable() {
            public void run() {
                BoutiqueEverGreen.Etat e = BoutiqueEverGreen.etat();
                etat = e;
                /* Le menu affiche le meme solde : le lui donner ici lui
                   evite une seconde requete, et surtout evite qu'il montre
                   encore l'ancien chiffre juste apres un achat. */
                if (e != null) PortefeuilleEverGreen.noter(e.coins);
                enCours = false;
            }
        });
    }

    /** En pleine partie : on met le jeu en pause, comme l'ecran des mods. */
    @Override
    public boolean shouldPauseGame() {
        return true;
    }

    /* ------------------------------------------------------------------ */
    /* Rendu                                                               */
    /* ------------------------------------------------------------------ */

    @Override
    public void render(int mouseX, int mouseY, float delta) {
        final float f = Echelle.facteur(this.width);
        final int largeurReelle = this.width;
        final int hauteurReelle = this.height;

        Echelle.entrer(f);
        this.width  = Echelle.virtuel(largeurReelle, f);
        this.height = Echelle.virtuel(hauteurReelle, f);
        try {
            dessiner(Echelle.virtuel(mouseX, f), Echelle.virtuel(mouseY, f));
        } finally {
            this.width  = largeurReelle;
            this.height = hauteurReelle;
            Echelle.sortir(f);
        }
    }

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

        Draw.text(ctx, coffre ? "COSMETIQUES" : "BOUTIQUE", PAD, 24, Draw.TEXT);

        if (etat != null) {
            String solde = etat.coins + " Ory Coins";
            Draw.text(ctx, solde, width - PAD - Draw.width(solde), 24, Draw.GOLD);

            int total = visible().size();
            int premier = Math.min(offset + 1, total);
            int dernier = Math.min(offset + visibles(), total);
            Draw.text(ctx, premier + "–" + dernier + " sur " + total, PAD, 40, Draw.MUTED);
        }

        drawFiltres(ctx, mouseX, mouseY);
        Draw.rect(ctx, PAD, 54, width - PAD * 2, 1, Draw.LINE);

        drawListe(ctx, mouseX, mouseY);
        drawApercu(ctx, mouseX, mouseY);
        drawPied(ctx, mouseX, mouseY);
    }

    private void drawFiltres(DrawContext ctx, int mouseX, int mouseY) {
        if (etat == null) return;
        if (coffre) {
            drawOnglets(ctx, mouseX, mouseY);
            return;
        }

        int x = PAD + 150;
        x = pastilleFiltre(ctx, x, 36, RARETES[fRarete], fRarete != 0, mouseX, mouseY,
                           new Runnable() { public void run() {
                               fRarete = (fRarete + 1) % RARETES.length; offset = 0; } });
        x = pastilleFiltre(ctx, x + 4, 36, POSSESSION[fPossession], fPossession != 0,
                           mouseX, mouseY,
                           new Runnable() { public void run() {
                               fPossession = (fPossession + 1) % POSSESSION.length; offset = 0; } });
        pastilleFiltre(ctx, x + 4, 36, TRIS[fTri], fTri != 0, mouseX, mouseY,
                       new Runnable() { public void run() {
                           fTri = (fTri + 1) % TRIS.length; offset = 0; } });
    }

    /**
     * Le casier : un onglet par emplacement, avec le nombre de pieces
     * possedees. Les emplacements vides restent visibles, grises : ils
     * disent ce qu'on POURRAIT porter, et menent a la boutique.
     */
    private void drawOnglets(DrawContext ctx, int mouseX, int mouseY) {
        java.util.Map<String, Integer> n = new java.util.HashMap<String, Integer>();
        int total = 0;
        for (BoutiqueEverGreen.Piece p : etat.pieces) {
            if (!p.possedee) continue;
            total++;
            String e = emplacement(p);
            n.put(e, Integer.valueOf(n.containsKey(e) ? n.get(e).intValue() + 1 : 1));
        }
        int x = PAD + 150;
        final int y = 36;
        x = onglet(ctx, x, y, "TOUT  " + total, onglet == null, total > 0, mouseX, mouseY,
                   new Runnable() { public void run() { onglet = null; offset = 0; } });
        for (java.util.Map.Entry<String, String> e : LIBELLES.entrySet()) {
            final String slot = e.getKey();
            int c = n.containsKey(slot) ? n.get(slot).intValue() : 0;
            String lib = e.getValue().toUpperCase() + "  " + c;
            if (x + Draw.width(lib) + 14 > width - PAD - 170) break;
            x = onglet(ctx, x, y, lib, slot.equals(onglet), c > 0, mouseX, mouseY,
                       new Runnable() { public void run() { onglet = slot; offset = 0; } });
        }
    }

    private int onglet(DrawContext ctx, int x, int y, String texte, boolean choisi, boolean plein,
                       int mouseX, int mouseY, Runnable action) {
        int w = Draw.width(texte) + 14;
        int h = 14;
        boolean survol = Draw.hover(mouseX, mouseY, x, y, w, h);
        Draw.roundRect(ctx, x, y, w, h, 3,
            choisi ? Draw.alpha(Draw.ACCENT_T, 70)
                   : survol ? Draw.alpha(Draw.SURFACE, 220) : Draw.alpha(Draw.BG, 170));
        Draw.outline(ctx, x, y, w, h, choisi ? Draw.ACCENT_T : Draw.alpha(Draw.LINE, 140));
        Draw.text(ctx, texte, x + 7, y + 3, choisi ? Draw.TEXT : plein ? Draw.TEXT2 : Draw.MUTED);
        hotspots.add(new Hotspot(x, y, w, h, action));
        return x + w + 4;
    }

    /**
     * Une pastille qui defile au clic.
     *
     * Accentuee quand elle n'est PAS sur sa valeur par defaut : sans cela,
     * on ouvre la boutique, on ne trouve pas une piece qu'on sait posseder,
     * et rien a l'ecran ne rappelle qu'un filtre est actif.
     *
     * @return l'abscisse ou poser la suivante
     */
    private int pastilleFiltre(DrawContext ctx, int x, int y, String texte, boolean actif,
                               int mouseX, int mouseY, Runnable action) {
        int w = Draw.width(texte) + 12;
        int h = 13;
        boolean survol = Draw.hover(mouseX, mouseY, x, y, w, h);

        Draw.roundRect(ctx, x, y, w, h, 2,
            actif ? Draw.alpha(Draw.ACCENT_T, 46)
                  : (survol ? Draw.alpha(Draw.SURFACE, 220) : Draw.alpha(Draw.BG2, 190)));
        Draw.outline(ctx, x, y, w, h, actif ? Draw.ACCENT : (survol ? Draw.LINE : Draw.alpha(Draw.LINE, 120)));
        Draw.text(ctx, texte, x + 6, y + 3,
                  actif ? Draw.TEXT : (survol ? Draw.TEXT : Draw.TEXT2));

        hotspots.add(new Hotspot(x, y, w, h, action));
        return x + w;
    }

    /**
     * Le joueur, en 3D, tel qu'il est habille.
     *
     * `SurvivalInventoryScreen.renderEntity` est l'outil que l'inventaire
     * vanilla emploie lui-meme : il pose les transformations, l'eclairage et
     * la rotation, et rend l'entite avec ses textures. Reecrire un rendu de
     * modele aurait ete un chantier a part entiere pour un resultat moins
     * fidele — celui-ci montre exactement ce que les autres joueurs voient.
     *
     * Le personnage suit la souris, comme dans l'inventaire : c'est ce qui
     * permet de regarder une cape, qui est dans le dos et qu'un modele fixe
     * de face cacherait entierement.
     */
    private void drawApercu(DrawContext ctx, int mouseX, int mouseY) {
        if (!apercuVisible()) return;
        if (client == null) return;

        /* Pas de joueur — on vient de l'ecran-titre.
         *
         * Sans monde, pas d'entite a rendre. C'est pourtant exactement la
         * qu'on PREPARE son equipement, au calme, avant de se connecter —
         * le seul moment ou l'on regarde vraiment ses capes.
         *
         * On compose donc le joueur a plat, depuis le skin que le launcher
         * depose a cote des capes. Moins beau qu'un modele tournant, et
         * infiniment mieux qu'un cadre vide ou qu'un « connecte-toi »
         * adresse a quelqu'un qui vient de se connecter. */
        if (client.player == null) {
            dessinerApercuAPlat(ctx);
            return;
        }

        int x = width - PAD - APERCU_W;
        int y = listeY();
        int h = height - y - 52;
        if (h < 60) return;

        Draw.roundRect(ctx, x, y, APERCU_W, h, 2, Draw.alpha(Draw.BG2, 170));
        Draw.outline(ctx, x, y, APERCU_W, h, Draw.LINE);

        /* La taille suit la hauteur disponible, bornee : trop grand, le
           modele deborde du cadre ; trop petit, la cape devient illisible. */
        int taille = Math.max(28, Math.min(60, h / 3));

        /* Le helper attend le point des PIEDS, pas le centre. */
        int cx = x + APERCU_W / 2;
        int piedsY = y + (h + taille * 3) / 2 - taille / 2;

        try {
            SurvivalInventoryScreen.renderEntity(cx, piedsY, taille,
                (float) (cx - mouseX), (float) (piedsY - taille * 2 - mouseY),
                client.player);
        } catch (Throwable t) {
            /* Un ecran de boutique ne doit pas tomber parce qu'un rendu
               d'entite a echoue. Le cadre reste, vide, et le reste de
               l'ecran continue de fonctionner. */
            Draw.centered(ctx, "apercu indisponible", cx, y + h / 2 - 4, Draw.MUTED);
        }

        Draw.centered(ctx, "Glisse la souris", cx, y + h - 12, Draw.MUTED);
    }

    /**
     * La cape equipee, a plat, lue dans sa texture.
     *
     * Une cape Minecraft est une planche de 64 par 32 dont le DOS occupe
     * dix pixels sur seize, a un pixel du coin. On agrandit cette region au
     * cadre : `drawTexture` ne sait pas mettre a l echelle, d ou la matrice.
     *
     * color(1,1,1,1) avant de dessiner : la teinte courante multiplie la
     * texture, et une teinte laissee par un dessin precedent rendrait la
     * cape sombre sans que rien ne l explique.
     */
    /**
     * La piece, en petit, lue dans sa texture. Vrai si elle a ete dessinee.
     *
     * Trois familles portent une texture, et pas la meme disposition —
     * releve sur les cent trente-cinq fichiers poses par le launcher :
     *
     *   cape  64x32  le DOS occupe dix pixels sur seize, a un du coin
     *   back  64x32  les ailes, planche entiere
     *   hat   64x64  le chapeau, planche entiere
     *
     * Pour une cape on decoupe donc le dos ; pour les deux autres on montre
     * la planche. Decouper au hasard d une disposition qu on ne connait pas
     * donnerait un carre de couleur sans forme — pire qu un cadre vide,
     * parce qu on croirait voir la piece.
     *
     * Les neuf autres emplacements — particules, emotes, auras — n ont pas
     * de texture du tout : il n y a rien a montrer, et la carte reprend
     * toute sa largeur pour le texte.
     */
    /* Pas de DrawContext ici, et ce n est pas un oubli : cette methode ne
       pose pas de rectangles, elle lie une texture et la dessine avec
       GlStateManager et DrawableHelper. Le DrawContext de la 1.8.9 est une
       reconstruction locale du projet ; le passer sans s en servir laissait
       croire qu il servait. */
    private boolean dessinerVignette(String id,
                                     int bx, int by, int bw, int bh) {
        if (id == null) return false;
        try {
            fr.evergreen.mods.CosmeticLibrary.Piece piece =
                fr.evergreen.mods.CosmeticLibrary.piece(id);
            if (piece == null || !piece.aTexture()) return false;

            net.minecraft.util.Identifier tex =
                fr.evergreen.mods.CosmeticLibrary.texture(id);
            if (tex == null) return false;

            final int su, sv, sw, sh, tw, th;
            if ("cape".equals(piece.slot)) {
                su = 1; sv = 1; sw = 10; sh = 16; tw = 64; th = 32;
            } else if ("hat".equals(piece.slot)) {
                su = 0; sv = 0; sw = 64; sh = 64; tw = 64; th = 64;
            } else {
                su = 0; sv = 0; sw = 64; sh = 32; tw = 64; th = 32;
            }

            /* Le plus petit des deux rapports : la piece tient entiere et
               garde ses proportions. Etiree, une cape ne ressemble plus a
               une cape. */
            float k = Math.min((float) bw / sw, (float) bh / sh);
            if (k <= 0f) return false;

            int dx = bx + Math.round((bw - sw * k) / 2f);
            int dy = by + Math.round((bh - sh * k) / 2f);

            /* color(1,1,1,1) : la teinte courante multiplie la texture, et
               une teinte laissee par un dessin precedent assombrirait la
               vignette sans que rien ne l explique. */
            com.mojang.blaze3d.platform.GlStateManager.color(1f, 1f, 1f, 1f);
            com.mojang.blaze3d.platform.GlStateManager.enableBlend();
            client.getTextureManager().bindTexture(tex);
            com.mojang.blaze3d.platform.GlStateManager.pushMatrix();
            com.mojang.blaze3d.platform.GlStateManager.translate((float) dx, (float) dy, 0f);
            com.mojang.blaze3d.platform.GlStateManager.scale(k, k, 1f);
            net.minecraft.client.gui.DrawableHelper.drawTexture(
                0, 0, (float) su, (float) sv, sw, sh, (float) tw, (float) th);
            com.mojang.blaze3d.platform.GlStateManager.popMatrix();
            return true;

        } catch (Throwable t) {
            /* Une texture illisible ne doit pas emporter la boutique : la
               carte se dessine sans vignette, comme avant. */
            return false;
        }
    }

    /**
     * L'apercu quand il n'y a pas de monde — donc depuis l'ecran-titre.
     *
     * ------------------------------------------------------------------------
     * Ce que l'ecran disait, et pourquoi c'etait faux
     * ------------------------------------------------------------------------
     *
     * Il ecrivait « Connecte-toi pour te voir ». Un joueur authentifie avec
     * son compte Microsoft, qui venait de choisir ses cosmetiques dans le
     * launcher, lisait donc qu'il n'etait pas connecte. Ce n'etait pas la
     * connexion qui manquait : c'etait le MONDE. Le jeu ne construit l'entite
     * du joueur qu'a l'entree en partie, et sans entite il n'y a rien a
     * rendre.
     *
     * Le message envoyait chercher la panne la ou elle n'etait pas — la pire
     * forme d'erreur d'interface, parce qu'elle fait perdre du temps a
     * quelqu'un qui n'a rien fait de mal.
     *
     * ------------------------------------------------------------------------
     * Ce qu'il montre maintenant
     * ------------------------------------------------------------------------
     *
     * Le joueur, a plat, compose depuis le skin que le launcher depose a cote
     * des capes (voir SkinEverGreen). La cape equipee est dessinee DERRIERE
     * lui, comme elle tombe en jeu. Ce n'est pas un modele tournant, et ca ne
     * pretend pas l'etre — mais c'est bien son skin, sa cape, et c'est ce
     * qu'on vient regarder.
     */
    private void dessinerApercuAPlat(DrawContext ctx) {
        int x = width - PAD - APERCU_W;
        int y = listeY();
        int h = height - y - 52;
        if (h < 60) return;

        Draw.roundRect(ctx, x, y, APERCU_W, h, 2, Draw.alpha(Draw.BG2, 170));
        Draw.outline(ctx, x, y, APERCU_W, h, Draw.LINE);

        final int cx = x + APERCU_W / 2;

        net.minecraft.util.Identifier cape = null;
        try {
            if (fr.evergreen.mods.CosmeticState.has("cape")) {
                cape = fr.evergreen.mods.CapeTexture.get();
            }
        } catch (Throwable ignore) {
        }

        /* La place reservee au dessin : le reste du cadre porte les legendes,
           et empieter dessus donnerait un pied de page illisible. */
        final int hautDessin = h - 30;

        boolean quelqueChose = false;
        try {
            /* Facteur ENTIER : un skin se lit au pixel, et un agrandissement
               fractionnaire melange les voisins. Borne a six pour qu'un
               grand ecran ne donne pas une silhouette qui deborde du cadre. */
            int k = Math.min(6, Math.min((APERCU_W - 16) / 16, (hautDessin - 10) / 32));
            if (k < 1) k = 1;

            final int sh = fr.evergreen.mods.SkinEverGreen.hauteurSilhouette(k);
            final int sy = y + Math.max(4, (hautDessin - sh) / 2);

            /* La cape D'ABORD : elle tombe dans le dos, donc derriere. Dix
               pixels sur seize, a un du coin — la disposition d'une cape
               Minecraft, relevee sur les fichiers poses par le launcher. */
            if (cape != null) {
                com.mojang.blaze3d.platform.GlStateManager.color(1f, 1f, 1f, 1f);
                com.mojang.blaze3d.platform.GlStateManager.enableBlend();
                client.getTextureManager().bindTexture(cape);
                com.mojang.blaze3d.platform.GlStateManager.pushMatrix();
                com.mojang.blaze3d.platform.GlStateManager.translate(
                    (float) (cx - 5 * k), (float) (sy + 7 * k), 0f);
                com.mojang.blaze3d.platform.GlStateManager.scale((float) k, (float) k, 1f);
                net.minecraft.client.gui.DrawableHelper.drawTexture(
                    0, 0, 1f, 1f, 10, 16, 64f, 32f);
                com.mojang.blaze3d.platform.GlStateManager.popMatrix();
                quelqueChose = true;
            }

            int larg = fr.evergreen.mods.SkinEverGreen.silhouette(cx - 8 * k, sy, k);
            if (larg > 0) quelqueChose = true;

        } catch (Throwable t) {
            Draw.centered(ctx, "apercu indisponible", cx, y + h / 2 - 4, Draw.MUTED);
            return;
        }

        /* Le pied du cadre dit ce qu'on regarde, et ce qui manque le cas
           echeant — jamais « connecte-toi » a quelqu'un qui l'est. */
        if (!quelqueChose) {
            Draw.centered(ctx, "rien a montrer", cx, y + h / 2 - 8, Draw.MUTED);
            Draw.centered(ctx, "ni skin ni cape", cx, y + h / 2 + 2, Draw.MUTED);
        }

        String nom = "";
        try { nom = fr.evergreen.mods.SkinEverGreen.pseudo(); } catch (Throwable ignore) { }
        if (nom == null || nom.length() == 0) nom = fr.evergreen.mods.ModManager.pseudo();
        if (nom != null && nom.length() > 0) {
            Draw.centered(ctx, Draw.truncate(nom, APERCU_W - 12), cx, y + h - 24, Draw.TEXT);
        }
        Draw.centered(ctx, "hors partie", cx, y + h - 12, Draw.MUTED);
    }

    private int listeY() {
        return 68;
    }

    /* L'apercu ne s'affiche que si la largeur le permet SANS ecraser la
       grille : sur un ecran etroit, voir les pieces compte plus que se voir
       soi-meme. Une colonne au minimum, toujours. */
    private boolean apercuVisible() {
        int restant = width - PAD * 2 - APERCU_W - CARTE_GAP;
        return restant >= CARTE_W;
    }

    private int largeurGrille() {
        return width - PAD * 2 - (apercuVisible() ? APERCU_W + CARTE_GAP : 0);
    }

    /** Colonnes que la largeur courante autorise, une au minimum. */
    private int colonnes() {
        int dispo = largeurGrille() + CARTE_GAP;
        return Math.max(1, dispo / (CARTE_W + CARTE_GAP));
    }

    /** Rangees que la hauteur courante autorise. */
    private int rangees() {
        int dispo = height - listeY() - 52 + CARTE_GAP;
        if (dispo <= 0) return 0;
        return Math.max(1, dispo / (CARTE_H + CARTE_GAP));
    }

    /* Le defilement reste compte en PIECES et non en rangees : la molette
       doit avancer d'une rangee a la fois, ce que `defiler` obtient en
       multipliant par le nombre de colonnes. Compter en rangees ici
       obligerait a convertir partout ailleurs. */
    private int visibles() {
        return colonnes() * rangees();
    }

    private void drawListe(DrawContext ctx, int mouseX, int mouseY) {
        if (etat == null) {
            Draw.centered(ctx, "Launcher injoignable — la boutique a besoin de lui.",
                          width / 2, height / 2 - 4, Draw.MUTED);
            return;
        }
        final List<BoutiqueEverGreen.Piece> pieces = visible();

        if (pieces.isEmpty()) {
            /* « Catalogue vide » serait faux et decourageant quand ce sont
               les filtres qui excluent tout : le joueur croirait la boutique
               cassee alors qu'il lui suffit de recliquer une pastille. On
               distingue donc les deux, et on dit quoi faire. */
            /* En mode coffre, une liste vide veut presque toujours dire
               « rien de possede » : le catalogue, lui, compte trois cents
               pieces. Afficher « Catalogue vide » y faisait croire a une
               panne. On ne parle de catalogue vide que si le launcher n a
               vraiment rien envoye. */
            boolean filtre = fRarete != 0 || (!coffre && fPossession != 0);
            String titre, aide;
            if (filtre) {
                titre = "Aucune piece avec ces filtres.";
                aide = "Clique les pastilles pour les changer.";
            } else if (etat.pieces.isEmpty()) {
                titre = "Le launcher n'a envoye aucune piece.";
                aide = "Rouvre cet ecran dans un instant ; s'il reste vide, relance le launcher.";
            } else if (coffre) {
                titre = "Tu ne possedes encore aucun cosmetique.";
                aide = etat.pieces.size() + " pieces t'attendent dans la boutique.";
            } else {
                titre = "Aucune piece a afficher.";
                aide = null;
            }
            final int cx = PAD + largeurGrille() / 2;
            if (coffre && !filtre && !etat.pieces.isEmpty()) {
                if (onglet != null) {
                    String lib = LIBELLES.containsKey(onglet) ? LIBELLES.get(onglet).toLowerCase() : onglet;
                    titre = "Aucune piece dans « " + lib + " ».";
                }
                /* Un casier vide est une invitation, pas une impasse : une
                   carte au centre, avec le bouton qui mene a la boutique. */
                final int cw = 260, ch = 92;
                final int x = cx - cw / 2, y = height / 2 - ch / 2 - 10;
                Draw.roundRect(ctx, x, y, cw, ch, 4, Draw.alpha(Draw.BG2, 225));
                Draw.outline(ctx, x, y, cw, ch, Draw.alpha(Draw.LINE, 200));
                Draw.centered(ctx, titre, cx, y + 14, Draw.TEXT);
                Draw.centered(ctx, aide, cx, y + 28, Draw.MUTED);
                final int bw = 150, bh = 22, bx = cx - bw / 2, by = y + ch - bh - 14;
                Ui.boutonAccent(ctx, null, bx, by, bw, bh, "boutique", "OUVRIR LA BOUTIQUE",
                    mouseX, mouseY, null);
                hotspots.add(new Hotspot(bx, by, bw, bh, new Runnable() {
                    public void run() {
                        montrerNotice("Ouverture du launcher...");
                        Fond.executer("launcher", new Runnable() { public void run() {
                            String erreur = LauncherEverGreen.ouvrir("shop");
                            montrerNotice(erreur != null ? erreur
                                        : "Boutique ouverte dans le launcher.");
                        } });
                    }
                }));
                return;
            }
            Draw.centered(ctx, titre, cx, height / 2 - 8, Draw.TEXT2);
            if (aide != null) {
                Draw.centered(ctx, aide, cx, height / 2 + 4, Draw.MUTED);
            }
            return;
        }

        int n = visibles();
        int max = Math.max(0, pieces.size() - n);
        if (offset > max) offset = max;
        if (offset < 0) offset = 0;

        final int cols = colonnes();
        /* Centree : a une ou deux colonnes pres, la grille ne remplit jamais
           exactement la largeur, et le reste colle a gauche se voit. */
        int grilleW = cols * CARTE_W + (cols - 1) * CARTE_GAP;
        /* Centree dans la zone qui lui reste, pas dans l'ecran : avec
           l'apercu a droite, un centrage sur l'ecran entier passerait sous
           le personnage. */
        int x0 = PAD + (largeurGrille() - grilleW) / 2;

        for (int i = offset; i < pieces.size() && i < offset + n; i++) {
            int rang = (i - offset) / cols;
            int col  = (i - offset) % cols;
            int cx = x0 + col * (CARTE_W + CARTE_GAP);
            int cy = listeY() + rang * (CARTE_H + CARTE_GAP);
            drawCarte(ctx, pieces.get(i), cx, cy, mouseX, mouseY);
        }

        if (offset > 0) Draw.centered(ctx, "▲", width / 2, listeY() - 12, Draw.MUTED);
        if (offset < max) Draw.centered(ctx, "▼", width / 2, height - 46, Draw.MUTED);
    }

    /**
     * Une carte : nom, rarete, prix, et une action.
     *
     * Toute la carte est cliquable, pas seulement un petit bouton — a cette
     * taille, viser une zone de seize pixels de haut dans une grille dense
     * est penible, et rien d'autre sur la carte n'est cliquable de toute
     * facon. L'action reste la meme : acheter ce qu'on n'a pas, equiper ce
     * qu'on possede, et rien du tout sur ce qui est deja porte.
     */
    private void drawCarte(DrawContext ctx, final BoutiqueEverGreen.Piece p,
                           int x, int y, int mouseX, int mouseY) {
        final boolean cliquable = !p.equipee;
        boolean survol = cliquable && Draw.hover(mouseX, mouseY, x, y, CARTE_W, CARTE_H);

        Draw.roundRect(ctx, x, y, CARTE_W, CARTE_H, 2,
            survol ? Draw.alpha(Draw.SURFACE, 200) : Draw.alpha(Draw.BG2, 200));
        Draw.outline(ctx, x, y, CARTE_W, CARTE_H, p.equipee ? Draw.ACCENT_T : Draw.LINE);

        /* Le liseré gauche marque ce qui est porte — visible d'un coup d'oeil
           sur toute la grille, sans lire une seule etiquette. */
        Draw.rect(ctx, x, y, 2, CARTE_H, p.equipee ? Draw.ACCENT_T : Draw.LINE);

        /* La vignette occupe la droite ; le texte se retrecit d autant.
           Une carte qui ne portait que des mots obligeait a equiper une
           piece pour savoir a quoi elle ressemble — vingt allers-retours
           pour choisir une cape. */
        final int vw = 30;
        final int vh = CARTE_H - 14;
        final int vx = x + CARTE_W - vw - 6;
        final int vy = y + 7;
        final boolean vignettePosee = dessinerVignette(p.id, vx, vy, vw, vh);

        int tx = x + 8;
        final int largeurTexte = (vignettePosee ? CARTE_W - vw - 20 : CARTE_W - 16);
        Draw.text(ctx, Draw.truncate(p.nom, largeurTexte), tx, y + 7,
                  p.possedee ? Draw.TEXT : Draw.TEXT2);
        /* La rarete ET ou la piece se voit : « rare · dans ton dos ».
           Le nom seul ne dit pas ce qu'on achete, et c'est la question qu'on
           se pose devant une grille de trois cents pieces. */
        String ou = fr.evergreen.mods.CosmeticLibrary.ouCaSeVoitPour(p.id);
        String ligne = ou.length() == 0 ? p.rarete : (p.rarete + " · " + ou);
        Draw.text(ctx, Draw.truncate(ligne, largeurTexte), tx, y + 20, Draw.MUTED);

        String prix = p.possedee ? "possedee" : (p.prix + " OC");
        Draw.text(ctx, prix, tx, y + 32, p.possedee ? Draw.ACCENT : Draw.GOLD);

        /* L'action en bas a droite, en petit : la carte entiere est la zone
           de clic, ce libelle ne fait que dire ce qui arrivera. */
        String libelle = p.equipee ? "EQUIPEE" : (p.possedee ? "Equiper" : "Acheter");
        Draw.text(ctx, libelle,
                  x + CARTE_W - 8 - Draw.width(libelle), y + CARTE_H - 13,
                  p.equipee ? Draw.MUTED : (survol ? Draw.TEXT : Draw.ACCENT));

        if (cliquable) {
            hotspots.add(new Hotspot(x, y, CARTE_W, CARTE_H, new Runnable() {
                public void run() { agir(p); }
            }));
        }
    }

    /**
     * Acheter ou equiper, hors du fil de rendu.
     *
     * Cette methode est appelee depuis mouseClicked(), c'est-a-dire DU FIL
     * DE RENDU. Elle enchainait deux requetes bloquantes de trois secondes
     * chacune : un clic pouvait figer le jeu six secondes, sans rien
     * afficher qui l'explique. Un gel de six secondes ne se lit pas comme
     * une attente, il se lit comme un plantage.
     */
    private void agir(final BoutiqueEverGreen.Piece p) {
        if (enCours) return;      // un clic a la fois, sinon deux achats
        enCours = true;
        montrerNotice(p.possedee ? "Equipement..." : "Achat...");

        Fond.executer("boutique-action", new Runnable() {
            public void run() {
                String erreur = p.possedee
                    ? BoutiqueEverGreen.equiper(p.id)
                    : BoutiqueEverGreen.acheter(p.id);

                if (erreur != null) {
                    montrerNotice(erreur);
                    enCours = false;
                    return;
                }

                /* On relit le catalogue plutot que de modifier la ligne en
                   memoire : un achat change aussi le solde, et peut changer
                   l'equipement. Le launcher fait foi. */
                etat = BoutiqueEverGreen.etat();
                montrerNotice(p.possedee ? p.nom + " equipee." : p.nom + " achetee.");
                enCours = false;
            }
        });
    }

    private void drawPied(DrawContext ctx, int mouseX, int mouseY) {
        if (notice != null) {
            if (System.currentTimeMillis() > noticeUntil) notice = null;
            else Draw.centered(ctx, notice, width / 2, height - 44, Draw.WARN);
        }

        int bw = 120, bh = 22;
        int bx = width - PAD - bw;
        int by = height - 30 - bh;

        /* Le coffre dit ou trouver le reste.
         *
         * Un ecran qui ne montre que ce qu'on possede laisse sans reponse la
         * question suivante — « et pour en avoir d'autres ? ». La reponse
         * tient en une ligne, et elle est cliquable : elle ouvre la boutique
         * du launcher, la seule qui montre les dessins des capes.
         *
         * Place a GAUCHE du bouton Retour et non au centre : le centre porte
         * deja les notices, et deux textes qui se disputent la meme ligne
         * finissent par se recouvrir — c'est arrive une fois, avec le
         * message qui expliquait les cosmetiques et le bouton Quitter. */
        if (coffre) {
            final String invite = "Envie d'en avoir d'autres ? Ouvrir la boutique";
            int lw = Draw.width(invite);
            int lx = PAD;
            int ly = by + (bh - 8) / 2;

            boolean survolL = Draw.hover(mouseX, mouseY, lx, ly - 4, lw, 16);
            Draw.text(ctx, invite, lx, ly, survolL ? Draw.TEXT : Draw.ACCENT_T);
            /* Souligne : sans trait, un texte cliquable au milieu de textes
               qui ne le sont pas ne se distingue d'aucune facon. */
            Draw.rect(ctx, lx, ly + 10, lw, 1,
                      survolL ? Draw.ACCENT_T : Draw.alpha(Draw.ACCENT_T, 120));

            hotspots.add(new Hotspot(lx, ly - 4, lw, 16, new Runnable() {
                public void run() {
                    montrerNotice("Ouverture du launcher...");
                    Fond.executer("launcher", new Runnable() { public void run() {
                        String erreur = LauncherEverGreen.ouvrir("shop");
                        montrerNotice(erreur != null ? erreur
                                    : "Boutique ouverte dans le launcher.");
                    } });
                }
            }));
        }

        boolean survol = Draw.hover(mouseX, mouseY, bx, by, bw, bh);
        Draw.roundRect(ctx, bx, by, bw, bh, 3,
            survol ? Draw.alpha(Draw.SURFACE, 225) : Draw.alpha(Draw.BG2, 210));
        Draw.outline(ctx, bx, by, bw, bh, survol ? Draw.ACCENT : Draw.LINE);
        Draw.centered(ctx, "Retour", bx + bw / 2, by + (bh - 8) / 2,
                      survol ? Draw.TEXT : Draw.TEXT2);
        hotspots.add(new Hotspot(bx, by, bw, bh, new Runnable() {
            public void run() { client.setScreen(parent); }
        }));
    }

    private void montrerNotice(String message) {
        notice = message;
        noticeUntil = System.currentTimeMillis() + 3600;
    }

    /* ------------------------------------------------------------------ */
    /* Interaction                                                         */
    /* ------------------------------------------------------------------ */

    @Override
    protected void mouseClicked(int mouseXReel, int mouseYReel, int button) {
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
                montrerNotice("Action indisponible.");
            }
            return;
        }
        super.mouseClicked(mouseXReel, mouseYReel, button);
    }

    /** Molette : le catalogue defile — deux cents pieces ne tiennent pas. */
    @Override
    public void handleMouse() {
        super.handleMouse();
        defiler(Molette.crans());
    }

    public void defiler(int crans) {
        if (crans == 0 || etat == null) return;
        /* Colonnes et rangees dans le repere AGRANDI, celui du dessin (voir
           render) : calculees ici sur la largeur reelle, elles ne
           correspondaient plus a la grille affichee des que l'echelle des
           menus differait de 100 %, et un cran sautait de travers. */
        final int largeurReelle = this.width;
        final int hauteurReelle = this.height;
        final float f = Echelle.facteur(largeurReelle);
        this.width  = Echelle.virtuel(largeurReelle, f);
        this.height = Echelle.virtuel(hauteurReelle, f);
        try {
            /* Un cran = une rangee, pas une piece. Avancer d'une seule carte
               dans une grille de quatre colonnes decale tout l'alignement et
               donne l'impression que la grille glisse de travers. */
            offset -= crans * colonnes();
            if (offset < 0) offset = 0;
            int max = Math.max(0, visible().size() - visibles());
            if (offset > max) offset = max;
        } finally {
            this.width  = largeurReelle;
            this.height = hauteurReelle;
        }
    }

    /** Echap revient au menu, jamais a l'ecran nul (voir EverGreenScreen). */
    @Override
    protected void keyPressed(char caractere, int touche) {
        if (touche == 1) {
            this.client.setScreen(parent);
            return;
        }
        super.keyPressed(caractere, touche);
    }
}
