package fr.evergreen.mods.screen;

import fr.evergreen.mods.CoffreEverGreen;
import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.BoutiqueEverGreen;
import fr.evergreen.mods.ModManager;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.screen.ingame.InventoryScreen;
import net.minecraft.text.Text;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Le COFFRE du joueur, et le personnage qui porte ce qu il a choisi.
 *
 * ------------------------------------------------------------------------
 * Ce que cet ecran montre, et ce qu'il ne montre pas
 * ------------------------------------------------------------------------
 *
 * TOUT ce que le joueur possede, groupe par emplacement, celle qu'il porte
 * marquee.
 *
 * Cet ecran ne montrait que l'EQUIPE, et le justifiait ici meme : lister le
 * coffre « demanderait de transmettre tout le catalogue au jeu ». Il l'etait
 * deja. `catalogue.json` est ecrit a chaque lancement — dix-huit kilo-octets,
 * deux cent quatre-vingt-douze pieces — pour que le mod sache dessiner la
 * cape des AUTRES joueurs ; il ne manquait que la liste de celles qui
 * appartiennent a celui-ci.
 *
 * Un joueur avec dix-neuf pieces achetees en voyait donc UNE, celle qu'il
 * portait, sans que rien ne lui dise pourquoi.
 *
 * L'apercu, lui, est REEL : c'est le joueur lui-meme qui est dessine, avec
 * sa cape, ses ailes et son chapeau tels que les couches de rendu les
 * posent. Une illustration separee aurait pu mentir ; celle-ci ne peut pas,
 * puisqu'elle passe par exactement le meme chemin que le rendu en jeu.
 *
 * ------------------------------------------------------------------------
 * Acheter se fait AUSSI en jeu (onglet BOUTIQUE)
 * ------------------------------------------------------------------------
 *
 * Le jeu DEMANDE, le launcher DECIDE (BoutiqueEverGreen) : meme route que le
 * bouton Acheter du launcher, meme relais, meme solde. Il n'y a donc pas de
 * seconde boutique a maintenir — cet ecran ne calcule aucun prix. Un achat
 * se confirme d'un second clic.
 */
public class EverGreenCosmetiquesScreen extends Screen {

    private static final int PAD = 24;

    /** Ce que le launcher nomme un emplacement, et ce que le joueur lit. */
    private static final Map<String, String> LIBELLES = Map.ofEntries(
        Map.entry("cape", "Cape"),
        Map.entry("back", "Ailes"),
        Map.entry("hat", "Chapeau"),
        Map.entry("nametag", "Etiquette"),
        Map.entry("aura", "Aura"),
        Map.entry("trail", "Trainee"),
        Map.entry("footstep", "Empreintes"),
        Map.entry("kill", "Effet d'elimination"),
        Map.entry("crosshair", "Viseur"),
        Map.entry("animation", "Animation"),
        Map.entry("background", "Fond de launcher"),
        Map.entry("emote", "Emote"),
        Map.entry("pet", "Compagnon"),
        Map.entry("head", "Halo"));

    private final Screen parent;
    private final List<Hotspot> hotspots = new ArrayList<>();

    private record Hotspot(int x, int y, int w, int h, Runnable action) {
    }

    /** Premiere ligne affichee. Le coffre depasse vite la hauteur d un ecran. */
    private int offset = 0;

    private volatile String notice = null;
    private volatile long noticeUntil = 0;

    public EverGreenCosmetiquesScreen(Screen parent) {
        this(parent, false);
    }

    public EverGreenCosmetiquesScreen(Screen parent, boolean boutique) {
        super(Text.literal("Cosmetiques Oryven"));
        this.parent = parent;
        this.boutique = boutique;
    }

    /* ------------------------------------------------------------------ */
    /* La boutique                                                         */
    /* ------------------------------------------------------------------ */

    private boolean boutique;
    private volatile BoutiqueEverGreen.Etat etat;
    private volatile boolean chargement = false;
    private volatile boolean echec = false;
    private volatile boolean achat = false;
    private String choisi = null;
    private String arme = null;
    private long armeJusqua = 0;
    private int offsetBoutique = 0;
    private String ongletBoutique = null;

    /** Le catalogue, lu hors du fil de rendu a l'ouverture (jamais dans le constructeur). */
    @Override
    protected void init() {
        super.init();
        if (etat == null && !chargement) recharger();
    }

    private void recharger() {
        chargement = true;
        echec = false;
        Thread t = new Thread(() -> {
            try {
                BoutiqueEverGreen.Etat e = BoutiqueEverGreen.etat();
                if (e != null) etat = e; else echec = true;
            } finally {
                chargement = false;
            }
        }, "Oryven-boutique");
        t.setDaemon(true);
        t.start();
    }

    private static int rangRarete(String r) {
        if (r == null) return 0;
        switch (r.toLowerCase()) {
            case "common": return 1;
            case "rare": return 2;
            case "epic": return 3;
            case "legendary": return 4;
            default: return 0;
        }
    }

    private static String libelleRarete(String r) {
        switch (rangRarete(r)) {
            case 1: return "Commun";
            case 2: return "Rare";
            case 3: return "Epique";
            case 4: return "Legendaire";
            default: return r == null ? "" : r;
        }
    }

    private static int couleurRarete(String r) {
        switch (rangRarete(r)) {
            case 2: return Draw.ACCENT_T;
            case 3: return 0xFFB58CFF;
            case 4: return Draw.GOLD;
            default: return Draw.MUTED;
        }
    }

    private static String emplacement(BoutiqueEverGreen.Piece p) {
        CoffreEverGreen.Piece c = CoffreEverGreen.piece(p.id);
        return c == null || c.slot() == null ? "" : c.slot();
    }

    /** Le catalogue de l'emplacement choisi, du plus rare au plus commun. */
    private List<BoutiqueEverGreen.Piece> visibles() {
        BoutiqueEverGreen.Etat e = etat;
        List<BoutiqueEverGreen.Piece> out = new ArrayList<>();
        if (e == null) return out;
        for (BoutiqueEverGreen.Piece p : e.pieces) {
            if (ongletBoutique == null || ongletBoutique.equals(emplacement(p))) out.add(p);
        }
        out.sort((a, b) -> {
            int ra = rangRarete(a.rarete), rb = rangRarete(b.rarete);
            if (ra != rb) return Integer.compare(rb, ra);
            return Integer.compare(b.prix, a.prix);
        });
        return out;
    }

