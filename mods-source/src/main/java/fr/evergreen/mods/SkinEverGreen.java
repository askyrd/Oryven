package fr.evergreen.mods;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.util.Identifier;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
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
 * Les ecrans EverGreen en tiraient la mauvaise conclusion. La boutique
 * affichait « Connecte-toi pour te voir » — a quelqu'un qui venait de se
 * connecter avec son compte Microsoft. Ce n'etait pas la connexion qui
 * manquait, c'etait le MONDE, et le message envoyait chercher la panne la
 * ou elle n'etait pas.
 *
 * Le launcher, lui, connait le skin depuis l'authentification. Il le depose
 * donc a cote des capes, et cette classe le relit — exactement le chemin
 * deja emprunte par CapeTexture et WingTexture, qui fonctionne depuis le
 * debut et ne demande aucun reseau au jeu.
 *
 * ------------------------------------------------------------------------
 * Deux dispositions de skin, pas une
 * ------------------------------------------------------------------------
 *
 * Depuis la 1.8, un skin fait 64x64 et porte un deuxieme bras et une
 * deuxieme jambe, propres a chaque cote. Les skins d'avant font 64x32 : il
 * n'y a qu'un bras et qu'une jambe, et le jeu les REFLETE pour l'autre
 * cote. Dessiner un 64x32 comme un 64x64 irait lire des pixels hors image —
 * en pratique, deux membres transparents.
 *
 * La hauteur est donc relevee sur l'image elle-meme, et non supposee.
 *
 * ------------------------------------------------------------------------
 * La variante, dite et non devinee
 * ------------------------------------------------------------------------
 *
 * « Slim » donne des bras de trois pixels au lieu de quatre. Le jeu la
 * deduit de l'UUID quand il n'a rien d'autre, ce qui tombe juste une fois
 * sur deux. Mojang, lui, la dit dans le profil : le launcher la transmet
 * dans profil.json, et un bras de la bonne largeur evite une colonne de
 * pixels transparents sur le flanc.
 */
public final class SkinEverGreen {

    /* ------------------------------------------------------------------ */
    /* Decoupe d'un skin, en pixels de la planche                          */
    /* ------------------------------------------------------------------ */

    /** La face, sans le calque de chapeau. */
    public static final int[] VISAGE = { 8, 8, 8, 8 };
    /** Le calque de chapeau, par-dessus la face. */
    public static final int[] CHAPEAU = { 40, 8, 8, 8 };

    private static final int[] TORSE      = { 20, 20, 8, 12 };
    private static final int[] TORSE_SUR  = { 20, 36, 8, 12 };
    private static final int[] JAMBE_D    = { 4, 20, 4, 12 };
    private static final int[] JAMBE_D_SUR= { 4, 36, 4, 12 };
    private static final int[] JAMBE_G    = { 20, 52, 4, 12 };
    private static final int[] JAMBE_G_SUR= { 4, 52, 4, 12 };

