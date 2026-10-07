package fr.evergreen.mods;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.texture.NativeImage;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.util.Identifier;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * Le skin du joueur, lisible AVANT d'entrer en partie.
 *
 * ------------------------------------------------------------------------
 * Pourquoi il ne suffisait pas de demander au jeu
 * ------------------------------------------------------------------------
 *
 * Minecraft ne telecharge le skin qu'a l'entree en partie, par le
 * gestionnaire de skins attache aux entites joueur. Depuis l'ecran-titre il
 * n'y a ni monde ni entite : `client.player` est nul, et il n'existe
 * litteralement rien a dessiner.
 *
 * Les ecrans EverGreen en tiraient la mauvaise conclusion : « Connecte-toi
 * pour te voir », affiche a quelqu'un qui venait de se connecter avec son
 * compte Microsoft. Ce n'etait pas la connexion qui manquait, c'etait le
 * MONDE, et le message envoyait chercher la panne la ou elle n'etait pas.
 *
 * Le launcher, lui, connait le skin depuis l'authentification. Il le depose
 * a cote des capes, et cette classe le relit — exactement le chemin que
 * CosmeticTexture emprunte deja, qui fonctionne et ne demande aucun reseau
 * au jeu.
 *
 * ------------------------------------------------------------------------
 * Deux dispositions de skin, pas une
 * ------------------------------------------------------------------------
 *
 * Depuis la 1.8, un skin fait 64x64 et porte un bras et une jambe propres a
 * chaque cote. Les skins d'avant font 64x32 : il n'y a qu'un bras et qu'une
 * jambe, et le jeu les REFLETE pour l'autre cote. Dessiner un 64x32 comme un
 * 64x64 irait lire hors image — en pratique, deux membres transparents. La
 * hauteur est donc relevee sur l'image, jamais supposee.
 *
 * ------------------------------------------------------------------------
 * Ce qui differe de l'arbre 1.8.9
 * ------------------------------------------------------------------------
 *
 * Le dessin. `drawTexturedQuad` prend des coordonnees NORMALISEES : la mise
 * a l'echelle se fait en donnant un rectangle de destination plus grand,
 * sans toucher a la matrice ni au gestionnaire d'etat. Le reste — lecture du
 * profil, controle des dimensions, decoupe — est identique.
 */
public final class SkinEverGreen {

    /* ------------------------------------------------------------------ */
    /* Decoupe d'un skin, en pixels de la planche                          */
    /* ------------------------------------------------------------------ */

    /** La face, sans le calque de chapeau. */
    private static final int[] VISAGE = { 8, 8, 8, 8 };
    /** Le calque de chapeau, par-dessus la face. */
    private static final int[] CHAPEAU = { 40, 8, 8, 8 };

    private static final int[] TORSE       = { 20, 20, 8, 12 };
    private static final int[] TORSE_SUR   = { 20, 36, 8, 12 };
    private static final int[] JAMBE_D     = { 4, 20, 4, 12 };
    private static final int[] JAMBE_D_SUR = { 4, 36, 4, 12 };
    private static final int[] JAMBE_G     = { 20, 52, 4, 12 };
    private static final int[] JAMBE_G_SUR = { 4, 52, 4, 12 };

    /* Les bras : seule leur LARGEUR change d'une variante a l'autre, l'origine
       reste la meme. Un bras fin fait trois pixels, et les quatre du modele
       classique mordraient alors sur la face suivante de la planche — une
       colonne prise au cote du bras, collee sur son avant. */
    private static final int BRAS_D_U = 44, BRAS_D_V = 20;
    private static final int BRAS_D_SUR_V = 36;
    private static final int BRAS_G_U = 36, BRAS_G_V = 52;
    private static final int BRAS_G_SUR_U = 52;

    /* ------------------------------------------------------------------ */

    private static Identifier texture = null;
    private static int hauteurImage = 64;
    private static boolean tente = false;

    private static String nom = "";
    private static String uuid = "";
    private static boolean slim = false;
    private static boolean profilLu = false;

    private SkinEverGreen() {
    }

    private static Path dossier() {
        Path base = CosmeticState.baseDir();
        return base == null ? null : base.resolve("skin");
    }

    /* ------------------------------------------------------------------ */
    /* Profil                                                              */
    /* ------------------------------------------------------------------ */

    private static void lireProfil() {
        if (profilLu) return;
        profilLu = true;

        Path dir = dossier();
        if (dir == null) return;
        Path f = dir.resolve("profil.json");
        if (!Files.isReadable(f)) return;

        try {
            String brut = new String(Files.readAllBytes(f), StandardCharsets.UTF_8);
            JsonObject o = JsonParser.parseString(brut).getAsJsonObject();
            if (o.has("nom")) nom = borner(o.get("nom").getAsString(), 32);
            if (o.has("uuid")) uuid = borner(o.get("uuid").getAsString(), 40);
            if (o.has("variante")) slim = "slim".equals(o.get("variante").getAsString());
        } catch (Exception e) {
            /* Un profil illisible ne vaut pas un ecran en moins : on retombe
               sur le pseudo que ModManager connait deja. */
            EverGreenModsEntrypoint.LOGGER.warn("Profil de skin illisible — ignore.");
        }
    }