    private BoutiqueEverGreen.Piece pieceChoisie() {
        BoutiqueEverGreen.Etat e = etat;
        if (e == null || choisi == null) return null;
        for (BoutiqueEverGreen.Piece p : e.pieces) if (p.id.equals(choisi)) return p;
        return null;
    }

    @Override
    public boolean shouldPause() {
        return true;
    }

    /* ------------------------------------------------------------------ */

    /* Le facteur d'Echelle de l'image en cours, pour l'apercu d'entite. */
    private float facteurCourant = 1f;

    /* Apercu qui tourne : l'angle (0 = face, 180 = dos), l'etat du glisser, et
       le rectangle du dessin (repere agrandi d'Echelle) pour savoir ou le
       glisser commence. */
    private float apercuYaw = 0f;
    private boolean apercuGlisse = false;
    private int apX, apY, apW, apH;

    /* Le modele du joueur pour l'apercu 3D hors partie, construit une fois et
       garde (le reconstruire a chaque image relirait l'arbre de pieces pour
       rien). On le rebatit seulement si la variante fin/large change. */
    private net.minecraft.client.render.entity.model.PlayerEntityModel apModele;
    private boolean apModeleMince;

    @Override
    public void render(DrawContext ctx, int mouseX, int mouseY, float delta) {
        final float f = Echelle.facteur(this.width);
        final int largeurReelle = this.width;
        final int hauteurReelle = this.height;
        facteurCourant = f;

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

    private int sourisX, sourisY;

    private void dessiner(DrawContext ctx, int mouseX, int mouseY) {
        hotspots.clear();
        sourisX = mouseX;
        sourisY = mouseY;

        /* La video de fond des menus, voilee : la page reste lisible. */
        FondMenu.dessiner(ctx, width, height, 170);

        Map<String, CosmeticState.Piece> equipes = CosmeticState.equipes();
        int tx = ongletMode(ctx, PAD, PAD - 4, "CASIER", !boutique, false, mouseX, mouseY);
        ongletMode(ctx, tx + 4, PAD - 4, "BOUTIQUE", boutique, true, mouseX, mouseY);

        /* Le solde, en haut a droite : celui du launcher si la boutique l'a
           lu, sinon celui depose au lancement. */
        BoutiqueEverGreen.Etat e = etat;
        int coins = e != null ? e.coins : CosmeticState.coins();
        String solde = String.format(java.util.Locale.US, "%,d", coins) + " Ory Coins";
        int sw = Draw.width(solde) + 20;
        int sx = width - PAD - sw;
        Draw.roundRect(ctx, sx, PAD - 5, sw, 18, 3, Draw.alpha(Draw.BG2, 225));
        Draw.outline(ctx, sx, PAD - 5, sw, 18, Draw.alpha(Draw.GOLD, 110));
        Draw.rect(ctx, sx + 8, PAD + 2, 4, 4, Draw.GOLD);
        Draw.text(ctx, solde, sx + 15, PAD, Draw.GOLD);

        Draw.text(ctx, boutique ? "Achete et equipe sans quitter la partie."
                                : equipes.size() + " equipe(s)  ·  clique une piece pour la porter",
                  PAD, PAD + 14, Draw.MUTED);
        Draw.rect(ctx, PAD, PAD + 26, width - PAD * 2, 1, Draw.LINE);

        drawApercu(ctx);
        if (boutique) drawBoutique(ctx, mouseX, mouseY);
        else drawListe(ctx, equipes);
        drawPied(ctx, mouseX, mouseY);
    }

    private int ongletMode(DrawContext ctx, int x, int y, String texte, boolean actif, boolean versBoutique,
                           int mouseX, int mouseY) {
        int w = Draw.width(texte) + 18;
        int h = 15;
        boolean survol = !actif && Draw.hover(mouseX, mouseY, x, y, w, h);
        if (actif) {
            Draw.roundRect(ctx, x, y, w, h, 2, Draw.alpha(Draw.SURFACE, 235));
            Draw.rect(ctx, x + 4, y + h - 2, w - 8, 1, Draw.ACCENT_T);
        } else if (survol) {
            Draw.roundRect(ctx, x, y, w, h, 2, Draw.alpha(Draw.SURFACE, 150));
        }
        Draw.text(ctx, texte, x + 9, y + 4, actif ? Draw.TEXT : survol ? Draw.TEXT2 : Draw.MUTED);
        if (!actif) {
            hotspots.add(new Hotspot(x, y, w, h, () -> { boutique = versBoutique; arme = null; }));
        }
        return x + w;
    }

    /** La colonne de droite : le personnage, tel qu'il est en jeu. */
    private void drawApercu(DrawContext ctx) {
        final int largeur = 150;
        final int x = width - PAD - largeur;
        final int y = PAD + 40;
        final int hauteur = Math.min(220, height - y - 60 - (boutique ? 100 : 0));

        Draw.panel(ctx, x, y, largeur, hauteur, Draw.BG2, Draw.LINE);
        Draw.text(ctx, "APERCU", x + 10, y + 8, Draw.ACCENT_T);

        /* Le rectangle du dessin : le glisser ne tourne le joueur que si on l'a
           saisi lui. */
        apX = x; apY = y; apW = largeur; apH = hauteur;

        if (client == null || client.player == null) {
            /* Depuis le menu principal il n'y a pas de joueur a dessiner —
               le jeu ne construit l'entite qu'a l'entree en partie.
             *
             * L'ecran se contentait de l'annoncer : « Disponible en partie ».
             * C'etait exact, et inutile — c'est precisement hors partie qu'on
             * PREPARE son equipement, au calme. On compose donc le joueur a
             * plat, depuis le skin que le launcher depose a cote des capes,
             * avec la cape equipee derriere lui. Moins beau qu'un modele
             * tournant, et infiniment mieux qu'un cadre vide.
             *
             * Depuis, on dessine le joueur en TROIS DIMENSIONS, qui tourne au
             * glisser, par DrawContext.addPlayerSkin — la meme voie que le
             * widget de skin vanilla, qui n'a besoin ni de monde ni d'entite.
             * La silhouette a plat reste le repli si ce chemin echoue (pas de
             * skin, modeles non charges) : jamais de cadre vide. */
            boolean ok = false;
            try {
                ok = dessinerApercu3DTitre(ctx, x, y, largeur, hauteur);
            } catch (Throwable t) {
                ok = false;
            }
            if (!ok) apercuAPlat(ctx, x, y, largeur, hauteur);
            return;
        }

        /* Le joueur REEL, avec ses couches de rendu — donc ses cosmetiques.
           Une illustration separee aurait pu mentir ; celle-ci passe par le
           meme chemin que l'affichage en jeu.

           La souris fait tourner le regard, comme dans l'inventaire : c'est
           le geste que tout joueur connait deja. */
        int cx = x + largeur / 2;
        int cy = y + hauteur - 18;
        int taille = Math.min(70, hauteur / 3);

        /* drawEntity pose un element a part (DrawContext.addEntity) qui
           IGNORE la matrice : ses coordonnees sont celles de l'ecran reel.
           Dans le repere agrandi d'Echelle, le personnage sortait donc de
           son cadre. On reconvertit tout — cadre, taille, souris. */
        final float f = facteurCourant;
        /* Souris CENTREE sur le cadre (deltas nuls) : aucun regard vers le
           curseur, aucune inclinaison. C'est le mixin (ApercuEntiteMixin) qui
           impose le lacet du corps depuis apercuYaw, sans le plafond de la
           methode — c'est ainsi qu'on voit le dos, donc la cape. */
        final float mcx = (x + largeur / 2f) * f;
        final float mcy = ((y + 20 + cy) / 2f) * f;
        try {
            ApercuTournant.yaw = apercuYaw;
            ApercuTournant.actif = true;
            try {
                InventoryScreen.drawEntity(ctx,
                    Math.round((x + 6) * f), Math.round((y + 20) * f),
                    Math.round((x + largeur - 6) * f), Math.round(cy * f),
                    Math.max(1, Math.round(taille * f)), 0.0625f,
                    mcx, mcy, client.player);
            } finally {
                ApercuTournant.actif = false;
            }
        } catch (Throwable t) {
            /* Le rendu d'entite dans une interface touche a beaucoup de
               choses. S'il echoue, l'ecran doit rester lisible : la liste a
               gauche est l'essentiel, l'apercu le confort. */
            ApercuTournant.actif = false;
            Draw.centered(ctx, "Apercu indisponible",
                          x + largeur / 2, y + hauteur / 2 - 4, Draw.MUTED);
        }
        Draw.centered(ctx, "Glisse pour tourner", x + largeur / 2, y + hauteur - 9, Draw.MUTED);
    }

    /**
     * L'apercu 3D sur l'ecran-titre : le modele du joueur, debout, qui tourne
     * au glisser. Vrai s'il a ete dessine.
     *
     * ------------------------------------------------------------------------
     * Un modele, pas une entite
     * ------------------------------------------------------------------------
     *
     * Hors partie il n'y a ni monde ni entite joueur — `drawEntity` est donc
     * hors de portee. Mais le jeu sait deja dessiner un modele de joueur sans
     * entite : c'est ce que fait le widget de skin de l'ecran d'options, par
     * `DrawContext.addPlayerSkin`. On emprunte exactement la meme voie, avec
     * les memes reglages que ce widget (echelle 0.97*h/2.125, pivot vertical
     * -1.0625). Le lacet est pilote par le glisser (0 = face, 180 = dos).
     *
     * ------------------------------------------------------------------------
     * Ce que ce chemin NE montre pas : la cape
     * ------------------------------------------------------------------------
     *
     * Le rendu GUI de la 1.21 ne dessine que la planche de peau — le corps et
     * ses calques (chapeau, veste, manches). La cape est une couche d'entite a
     * part, qu'on ne peut pas glisser dans ce meme passage special. Elle reste
     * donc visible EN JEU (l'apercu passe alors par l'entite reelle) et dans le
     * repli a plat ci-dessous ; sur le tourne-disque hors partie, seul le skin
     * tourne. C'est la contrainte du pipeline, pas un oubli — mieux vaut un
     * perso en volume sans cape qu'une image figee.
     */
    private boolean dessinerApercu3DTitre(DrawContext ctx, int x, int y, int largeur, int hauteur) {
        net.minecraft.util.Identifier skin = fr.evergreen.mods.SkinEverGreen.texture();
        if (skin == null || client == null || client.getLoadedEntityModels() == null) {
            return false;
        }

        /* Fin ou large : deux arbres de modele differents (bras de trois ou
           quatre pixels). On garde celui qu'on a batit tant que la variante ne
           change pas. */
        boolean mince = fr.evergreen.mods.SkinEverGreen.mince();
        if (apModele == null || apModeleMince != mince) {
            var models = client.getLoadedEntityModels();
            /* On construit la couche de modele a la main plutot que par le
               champ EntityModelLayers.PLAYER_SLIM : dans le jar merge contre
               lequel on compile, ce nom existe en DEUX types (EntityModelLayer
               et EquipmentModelData) et le compilateur prend le mauvais. La
               couche du jeu est pourtant triviale — « player »/« player_slim »
               dans l'espace vanilla, sous-modele « main » — releve sur le
               <clinit> de la classe. */
            net.minecraft.client.render.entity.model.EntityModelLayer couche =
                new net.minecraft.client.render.entity.model.EntityModelLayer(
                    net.minecraft.util.Identifier.ofVanilla(mince ? "player_slim" : "player"), "main");
            apModele = new net.minecraft.client.render.entity.model.PlayerEntityModel(
                models.getModelPart(couche), mince);
            apModeleMince = mince;
        }

        /* addPlayerSkin pose un element GUI special qui IGNORE la matrice
           d'Echelle : ses coordonnees sont celles de l'ecran reel. On
           reconvertit donc le cadre virtuel en pixels reels, comme le fait
           deja l'apercu d'entite en jeu. */
        final float f = facteurCourant;
        int gx1 = Math.round((x + 8) * f);
        int gy1 = Math.round((y + 22) * f);
        int gx2 = Math.round((x + largeur - 8) * f);
        int gy2 = Math.round((y + hauteur - 26) * f);
        int hPix = Math.max(1, gy2 - gy1);

        /* Les reglages du widget de skin vanilla. Tangage a zero : une vue
           droite, pas la legere plongee du widget d'options. Le lacet vient du
           glisser. */
        float echelle = 0.97f * hPix / 2.125f;

        /* La cape : addPlayerSkin ne dessine que le corps. On pose donc la cape en plan, dans le dos : derriere le
           corps quand on le voit de face, devant quand on le voit de dos ; sa largeur suit le cosinus de l'angle,
           ce qui donne l'impression qu'elle tourne avec lui. */
        int cx0 = 0, cy0 = 0, cx1 = 0, cy1 = 0;
        net.minecraft.util.Identifier capeTex = null;
        boolean capeDevant = false;
        try {
            if (fr.evergreen.mods.CosmeticState.has("cape")) capeTex = fr.evergreen.mods.CapeTexture.get();
            if (capeTex != null) {
                final double rad = Math.toRadians(apercuYaw);
                final float c = (float) Math.cos(rad);
                final float hv = hauteur - 48;                 // hauteur du cadre, en pixels virtuels
                final float mh = 0.97f * hv;                   // hauteur du modele
                final float haut = y + 22 + 0.015f * hv;
                final float demi = 5f / 32f * mh * Math.abs(c);
                final float mid = x + largeur / 2f;
                cx0 = Math.round(mid - demi); cx1 = Math.round(mid + demi);
                cy0 = Math.round(haut + 8f / 32f * mh);
                cy1 = Math.round(haut + 24f / 32f * mh);
                if (Math.abs(c) < 0.08f || cx1 <= cx0) capeTex = null;
                capeDevant = c < 0f;
            }
        } catch (Throwable ignore) {
            capeTex = null;
        }
        if (capeTex != null && !capeDevant) {
            ctx.drawTexturedQuad(capeTex, cx0, cy0, cx1, cy1, 1f / 64f, 11f / 64f, 1f / 32f, 17f / 32f);
        }
        ctx.addPlayerSkin(apModele, skin, echelle, 0f, apercuYaw, -1.0625f, gx1, gy1, gx2, gy2);
        if (capeTex != null && capeDevant) {
            ctx.createNewRootLayer();
            ctx.drawTexturedQuad(capeTex, cx0, cy0, cx1, cy1, 1f / 64f, 11f / 64f, 1f / 32f, 17f / 32f);
        }

        String nom = "";
        try {
            nom = fr.evergreen.mods.SkinEverGreen.pseudo();
        } catch (Throwable ignore) {
            /* Le pseudo du launcher fera l'affaire. */
        }
        if (nom == null || nom.isEmpty()) nom = ModManager.pseudo();
        if (nom != null && !nom.isEmpty()) {
            Draw.centered(ctx, Draw.truncate(nom, largeur - 16),
                          x + largeur / 2, y + hauteur - 22, Draw.TEXT);
        }
        Draw.centered(ctx, "Glisse pour tourner", x + largeur / 2, y + hauteur - 9, Draw.MUTED);
        return true;
    }

    /**
     * L'apercu hors partie : le joueur a plat, sa cape derriere lui.
     *
     * Les memes pixels que le modele en trois dimensions — c'est la meme
     * planche de skin — mais poses a plat, ce qui ne demande ni entite ni
     * monde. On y reconnait son personnage, ce qui est tout ce qu'on vient
     * verifier avant de se connecter.
     */
    private void apercuAPlat(DrawContext ctx, int x, int y, int largeur, int hauteur) {
        final int cx = x + largeur / 2;
        final int hautDessin = hauteur - 32;

        net.minecraft.util.Identifier cape = null;
        try {
            if (fr.evergreen.mods.CosmeticState.has("cape")) {
                cape = fr.evergreen.mods.CapeTexture.get();
            }
        } catch (Throwable ignore) {
            /* Pas de cape : la silhouette seule fera l'affaire. */
        }

        boolean quelqueChose = false;
        try {
            /* Facteur ENTIER : un skin se lit au pixel, et un agrandissement
               fractionnaire melange les voisins. Borne a six pour qu'un grand
               ecran ne donne pas une silhouette qui deborde du cadre. */
            int k = Math.min(6, Math.min((largeur - 20) / 16, (hautDessin - 24) / 32));
            if (k < 1) k = 1;

            final int sh = fr.evergreen.mods.SkinEverGreen.hauteurSilhouette(k);
            final int sy = y + 20 + Math.max(0, (hautDessin - 20 - sh) / 2);

            /* La cape D'ABORD : elle tombe dans le dos, donc derriere. Dix
               pixels sur seize, a un du coin — la disposition d'une cape
               Minecraft, relevee sur les fichiers poses par le launcher. */
            if (cape != null) {
                ctx.drawTexturedQuad(cape,
                    cx - 5 * k, sy + 7 * k, cx + 5 * k, sy + 23 * k,
                    1f / 64f, 11f / 64f, 1f / 32f, 17f / 32f);
                quelqueChose = true;
            }

            if (fr.evergreen.mods.SkinEverGreen.silhouette(ctx, cx - 8 * k, sy, k) > 0) {
                quelqueChose = true;
            }
        } catch (Throwable t) {
            Draw.centered(ctx, "Apercu indisponible", cx, y + hauteur / 2 - 4, Draw.MUTED);
            return;
        }

        if (!quelqueChose) {
            Draw.centered(ctx, "Rien a montrer", cx, y + hauteur / 2 - 8, Draw.MUTED);
            Draw.centered(ctx, "ni skin ni cape", cx, y + hauteur / 2 + 2, Draw.MUTED);
        }

        String nom = "";
        try {
            nom = fr.evergreen.mods.SkinEverGreen.pseudo();
        } catch (Throwable ignore) {
            /* Le pseudo du launcher fera l'affaire. */
        }
        if (nom == null || nom.isEmpty()) nom = ModManager.pseudo();
        if (nom != null && !nom.isEmpty()) {
            Draw.centered(ctx, Draw.truncate(nom, largeur - 16),
                          cx, y + hauteur - 22, Draw.TEXT);
        }
        Draw.centered(ctx, "hors partie", cx, y + hauteur - 11, Draw.MUTED);
    }

    /**
     * Le casier : un onglet par emplacement, puis la grille des pieces de
     * cet emplacement, chacune avec sa vignette. Un clic EQUIPE la piece
     * (le launcher verifie qu'elle est possedee). Acheter reste au launcher.
     */
    private String onglet = null;
    private volatile boolean equipement = false;

    private void drawListe(DrawContext ctx, Map<String, CosmeticState.Piece> equipes) {
        final int x = PAD;
        final int w = width - PAD * 2 - 170;
        final int bas = height - 52;
        final int mouseX = sourisX, mouseY = sourisY;

        Map<String, List<CoffreEverGreen.Piece>> coffre = CoffreEverGreen.parEmplacement();

        if (coffre.isEmpty()) {
            /* Un casier vide est une invitation, pas une impasse : une carte
               au centre, avec le bouton qui mene a la boutique. */
            final int cx = x + w / 2;
            final int cw = 260, ch = 92;
            final int bx0 = cx - cw / 2, by0 = height / 2 - ch / 2 - 10;
            Draw.roundRect(ctx, bx0, by0, cw, ch, 4, Draw.alpha(Draw.BG2, 225));
            Draw.outline(ctx, bx0, by0, cw, ch, Draw.alpha(Draw.LINE, 200));
            Draw.centered(ctx, "Ton casier est vide.", cx, by0 + 14, Draw.TEXT);
            Draw.centered(ctx, "Les pieces achetees dans la boutique apparaissent ici.",
                          cx, by0 + 28, Draw.MUTED);
            final int bw = 150, bh = 22, bx = cx - bw / 2, by = by0 + ch - bh - 14;
            Ui.boutonAccent(ctx, null, bx, by, bw, bh, "boutique", "VOIR LA BOUTIQUE",
                            mouseX, mouseY, null);
            hotspots.add(new Hotspot(bx, by, bw, bh, () -> boutique = true));
            return;
        }
        if (onglet == null || !coffre.containsKey(onglet)) onglet = coffre.keySet().iterator().next();

        /* Les onglets : genre et nombre, sur une ou deux lignes. */
        int tx = x;
        int ty = PAD + 34;
        for (Map.Entry<String, List<CoffreEverGreen.Piece>> e : coffre.entrySet()) {
            final String slot = e.getKey();
            String lib = LIBELLES.getOrDefault(slot, slot).toUpperCase() + "  " + e.getValue().size();
            int lw = Draw.width(lib) + 14;
            if (tx + lw > x + w) { tx = x; ty += 18; }
            boolean choisi = slot.equals(onglet);
            boolean survol = Draw.hover(mouseX, mouseY, tx, ty, lw, 15);
            Draw.roundRect(ctx, tx, ty, lw, 15, 3,
                choisi ? Draw.alpha(Draw.ACCENT_T, 70)
                       : survol ? Draw.alpha(Draw.SURFACE, 200) : Draw.alpha(Draw.BG, 170));
            Draw.outline(ctx, tx, ty, lw, 15, choisi ? Draw.ACCENT_T : Draw.alpha(Draw.LINE, 140));
            Draw.text(ctx, lib, tx + 7, ty + 4, choisi ? Draw.TEXT : Draw.TEXT2);
            hotspots.add(new Hotspot(tx, ty, lw, 15, () -> { onglet = slot; offset = 0; }));
            tx += lw + 4;
        }

        int y = ty + 22;
        List<CoffreEverGreen.Piece> pieces = coffre.get(onglet);
        String ou = CoffreEverGreen.ouCaSeVoit(onglet);
        Draw.text(ctx, (ou.isEmpty() ? "" : ou + "  ·  ") + "clique une piece pour l'equiper",
                  x, y, Draw.MUTED);
        if (!CoffreEverGreen.estRendu(onglet)) {
            String m = "pas rendu en jeu";
            Draw.text(ctx, m, x + w - Draw.width(m), y, Draw.WARN);
        }
        y += 14;

        /* La grille : des tuiles carrees, autant de colonnes que la largeur
           le permet. Le defilement se fait par rangee. */
        final int tuile = 64;
        final int gap = 6;
        final int cols = Math.max(1, (w + gap) / (tuile + gap));
        final int rangees = (pieces.size() + cols - 1) / cols;
        final int visibles = Math.max(1, (bas - y) / (tuile + 14 + gap));
        int max = Math.max(0, rangees - visibles);
        if (offset > max) offset = max;
        if (offset < 0) offset = 0;

        final CosmeticState.Piece porte = equipes.get(onglet);
        for (int r = offset; r < rangees && r < offset + visibles; r++) {
            for (int c = 0; c < cols; c++) {
                int i = r * cols + c;
                if (i >= pieces.size()) break;
                final CoffreEverGreen.Piece p = pieces.get(i);
                final boolean equipe = porte != null && p.id().equals(porte.id());
                int px = x + c * (tuile + gap);
                int py = y + (r - offset) * (tuile + 14 + gap);
                boolean survol = Draw.hover(mouseX, mouseY, px, py, tuile, tuile + 14);

                Draw.roundRect(ctx, px, py, tuile, tuile + 14, 3,
                    Draw.alpha(survol ? Draw.SURFACE : Draw.BG2, equipe ? 235 : 180));
                Draw.outline(ctx, px, py, tuile, tuile + 14,
                    equipe ? Draw.ACCENT_T : survol ? Draw.TEXT2 : Draw.alpha(Draw.LINE, 150));
                if (!dessinerVignette(ctx, p, px + 8, py + 6, tuile - 16)) {
                    String init = LIBELLES.getOrDefault(onglet, onglet).substring(0, 1);
                    Draw.centered(ctx, init, px + tuile / 2, py + tuile / 2 - 4, Draw.MUTED);
                }
                String nom = p.nom() != null && !p.nom().isEmpty() ? p.nom() : p.id();
                Draw.text(ctx, Draw.truncate(nom, tuile - 6), px + 3, py + tuile + 2,
                          equipe ? Draw.TEXT : Draw.TEXT2);
                if (equipe) {
                    Draw.roundRect(ctx, px + tuile - 14, py + 3, 11, 11, 3, Draw.ACCENT_T);
                    Draw.centered(ctx, "v", px + tuile - 8, py + 5, 0xFF0E1512);
                } else {
                    hotspots.add(new Hotspot(px, py, tuile, tuile + 14, () -> equiper(p)));
                }
            }
        }

        if (rangees > visibles) {
            String pos = CoffreEverGreen.nombrePossedees() + " piece(s)  ·  rangees "
                       + (offset + 1) + "-" + Math.min(rangees, offset + visibles)
                       + " / " + rangees + "  ·  molette";
            Draw.text(ctx, pos, x, height - 44, Draw.MUTED);
        }
    }

    /* ------------------------------------------------------------------ */
    /* Onglet BOUTIQUE : emplacements, grille, puis achat sous l'apercu    */
    /* ------------------------------------------------------------------ */

    private void drawBoutique(DrawContext ctx, int mouseX, int mouseY) {
        final int x = PAD;
        final int w = width - PAD * 2 - 170;
        final int bas = height - 52;
        BoutiqueEverGreen.Etat e = etat;

        if (e == null) {
            int cx = x + w / 2, cw = 280, ch = 84;
            int bx0 = cx - cw / 2, by0 = height / 2 - ch / 2 - 10;
            Draw.roundRect(ctx, bx0, by0, cw, ch, 4, Draw.alpha(Draw.BG2, 225));
            Draw.outline(ctx, bx0, by0, cw, ch, Draw.alpha(Draw.LINE, 200));
            if (chargement || !echec) {
                Draw.centered(ctx, "Chargement de la boutique...", cx, by0 + 24, Draw.TEXT);
                Draw.centered(ctx, "Le launcher verifie ton solde.", cx, by0 + 38, Draw.MUTED);
            } else {
                Draw.centered(ctx, "Le launcher n'a pas repondu.", cx, by0 + 14, Draw.TEXT);
                Draw.centered(ctx, "Il doit rester ouvert pendant que tu joues.", cx, by0 + 28, Draw.MUTED);
                int bw = 120, bh = 20, bx = cx - bw / 2, by = by0 + ch - bh - 10;
                Ui.boutonAccent(ctx, null, bx, by, bw, bh, null, "REESSAYER", mouseX, mouseY, null);
                hotspots.add(new Hotspot(bx, by, bw, bh, this::recharger));
            }
            return;
        }

        /* Les emplacements, en pastilles : TOUT puis chacun avec son nombre. */
        Map<String, Integer> n = new java.util.LinkedHashMap<>();
        for (BoutiqueEverGreen.Piece p : e.pieces) n.merge(emplacement(p), 1, Integer::sum);
        int tx = x, ty = PAD + 34;
        tx = pastille(ctx, tx, ty, "TOUT  " + e.pieces.size(), ongletBoutique == null, null, mouseX, mouseY);
        for (Map.Entry<String, String> l : LIBELLES.entrySet()) {
            Integer c = n.get(l.getKey());
            if (c == null) continue;
            String lib = l.getValue().toUpperCase() + "  " + c;
            if (tx + Draw.width(lib) + 14 > x + w) { tx = x; ty += 18; }
            tx = pastille(ctx, tx, ty, lib, l.getKey().equals(ongletBoutique), l.getKey(), mouseX, mouseY);
        }

        List<BoutiqueEverGreen.Piece> pieces = visibles();
        int y = ty + 22;
        final int tuile = 64, gap = 6, hTuile = tuile + 26;
        final int cols = Math.max(1, (w + gap) / (tuile + gap));
        /* Sections : Rarissime, Noel, puis le reste. */
        final List<Object> cells = SectionsBoutique.cellules(pieces, cols);
        final int rangees = (cells.size() + cols - 1) / cols;
        final int vis = Math.max(1, (bas - y) / (hTuile + gap));
        int max = Math.max(0, rangees - vis);
        if (offsetBoutique > max) offsetBoutique = max;
        if (offsetBoutique < 0) offsetBoutique = 0;

        for (int r = offsetBoutique; r < rangees && r < offsetBoutique + vis; r++) {
            for (int c = 0; c < cols; c++) {
                int i = r * cols + c;
                if (i >= cells.size()) break;
                final Object cellule = cells.get(i);
                int px = x + c * (tuile + gap);
                int py = y + (r - offsetBoutique) * (hTuile + gap);
                if (cellule instanceof String) {
                    String cell = (String) cellule;
                    int col = SectionsBoutique.couleurDe(cell);
                    Draw.text(ctx, SectionsBoutique.texteDe(cell), px, py + hTuile / 2 - 8, col);
                    Draw.rect(ctx, px, py + hTuile / 2 + 4, cols * (tuile + gap) - gap, 1, Draw.alpha(col, 160));
                    continue;
                }
                if (!(cellule instanceof BoutiqueEverGreen.Piece)) continue;
                final BoutiqueEverGreen.Piece p = (BoutiqueEverGreen.Piece) cellule;
                boolean survol = Draw.hover(mouseX, mouseY, px, py, tuile, hTuile);
                boolean sel = p.id.equals(choisi);
                int rar = couleurRarete(p.rarete);

                Draw.roundRect(ctx, px, py, tuile, hTuile, 3,
                    Draw.alpha(survol || sel ? Draw.SURFACE : Draw.BG2, sel ? 240 : 190));
                Draw.outline(ctx, px, py, tuile, hTuile,
                    sel ? Draw.ACCENT_T : p.equipee ? Draw.alpha(Draw.VERT, 200)
                        : survol ? Draw.TEXT2 : Draw.alpha(Draw.LINE, 150));
                Draw.vGradient(ctx, px + 3, py + 3, tuile - 6, tuile - 8,
                    Draw.alpha(0xFF000000, 80), Draw.alpha(rar, 50));
                if (!dessinerVignette(ctx, CoffreEverGreen.piece(p.id), px + 10, py + 6, tuile - 20)) {
                    String ini = p.nom == null || p.nom.isEmpty() ? "?" : p.nom.substring(0, Math.min(2, p.nom.length())).toUpperCase();
                    int iw = Draw.largeurGrand(ini, 2f);
                    Draw.grand(ctx, ini, px + (tuile - iw) / 2, py + tuile / 2 - 10, 2f, rar);
                }
                Draw.rect(ctx, px + 3, py + tuile - 6, tuile - 6, 2, rar);
                Draw.text(ctx, Draw.truncate(p.nom, tuile - 6), px + 3, py + tuile - 1,
                          p.possedee ? Draw.TEXT : Draw.TEXT2);
                String etiquette = p.equipee ? "EQUIPEE" : p.possedee ? "POSSEDEE" : String.format(java.util.Locale.US, "%,d", p.prix) + " OC";
                Draw.text(ctx, etiquette, px + 3, py + tuile + 10,
                          p.equipee ? Draw.ACCENT_T : p.possedee ? Draw.TEXT2 : Draw.GOLD);
                hotspots.add(new Hotspot(px, py, tuile, hTuile, () -> {
                    if (!p.id.equals(choisi)) arme = null;
                    choisi = p.id;
                }));
            }
        }
        if (rangees > vis) {
            Draw.text(ctx, pieces.size() + " piece(s)  ·  rangees " + (offsetBoutique + 1) + "-"
                         + Math.min(rangees, offsetBoutique + vis) + " / " + rangees + "  ·  molette",
                      x, height - 44, Draw.MUTED);
        }
        drawAchat(ctx, mouseX, mouseY);
    }

    private int pastille(DrawContext ctx, int tx, int ty, String lib, boolean choisie, String slot,
                         int mouseX, int mouseY) {
        int lw = Draw.width(lib) + 14;
        boolean survol = Draw.hover(mouseX, mouseY, tx, ty, lw, 15);
        Draw.roundRect(ctx, tx, ty, lw, 15, 3,
            choisie ? Draw.alpha(Draw.ACCENT_T, 70) : survol ? Draw.alpha(Draw.SURFACE, 200) : Draw.alpha(Draw.BG, 170));
        Draw.outline(ctx, tx, ty, lw, 15, choisie ? Draw.ACCENT_T : Draw.alpha(Draw.LINE, 140));
        Draw.text(ctx, lib, tx + 7, ty + 4, choisie ? Draw.TEXT : Draw.TEXT2);
        hotspots.add(new Hotspot(tx, ty, lw, 15, () -> { ongletBoutique = slot; offsetBoutique = 0; }));
        return tx + lw + 4;
    }

    /** Sous l'apercu : la piece choisie, et le bouton qui l'achete ou l'equipe. */
    private void drawAchat(DrawContext ctx, int mouseX, int mouseY) {
        final int largeur = 150;
        final int x = width - PAD - largeur;
        final int y = PAD + 40 + Math.min(220, height - (PAD + 40) - 60 - 100) + 6;
        final int h = 92;
        Draw.panel(ctx, x, y, largeur, h, Draw.BG2, Draw.LINE);
        BoutiqueEverGreen.Piece p = pieceChoisie();
        if (p == null) {
            Draw.centered(ctx, "Choisis une piece.", x + largeur / 2, y + h / 2 - 4, Draw.MUTED);
            return;
        }
        Draw.text(ctx, Draw.truncate(p.nom, largeur - 16), x + 8, y + 8, Draw.TEXT);
        Draw.text(ctx, libelleRarete(p.rarete), x + 8, y + 20, couleurRarete(p.rarete));
        String ou = CoffreEverGreen.ouCaSeVoit(emplacement(p));
        if (!ou.isEmpty()) Draw.text(ctx, Draw.truncate(ou, largeur - 16), x + 8, y + 32, Draw.MUTED);

        final int bw = largeur - 16, bh = 20, bx = x + 8, by = y + h - bh - 18;
        final BoutiqueEverGreen.Piece piece = p;
        if (p.equipee) {
            Draw.roundRect(ctx, bx, by, bw, bh, 3, Draw.alpha(Draw.ACCENT_T, 50));
            Draw.centered(ctx, "EQUIPEE", bx + bw / 2, by + 6, Draw.ACCENT_T);
        } else if (p.possedee) {
            Ui.boutonAccent(ctx, null, bx, by, bw, bh, null, "EQUIPER", mouseX, mouseY, null);
            hotspots.add(new Hotspot(bx, by, bw, bh, () -> agir(piece)));
        } else {
            int manque = p.prix - etat.coins;
            boolean confirmer = p.id.equals(arme) && System.currentTimeMillis() < armeJusqua;
            if (manque > 0) {
                Draw.roundRect(ctx, bx, by, bw, bh, 3, Draw.alpha(Draw.BG, 220));
                Draw.centered(ctx, "Il manque " + manque + " OC", bx + bw / 2, by + 6, Draw.MUTED);
            } else {
                Ui.boutonAccent(ctx, null, bx, by, bw, bh, null,
                    (confirmer ? "CONFIRMER - " : "ACHETER - ") + String.format(java.util.Locale.US, "%,d", p.prix) + " OC", mouseX, mouseY, null);
                hotspots.add(new Hotspot(bx, by, bw, bh, () -> {
                    if (piece.id.equals(arme) && System.currentTimeMillis() < armeJusqua) {
                        arme = null;
                        agir(piece);
                    } else {
                        arme = piece.id;
                        armeJusqua = System.currentTimeMillis() + 5000;
                    }
                }));
            }
            Draw.centered(ctx, confirmer ? "Clique encore pour payer." : manque > 0 ? "Joue pour en gagner." : "Debite ton compte courant.",
                          bx + bw / 2, by + bh + 5, confirmer ? Draw.WARN : Draw.MUTED);
        }
    }

    /** Acheter ou equiper hors du fil de rendu ; le launcher fait foi, on relit ensuite. */
    private void agir(final BoutiqueEverGreen.Piece p) {
        if (achat) return;
        achat = true;
        showNotice(p.possedee ? "Equipement..." : "Achat...");
        Thread t = new Thread(() -> {
            try {
                String err = p.possedee ? BoutiqueEverGreen.equiper(p.id) : BoutiqueEverGreen.acheter(p.id);
                if (err != null) {
                    showNotice(err);
                    return;
                }
                BoutiqueEverGreen.Etat e = BoutiqueEverGreen.etat();
                if (e != null) etat = e;
                CosmeticState.load();
                CoffreEverGreen.load();
                showNotice(p.possedee ? p.nom + " equipee." : p.nom + " achetee. Elle est dans ton casier.");
            } finally {
                achat = false;
            }
        }, "Oryven-achat");
        t.setDaemon(true);
        t.start();
    }

    /** Equipe hors du fil de rendu : la requete au launcher peut prendre une seconde. */
    private void equiper(final CoffreEverGreen.Piece p) {
        if (equipement) return;
        equipement = true;
        Thread t = new Thread(() -> {
            try {
                String err = fr.evergreen.mods.EquipementEverGreen.equiper(p.id());
                if (err == null) {
                    CosmeticState.load();
                    showNotice((p.nom() != null && !p.nom().isEmpty() ? p.nom() : p.id()) + " equipe(e).");
                } else {
                    showNotice(err);
                }
            } finally {
                equipement = false;
            }
        }, "Oryven-casier");
        t.setDaemon(true);
        t.start();
    }

    /**
     * La piece, en petit, lue dans sa texture. Vrai si elle a ete dessinee.
     *
     * Trois familles portent une texture, et pas la meme disposition — releve
     * sur les cent trente-cinq fichiers que le launcher pose :
     *
     *   cape  64x32  le DOS occupe dix pixels sur seize, a un du coin
     *   back  64x32  les ailes, planche entiere
     *   hat   64x64  le chapeau, planche entiere
     *
     * On decoupe donc le dos d'une cape, et on montre la planche des deux
     * autres. Decouper au hasard d'une disposition qu'on ne connait pas
     * donnerait un carre de couleur sans forme — pire qu'un cadre vide,
     * parce qu'on croirait voir la piece.
     *
     * Les neuf autres emplacements — particules, emotes, auras — n'ont pas de
     * texture du tout. La ligne reprend alors toute sa largeur pour le texte,
     * plutot que de reserver une place a rien.
     *
     * Portage de ce que l'arbre 1.8.9 fait depuis le 03/10. La difference est
     * dans l'API : `drawTexturedQuad` prend des coordonnees NORMALISEES, donc
     * la mise a l'echelle se fait en divisant les pixels par la taille de la
     * planche, sans toucher a la matrice.
     */
    private boolean dessinerVignette(DrawContext ctx, CoffreEverGreen.Piece p,
                                     int bx, int by, int cote) {
        if (p == null || !p.aTexture()) return false;
        try {
            net.minecraft.util.Identifier tex =
                fr.evergreen.mods.CosmeticTexture.duCatalogue(p.tex());
            if (tex == null) return false;

            final float su, sv, sw, sh, tw, th;
            if ("cape".equals(p.slot())) {
                su = 1f; sv = 1f; sw = 10f; sh = 16f; tw = 64f; th = 32f;
            } else if ("hat".equals(p.slot())) {
                su = 0f; sv = 0f; sw = 64f; sh = 64f; tw = 64f; th = 64f;
            } else {
                su = 0f; sv = 0f; sw = 64f; sh = 32f; tw = 64f; th = 32f;
            }

            /* Le plus petit des deux rapports : la piece tient entiere et
               garde ses proportions. Etiree, une cape ne ressemble plus a une
               cape. */
            float k = Math.min(cote / sw, cote / sh);
            int lw = Math.max(1, Math.round(sw * k));
            int lh = Math.max(1, Math.round(sh * k));
            int dx = bx + (cote - lw) / 2;
            int dy = by + (cote - lh) / 2;

            ctx.drawTexturedQuad(tex, dx, dy, dx + lw, dy + lh,
                                 su / tw, (su + sw) / tw, sv / th, (sv + sh) / th);
            return true;

        } catch (Throwable t) {
            /* Une texture illisible ne doit pas emporter l'ecran : la ligne
               se dessine sans vignette, comme avant. */
            return false;
        }
    }

    private void drawPied(DrawContext ctx, int mouseX, int mouseY) {
        final int by = height - 26;
        Draw.rect(ctx, PAD, by - 8, width - PAD * 2, 1, Draw.LINE);

        if (notice != null) {
            if (System.currentTimeMillis() > noticeUntil) {
                notice = null;
            } else {
                Draw.text(ctx, Draw.truncate(notice, width - PAD * 2 - 200),
                          PAD, by + 4, Draw.WARN);
            }
        }

        if (notice == null && !boutique) {
            /* Le casier mene a la boutique, en jeu. */
            final int aw = 150;
            boolean sv = Draw.hover(mouseX, mouseY, PAD, by, aw, 16);
            Draw.roundRect(ctx, PAD, by, aw, 16, 2,
                sv ? Draw.alpha(Draw.SURFACE, 235) : Draw.alpha(Draw.BG2, 190));
            Draw.outline(ctx, PAD, by, aw, 16, sv ? Draw.WARN : Draw.LINE);
            Draw.centered(ctx, "VOIR LA BOUTIQUE", PAD + aw / 2, by + 4,
                          sv ? Draw.TEXT : Draw.TEXT2);
            hotspots.add(new Hotspot(PAD, by, aw, 16, () -> boutique = true));
        }

        final int bw = 74;
        final int bx = width - PAD - bw;
        boolean survol = Draw.hover(mouseX, mouseY, bx, by, bw, 16);
        Draw.roundRect(ctx, bx, by, bw, 16, 2,
            survol ? Draw.alpha(Draw.SURFACE, 235) : Draw.alpha(Draw.BG2, 190));
        Draw.outline(ctx, bx, by, bw, 16, survol ? Draw.ACCENT_T : Draw.LINE);
        Draw.centered(ctx, "RETOUR", bx + bw / 2, by + 4,
                      survol ? Draw.TEXT : Draw.TEXT2);
        hotspots.add(new Hotspot(bx, by, bw, 16, () -> this.client.setScreen(parent)));
    }

    private void showNotice(String texte) {
        notice = texte;
        noticeUntil = System.currentTimeMillis() + 4000;
    }

    /* ------------------------------------------------------------------ */

    /* Le coffre depasse la hauteur d un ecran des la dixieme piece : sans
       molette, tout ce qui suit serait inatteignable. */
    @Override
    public boolean mouseScrolled(double mx, double my, double h, double v) {
        if (boutique) offsetBoutique -= (int) Math.signum(v);
        else offset -= (int) Math.signum(v);
        return true;
    }

    @Override
    public boolean mouseClicked(net.minecraft.client.gui.Click click, boolean doubleClic) {
        final float f = Echelle.facteur(this.width);
        final double mx = click.x() / f;
        final double my = click.y() / f;

        if (click.button() != 0) return super.mouseClicked(click, doubleClic);

        /* Saisir l'apercu arme le glisser : le joueur tournera tant qu'on garde
           le bouton. L'apercu ne porte aucune zone cliquable. */
        boolean surApercu = Draw.hover(mx, my, apX, apY, apW, apH);
        if (surApercu) apercuGlisse = true;

        for (int i = hotspots.size() - 1; i >= 0; i--) {
            Hotspot h = hotspots.get(i);
            if (!Draw.hover(mx, my, h.x(), h.y(), h.w(), h.h())) continue;
            try {
                h.action().run();
            } catch (Exception e) {
                showNotice("Action indisponible.");
            }
            return true;
        }
        if (surApercu) return true;
        return super.mouseClicked(click, doubleClic);
    }

    @Override
    public boolean mouseDragged(net.minecraft.client.gui.Click click, double dx, double dy) {
        if (apercuGlisse && click.button() == 0) {
            final float f = Echelle.facteur(this.width);
            apercuYaw = norme(apercuYaw + (float) (dx / f) * 1.3f);
            return true;
        }
        return super.mouseDragged(click, dx, dy);
    }

    @Override
    public boolean mouseReleased(net.minecraft.client.gui.Click click) {
        if (click.button() == 0) apercuGlisse = false;
        return super.mouseReleased(click);
    }

    /** Ramene un angle dans [0, 360). */
    private static float norme(float a) {
        a %= 360f;
        return a < 0 ? a + 360f : a;
    }

    @Override
    public boolean keyPressed(net.minecraft.client.input.KeyInput entree) {
        if (entree.getKeycode() == 256) {        // Echap
            this.client.setScreen(parent);
            return true;
        }
        return super.keyPressed(entree);
    }
}