    /* Les bras : seule leur LARGEUR change d'une variante a l'autre, l'origine
       reste la meme. Un bras fin fait trois pixels, et les quatre du modele
       classique mordraient alors sur la face suivante de la planche — une
       colonne de pixels pris au cote du bras, collee sur son avant. */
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
        Path base = CosmeticState.cosmeticDir();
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
            /* Gson 2.2.4, celui que la 1.8.9 embarque : `new JsonParser().parse`
               et non `JsonParser.parseString`, apparu bien plus tard. Meme
               forme que CosmeticState. */
            JsonObject o = new JsonParser().parse(brut).getAsJsonObject();
            if (o.has("nom")) nom = borner(o.get("nom").getAsString(), 32);
            if (o.has("uuid")) uuid = borner(o.get("uuid").getAsString(), 40);
            if (o.has("variante")) slim = "slim".equals(o.get("variante").getAsString());
        } catch (Exception e) {
            /* Un profil illisible ne vaut pas un ecran en moins : on
               retombe sur le pseudo que ModManager connait deja. */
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
    public static Identifier get() {
        if (tente) return texture;
        tente = true;

        Path dir = dossier();
        if (dir == null) return null;
        Path f = dir.resolve("active.png");
        if (!Files.isReadable(f)) return null;

        InputStream in = null;
        try {
            in = Files.newInputStream(f);
            BufferedImage image = ImageIO.read(in);
            if (image == null) return null;

            /* Une planche de skin fait 64 de large. Autre chose n'est pas un
               skin, et la decouper donnerait un collage de pixels pris au
               hasard — pire qu'un cadre vide, parce qu'on croirait voir
               quelqu'un. */
            if (image.getWidth() != 64 || (image.getHeight() != 64 && image.getHeight() != 32)) {
                EverGreenModsEntrypoint.LOGGER.warn(
                    "Skin aux dimensions inattendues (" + image.getWidth() + "x"
                    + image.getHeight() + ") — apercu ignore.");
                return null;
            }

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.getTextureManager() == null) return null;

            hauteurImage = image.getHeight();
            Identifier nouvel = new Identifier("evergreen", "textures/joueur/skin.png");
            client.getTextureManager().loadTexture(nouvel, new NativeImageBackedTexture(image));
            texture = nouvel;
            return texture;

        } catch (Exception e) {
            EverGreenModsEntrypoint.LOGGER.warn("Skin illisible — apercu ignore.");
            return null;
        } finally {
            if (in != null) {
                try { in.close(); } catch (Exception ignored) { }
            }
        }
    }

    /** Vrai si un skin est effectivement disponible. */
    public static boolean present() {
        return get() != null;
    }

    /**
     * Oublie le skin charge.
     *
     * A appeler si le launcher le remplace en cours de partie. Sans cela,
     * la memorisation ci-dessus empecherait tout changement de prendre effet
     * avant le redemarrage du jeu.
     */
    public static void invalider() {
        MinecraftClient client = MinecraftClient.getInstance();
        if (texture != null && client != null && client.getTextureManager() != null) {
            try { client.getTextureManager().close(texture); } catch (Exception ignored) { }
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
     * Entier, et non flottant : un skin fait huit pixels de cote pour une
     * tete, et l'agrandir d'un facteur fractionnaire melange les pixels
     * voisins — le resultat est flou la ou l'original est net. C'est le
     * defaut qu'on voit sur la plupart des apercus de skin mal faits.
     */
    private static void morceau(int u, int v, int w, int h, int x, int y, int k) {
        if (k <= 0 || w <= 0 || h <= 0) return;
        com.mojang.blaze3d.platform.GlStateManager.pushMatrix();
        com.mojang.blaze3d.platform.GlStateManager.translate((float) x, (float) y, 0f);
        com.mojang.blaze3d.platform.GlStateManager.scale((float) k, (float) k, 1f);
        net.minecraft.client.gui.DrawableHelper.drawTexture(
            0, 0, (float) u, (float) v, w, h, 64f, (float) hauteurImage);
        com.mojang.blaze3d.platform.GlStateManager.popMatrix();
    }

    private static void morceau(int[] zone, int x, int y, int k) {
        morceau(zone[0], zone[1], zone[2], zone[3], x, y, k);
    }

    /**
     * La tete du joueur, calque de chapeau compris, dans un carre de `taille`.
     *
     * Rend vrai si elle a ete dessinee. Faux quand il n'y a pas de skin :
     * l'appelant pose alors ce qu'il posait avant — un carre de couleur —
     * plutot que de laisser un trou.
     */
    public static boolean tete(int x, int y, int taille) {
        Identifier tex = get();
        if (tex == null || taille < 8) return false;

        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.getTextureManager() == null) return false;

        final int k = Math.max(1, taille / 8);
        try {
            /* color(1,1,1,1) d'abord : la teinte courante MULTIPLIE la
               texture, et une teinte laissee par un dessin precedent
               assombrirait le visage sans que rien ne l'explique. */
            com.mojang.blaze3d.platform.GlStateManager.color(1f, 1f, 1f, 1f);
            com.mojang.blaze3d.platform.GlStateManager.enableBlend();
            client.getTextureManager().bindTexture(tex);
            morceau(VISAGE, x, y, k);
            morceau(CHAPEAU, x, y, k);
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
     * Le repere interne fait 32 de haut, celui du modele vanilla : la tete
     * occupe le quart superieur, le torse et les bras la moitie, les jambes
     * le reste. On multiplie par un facteur ENTIER — un facteur fractionnaire
     * melangerait les pixels voisins, et rendrait flou ce qui est net.
     *
     * Limite assumee sur les skins 64x32 : leurs membres gauches n'existent
     * pas dans la planche, le jeu REFLETE les droits. On reprend les droits
     * sans les refleter, faute de pouvoir retourner une texture avec les
     * primitives de cette version. Sur une vue de face et des skins presque
     * toujours symetriques, l'ecart ne se voit pas ; sur un skin asymetrique
     * d'avant 2014, il se verrait, et c'est le prix d'un apercu a plat.
     *
     * @return la largeur occupee, ou 0 si rien n'a ete dessine
     */
    public static int silhouette(int x, int y, int k) {
        Identifier tex = get();
        if (tex == null || k <= 0) return 0;

        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.getTextureManager() == null) return 0;

        final int bras = largeurBras();
        final boolean moderne = hauteurImage == 64;

        try {
            com.mojang.blaze3d.platform.GlStateManager.color(1f, 1f, 1f, 1f);
            com.mojang.blaze3d.platform.GlStateManager.enableBlend();
            client.getTextureManager().bindTexture(tex);

            /* Le torse est le repere : huit pixels de large, les bras de part
               et d'autre. L'ensemble est centre dans la largeur rendue. */
            final int torseX = x + bras * k;

            morceau(TORSE, torseX, y + 8 * k, k);
            morceau(JAMBE_D, torseX, y + 20 * k, k);
            morceau(moderne ? JAMBE_G : JAMBE_D, torseX + 4 * k, y + 20 * k, k);

            /* Vu DE FACE : le bras droit du joueur est a notre gauche. */
            morceau(BRAS_D_U, BRAS_D_V, bras, 12, torseX - bras * k, y + 8 * k, k);
            if (moderne) {
                morceau(BRAS_G_U, BRAS_G_V, bras, 12, torseX + 8 * k, y + 8 * k, k);
            } else {
                morceau(BRAS_D_U, BRAS_D_V, bras, 12, torseX + 8 * k, y + 8 * k, k);
            }

            morceau(VISAGE, torseX, y, k);

            /* Les calques par-dessus, dans le meme ordre : transparents la ou
               il n'y a rien, et dessines avant ils seraient recouverts. Un
               skin 64x32 n'en a qu'un, le chapeau — les autres n'existaient
               pas encore. */
            if (moderne) {
                morceau(TORSE_SUR, torseX, y + 8 * k, k);
                morceau(JAMBE_D_SUR, torseX, y + 20 * k, k);
                morceau(JAMBE_G_SUR, torseX + 4 * k, y + 20 * k, k);
                morceau(BRAS_D_U, BRAS_D_SUR_V, bras, 12, torseX - bras * k, y + 8 * k, k);
                morceau(BRAS_G_SUR_U, BRAS_G_V, bras, 12, torseX + 8 * k, y + 8 * k, k);
            }
            morceau(CHAPEAU, torseX, y, k);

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