    /**
     * Borne une chaine lue sur le disque.
     *
     * Ce fichier est ecrit par le launcher, mais il vit dans le dossier de
     * jeu : n'importe quel programme local peut l'y remplacer. Un pseudo de
     * dix mille caracteres ne compromettrait rien, mais il traverserait tout
     * l'ecran et par-dessus le reste — un defaut d'affichage qu'on
     * chercherait longtemps.
     *
     * Les ecrans tronquent deja ce qu'ils dessinent ; borner ICI fait que
     * ce soit vrai de TOUS les appelants, y compris ceux qu'on ecrira
     * ensuite.
     */
    private static String borner(String s, int max) {
        if (s == null) return "";
        return s.length() <= max ? s : s.substring(0, max);
    }

    /** Le pseudo depose par le launcher, ou une chaine vide. */
    public static String pseudo() {
        lireProfil();
        return nom;
    }

    /** L'identifiant du compte, ou une chaine vide. */
    public static String identifiant() {
        lireProfil();
        return uuid;
    }

    /** Vrai si les bras font trois pixels de large au lieu de quatre. */
    public static boolean estFin() {
        lireProfil();
        return slim;
    }

    /* ------------------------------------------------------------------ */
    /* Texture                                                             */
    /* ------------------------------------------------------------------ */

    /**
     * La texture du skin, ou null s'il n'y en a pas.
     *
     * Memorisee : ces methodes sont appelees a chaque image de rendu d'un
     * ecran, et relire un PNG soixante fois par seconde saturerait le disque
     * pour une image qui ne change pas.
     */
    public static synchronized Identifier get() {
        if (tente) return texture;
        tente = true;

        try {
            Path dir = dossier();
            if (dir == null) return null;
            Path f = dir.resolve("active.png");
            if (!Files.isReadable(f)) return null;

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.getTextureManager() == null) return null;

            try (InputStream in = Files.newInputStream(f)) {
                NativeImage image = NativeImage.read(in);
                if (image == null) return null;

                /* Une planche de skin fait 64 de large. Autre chose n'est pas
                   un skin, et la decouper donnerait un collage de pixels pris
                   au hasard — pire qu'un cadre vide, parce qu'on croirait
                   voir quelqu'un. */
                if (image.getWidth() != 64
                    || (image.getHeight() != 64 && image.getHeight() != 32)) {
                    EverGreenModsEntrypoint.LOGGER.warn(
                        "Skin aux dimensions inattendues ({}x{}) — apercu ignore.",
                        image.getWidth(), image.getHeight());
                    image.close();
                    return null;
                }

                hauteurImage = image.getHeight();
                Identifier nouvel = Identifier.of("evergreen", "textures/joueur/skin.png");
                client.getTextureManager().registerTexture(
                    nouvel, new NativeImageBackedTexture(() -> "evergreen:skin", image));
                texture = nouvel;
            }
        } catch (Throwable t) {
            EverGreenModsEntrypoint.LOGGER.warn("Skin illisible — apercu ignore.");
            texture = null;
        }
        return texture;
    }

    /** Vrai si un skin est effectivement disponible. */
    public static boolean present() {
        return get() != null;
    }

    /**
     * Oublie le skin charge.
     *
     * A appeler si le launcher le remplace en cours de partie. Sans cela, la
     * memorisation ci-dessus empecherait tout changement de prendre effet
     * avant le redemarrage du jeu.
     */
    public static synchronized void invalider() {
        MinecraftClient client = MinecraftClient.getInstance();
        if (texture != null && client != null && client.getTextureManager() != null) {
            try {
                client.getTextureManager().destroyTexture(texture);
            } catch (Throwable ignore) {
                /* La destruction est un nettoyage, pas une obligation. */
            }
        }
        texture = null;
        tente = false;
        profilLu = false;
    }

    /* ------------------------------------------------------------------ */
    /* Dessin                                                              */
    /* ------------------------------------------------------------------ */

    /**
     * Un morceau de la planche, agrandi d'un facteur ENTIER.
     *
     * Entier, et non flottant : une tete de skin fait huit pixels de cote, et
     * l'agrandir d'un facteur fractionnaire melange les pixels voisins — le
     * resultat est flou la ou l'original est net. C'est le defaut qu'on voit
     * sur la plupart des apercus de skin mal faits.
     */
    private static void morceau(DrawContext ctx, Identifier tex,
                                int u, int v, int w, int h, int x, int y, int k) {
        if (k <= 0 || w <= 0 || h <= 0) return;
        ctx.drawTexturedQuad(tex, x, y, x + w * k, y + h * k,
                             u / 64f, v / (float) hauteurImage,
                             (u + w) / 64f, (v + h) / (float) hauteurImage);
    }

    private static void morceau(DrawContext ctx, Identifier tex,
                                int[] zone, int x, int y, int k) {
        morceau(ctx, tex, zone[0], zone[1], zone[2], zone[3], x, y, k);
    }

    /**
     * La tete du joueur, calque de chapeau compris, dans un carre de `taille`.
     *
     * Rend vrai si elle a ete dessinee. Faux quand il n'y a pas de skin :
     * l'appelant pose alors ce qu'il posait avant — un carre de couleur —
     * plutot que de laisser un trou.
     */
    public static boolean tete(DrawContext ctx, int x, int y, int taille) {
        Identifier tex = get();
        if (tex == null || ctx == null || taille < 8) return false;

        final int k = Math.max(1, taille / 8);
        try {
            morceau(ctx, tex, VISAGE, x, y, k);
            morceau(ctx, tex, CHAPEAU, x, y, k);
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    /**
     * Le joueur ENTIER, a plat, vu de face.
     *
     * Pas un modele en trois dimensions : le dessiner demanderait une entite,
     * donc un monde, donc exactement ce qui manque ici. Une silhouette a plat
     * se compose en revanche des memes pixels, et montre ce qu'on vient
     * verifier — la tete, le torse, la couleur des manches.
     *
     * Limite assumee sur les skins 64x32 : leurs membres gauches n'existent
     * pas dans la planche, le jeu REFLETE les droits. On reprend les droits
     * sans les refleter. Sur une vue de face et des skins presque toujours
     * symetriques l'ecart ne se voit pas ; sur un skin asymetrique d'avant
     * 2014, il se verrait, et c'est le prix d'un apercu a plat.
     *
     * @return la largeur occupee, ou 0 si rien n'a ete dessine
     */
    public static int silhouette(DrawContext ctx, int x, int y, int k) {
        Identifier tex = get();
        if (tex == null || ctx == null || k <= 0) return 0;

        final int bras = largeurBras();
        final boolean moderne = hauteurImage == 64;

        try {
            /* Le torse est le repere : huit pixels de large, les bras de part
               et d'autre. L'ensemble est centre dans la largeur rendue. */
            final int torseX = x + bras * k;

            morceau(ctx, tex, TORSE, torseX, y + 8 * k, k);
            morceau(ctx, tex, JAMBE_D, torseX, y + 20 * k, k);
            morceau(ctx, tex, moderne ? JAMBE_G : JAMBE_D, torseX + 4 * k, y + 20 * k, k);

            /* Vu DE FACE : le bras droit du joueur est a notre gauche. */
            morceau(ctx, tex, BRAS_D_U, BRAS_D_V, bras, 12, torseX - bras * k, y + 8 * k, k);
            if (moderne) {
                morceau(ctx, tex, BRAS_G_U, BRAS_G_V, bras, 12, torseX + 8 * k, y + 8 * k, k);
            } else {
                morceau(ctx, tex, BRAS_D_U, BRAS_D_V, bras, 12, torseX + 8 * k, y + 8 * k, k);
            }

            morceau(ctx, tex, VISAGE, torseX, y, k);

            /* Les calques par-dessus, dans le meme ordre : transparents la ou
               il n'y a rien, et dessines avant ils seraient recouverts. Un
               skin 64x32 n'en a qu'un, le chapeau — les autres n'existaient
               pas encore. */
            if (moderne) {
                morceau(ctx, tex, TORSE_SUR, torseX, y + 8 * k, k);
                morceau(ctx, tex, JAMBE_D_SUR, torseX, y + 20 * k, k);
                morceau(ctx, tex, JAMBE_G_SUR, torseX + 4 * k, y + 20 * k, k);
                morceau(ctx, tex, BRAS_D_U, BRAS_D_SUR_V, bras, 12,
                        torseX - bras * k, y + 8 * k, k);
                morceau(ctx, tex, BRAS_G_SUR_U, BRAS_G_V, bras, 12,
                        torseX + 8 * k, y + 8 * k, k);
            }
            morceau(ctx, tex, CHAPEAU, torseX, y, k);

            return largeurSilhouette(k);
        } catch (Throwable t) {
            return 0;
        }
    }

    /** Hauteur occupee par la silhouette, pour un facteur donne. */
    public static int hauteurSilhouette(int k) {
        return 32 * k;
    }

    /** Largeur occupee par la silhouette, pour un facteur donne. */
    public static int largeurSilhouette(int k) {
        return (8 + largeurBras() * 2) * k;
    }

    /** Trois pixels pour un bras fin, quatre pour un bras classique. */
    private static int largeurBras() {
        return estFin() ? 3 : 4;
    }
}
