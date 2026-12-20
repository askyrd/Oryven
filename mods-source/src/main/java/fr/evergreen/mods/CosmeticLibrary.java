package fr.evergreen.mods;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.util.Identifier;

import java.awt.image.BufferedImage;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;

import javax.imageio.ImageIO;

/**
 * La bibliotheque des cosmetiques, pour dessiner ceux des AUTRES joueurs.
 *
 * ------------------------------------------------------------------------
 * Pourquoi cette classe existe
 * ------------------------------------------------------------------------
 *
 * CosmeticTexture sait charger UNE texture, celle qu'on porte soi-meme :
 * le launcher l'ecrit sous `evergreen/capes/active.png` et il n'y a rien a
 * choisir. Pour les autres joueurs, il faut au contraire choisir — chacun
 * porte ce qu'il veut — et le mod n'a qu'un identifiant pour le faire.
 *
 * ------------------------------------------------------------------------
 * Qui decide du chemin, et pourquoi ce n'est pas le relais
 * ------------------------------------------------------------------------
 *
 * Le relais ne transmet QUE des identifiants. C'est le launcher, qui connait
 * le catalogue, qui ecrit `evergreen/catalogue.json` : identifiant ->
 * emplacement + chemin de texture. Ainsi un serveur relais — meme compromis
 * — ne peut pas faire ouvrir au jeu un fichier de son choix : il ne nomme
 * jamais de fichier, il nomme une piece, et une piece que le launcher ne
 * connait pas ne donne simplement rien.
 *
 * Le chemin lu dans l'index est malgre tout revalide ici. L'index est un
 * fichier ordinaire du disque : rien n'empeche de l'editer a la main. Meme
 * regle que pour l'adresse d'API dans EverGreenPresence — on refuse une
 * seconde fois, la ou le fichier s'ouvre vraiment.
 */
public final class CosmeticLibrary {

    /**
     * Une piece du catalogue, telle que le launcher la decrit.
     *
     * `tex` peut etre vide : une aura, une trainee ou un viseur n'ont pas de
     * fichier — le jeu les dessine avec ses propres particules, choisies
     * d'apres le STYLE. C'est pourquoi le style est indexe pour toutes les
     * pieces, et pas seulement pour celles qui ont une texture.
     */
    public static final class Piece {
        public final String id, slot, style, tex;
        Piece(String id, String slot, String style, String tex) {
            this.id = id; this.slot = slot; this.style = style; this.tex = tex;
        }
        public boolean aTexture() {
            return tex != null && !tex.isEmpty();
        }
    }

    private static final Map<String, Piece> index = new HashMap<String, Piece>();

    /* Le nombre de textures distinctes est borne par le catalogue — 116
       aujourd'hui — quel que soit le nombre de joueurs connectes. Ce cache ne
       peut donc pas croitre sans fin, et n'a pas besoin d'etre purge. */
    private static final Map<String, Identifier> chargees = new HashMap<String, Identifier>();

    /* Les capes animees des autres joueurs : leur planche est decoupee une fois. */
    private static final Map<String, AnimationTexture> animees = new HashMap<String, AnimationTexture>();

    /* Chargement hors du fil de rendu : un fil de travail decode (PNG, planches animees), le fil de
       rendu n'envoie a la carte graphique que par petits lots. Un joueur qui apparait avec une cape
       neuve ne fait plus saccader l'image ; sa cape apparait quelques images plus tard. */
    private static final java.util.concurrent.ExecutorService DECODEUR =
        java.util.concurrent.Executors.newSingleThreadExecutor(r -> {
            Thread t = new Thread(r, "Oryven-Textures");
            t.setDaemon(true);
            t.setPriority(Thread.MIN_PRIORITY);
            return t;
        });
    private static final java.util.Set<String> enCours = new java.util.HashSet<String>();
    private static final Map<String, BufferedImage> imagesPretes =
        new java.util.concurrent.ConcurrentHashMap<String, BufferedImage>();
    private static final Map<String, AnimationTexture.Prep> planchesPretes =
        new java.util.concurrent.ConcurrentHashMap<String, AnimationTexture.Prep>();
    private static final java.util.Set<String> echecsDecodage =
        java.util.concurrent.ConcurrentHashMap.newKeySet();
    private static long imageBudget = -1;
    private static int budgetRestant = 0;

    /** Cadres envoyes a la carte graphique par image, tous cosmetiques confondus. */
    private static final int BUDGET_PAR_IMAGE = 6;

    private static boolean lu = false;

    private CosmeticLibrary() {
    }

    /** Relit l'index au prochain acces. */
    public static synchronized void invalidate() {
        index.clear();
        lu = false;
    }

    private static synchronized void charger() {
        if (lu) return;
        lu = true;

        Path base = CosmeticState.cosmeticDir();
        if (base == null) return;

        Path fichier = base.resolve("catalogue.json");
        if (!Files.isReadable(fichier)) {
            /* Absence normale : un launcher anterieur a cette version n'ecrit
               pas cet index. On ne dessine alors rien pour les autres, ce qui
               est exactement le comportement d'avant. */
            return;
        }

        try {
            String brut = new String(Files.readAllBytes(fichier), StandardCharsets.UTF_8);
            JsonObject root = new JsonParser().parse(brut).getAsJsonObject();
            if (!root.has("pieces") || !root.get("pieces").isJsonObject()) return;

            JsonObject pieces = root.getAsJsonObject("pieces");
            /* Gson 2.2.4 — celui que la 1.8.9 embarque — n'a pas keySet() sur
               JsonObject : on passe par entrySet(), comme ModManager. */
            for (Map.Entry<String, com.google.gson.JsonElement> e : pieces.entrySet()) {
                if (!e.getValue().isJsonObject()) continue;
                JsonObject o = e.getValue().getAsJsonObject();
                if (!o.has("slot") || !o.has("style")) continue;

                /* Un chemin refuse n'exclut pas la piece : son style reste
                   utilisable pour les particules. On lui retire seulement sa
                   texture. */
                String tex = o.has("tex") ? o.get("tex").getAsString() : "";
                if (!tex.isEmpty() && !cheminSur(tex)) tex = "";

                index.put(e.getKey(), new Piece(e.getKey(),
                    o.get("slot").getAsString(), o.get("style").getAsString(), tex));
            }

            EverGreenModsEntrypoint.LOGGER.info(
                "Bibliotheque de cosmetiques : " + index.size() + " piece(s).");

        } catch (Exception ex) {
            EverGreenModsEntrypoint.LOGGER.warn(
                "catalogue.json illisible — les cosmetiques des autres joueurs "
                + "ne seront pas dessines.");
        }
    }

    /**
     * Un chemin d'index est-il acceptable ?
     *
     * Exactement deux segments — dossier/fichier.png — et rien d'autre que
     * des caracteres inoffensifs. Un « .. », une barre obliquee inversee ou
     * un chemin absolu feraient sortir du dossier des cosmetiques ; le jeu
     * ouvrirait alors un fichier arbitraire du disque de l'utilisateur.
     */
    /* Publique parce qu un test Java l appelle : voir
       mods-source/tests/CosmeticLibraryTest.java. Elle avait ete passee en
       prive par un balayage qui ne lisait que src/main/java — le garde
       lit desormais aussi les tests, et la voie `npm run test:java` a
       rattrape la bevue en refusant de compiler. */
    public static boolean cheminSur(String tex) {
        if (tex == null) return false;
        if (!tex.matches("[a-z0-9_-]+/[a-z0-9_-]+\\.png")) return false;
        return !tex.contains("..");
    }

    /** La piece portant cet identifiant, ou null. */
    /**
     * Ou se voit une piece, en trois mots.
     *
     * ------------------------------------------------------------------------
     * Ce qu'une carte de boutique ne disait pas
     * ------------------------------------------------------------------------
     *
     * Elle portait un nom, une rarete et un prix. « Empreintes Foudre, rare,
     * 440 OC » ne dit ni ce que ca fait ni ou ca se voit — et c'est
     * precisement la question qu'on se pose avant d'acheter. Le joueur a pose
     * exactement celle-la : « les cosmetiques, rien n'est fait ? », alors que
     * les treize emplacements sont rendus depuis longtemps. Ce qui manquait
     * n'etait pas le rendu, c'etait de le DIRE.
     *
     * Les phrases decrivent ce que le code fait reellement, emplacement par
     * emplacement — pas ce que le nom suggere. Un emplacement inconnu rend
     * une chaine vide plutot qu'une phrase inventee : la carte reprend alors
     * sa mise en page d'avant, ce qui vaut mieux qu'une promesse fausse.
     */
    private static String ouCaSeVoit(String slot) {
        if (slot == null) return "";
        if (slot.equals("cape")) return "dans ton dos";
        if (slot.equals("back")) return "ailes, dans ton dos";
        if (slot.equals("hat")) return "sur ta tete";
        if (slot.equals("head")) return "aureole au-dessus de toi";
        if (slot.equals("nametag")) return "couleur de ton pseudo";
        if (slot.equals("aura")) return "particules autour de toi";
        if (slot.equals("trail")) return "derriere toi en marchant";
        if (slot.equals("footstep")) return "a tes pieds";
        if (slot.equals("pet")) return "en orbite autour de toi";
        if (slot.equals("emote")) return "declenchee a la touche";
        if (slot.equals("kill")) return "a chaque elimination";
        if (slot.equals("crosshair")) return "autour de ton viseur";
        if (slot.equals("animation")) return "spirale le long de toi";
        /* Les fonds de launcher ne se voient jamais en jeu, et le dire ici
           evite qu'on les cherche. */
        if (slot.equals("background")) return "dans le launcher seulement";
        return "";
    }

    /** Ou se voit la piece d'identifiant donne. Vide si on ne sait pas. */
    public static String ouCaSeVoitPour(String id) {
        Piece p = piece(id);
        return p == null ? "" : ouCaSeVoit(p.slot);
    }

    public static Piece piece(String id) {
        if (id == null) return null;
        charger();
        synchronized (CosmeticLibrary.class) {
            return index.get(id);
        }
    }

    /**
     * Texture d'une piece, chargee au besoin. Null s'il n'y en a pas.
     *
     * Appelee depuis le fil de rendu : le resultat est memorise, sans quoi
     * un decodage PNG aurait lieu a chaque image pour chaque joueur visible.
     */
    public static synchronized Identifier texture(String id) {
        Piece p = piece(id);
        if (p == null || !p.aTexture()) return null;

        if (animees.containsKey(p.tex)) return animees.get(p.tex).courant();
        if (chargees.containsKey(p.tex)) return chargees.get(p.tex);

        final String cle = p.tex;
        if (echecsDecodage.contains(cle)) {
            /* On memorise l'echec (null) : sans cela, un fichier absent relancerait une tentative a chaque image. */
            chargees.put(cle, null);
            return null;
        }

        /* Budget d'envoi a la carte graphique, remis a zero a chaque image. */
        final long numero = System.nanoTime() / 8_000_000L;   // fenetre de 8 ms, independante du HUD (F1)
        if (numero != imageBudget) {
            imageBudget = numero;
            budgetRestant = BUDGET_PAR_IMAGE;
        }

        final java.awt.image.BufferedImage prete = imagesPretes.get(cle);
        if (prete != null) {
            if (budgetRestant <= 0) return null;
            budgetRestant--;
            imagesPretes.remove(cle);
            enCours.remove(cle);
            Identifier resultat = null;
            try {
                MinecraftClient client = MinecraftClient.getInstance();
                if (client != null && client.getTextureManager() != null) {
                    Identifier nouvel = new Identifier("evergreen", "biblio/" + cle.replace('/', '_'));
                    client.getTextureManager().loadTexture(nouvel, new NativeImageBackedTexture(prete));
                    resultat = nouvel;
                }
            } catch (Exception e) {
                // Une texture illisible ne doit pas empecher de jouer.
            }
            chargees.put(cle, resultat);
            return resultat;
        }

        final AnimationTexture.Prep planche = planchesPretes.get(cle);
        if (planche != null) {
            if (budgetRestant <= 0) return null;
            AnimationTexture a = null;
            try {
                final int avant = planche.fait;
                a = AnimationTexture.assembler(planche, "biblio/" + cle.replace('/', '_').replace(".png", ""), budgetRestant);
                budgetRestant -= Math.max(1, planche.fait - avant);
            } catch (Exception e) {
                planchesPretes.remove(cle);
                enCours.remove(cle);
                chargees.put(cle, null);
                return null;
            }
            if (a != null) {
                planchesPretes.remove(cle);
                enCours.remove(cle);
                animees.put(cle, a);
                return a.courant();
            }
            return null;
        }

        if (enCours.add(cle)) {
            final Path base = CosmeticState.cosmeticDir();
            DECODEUR.execute(() -> {
                try {
                    if (base == null) { echecsDecodage.add(cle); return; }
                    final Path fichier = base.resolve("textures").resolve(cle);
                    if (!Files.isReadable(fichier)) { echecsDecodage.add(cle); return; }
                    if (AnimationTexture.aUneFiche(fichier)) {
                        final AnimationTexture.Prep pr = AnimationTexture.preparer(fichier);
                        if (pr == null) echecsDecodage.add(cle); else planchesPretes.put(cle, pr);
                    } else {
                        InputStream in = Files.newInputStream(fichier);
                        try {
                            BufferedImage image = ImageIO.read(in);
                            if (image == null) echecsDecodage.add(cle); else imagesPretes.put(cle, image);
                        } finally {
                            try { in.close(); } catch (Exception ignored) { }
                        }
                    }
                } catch (Throwable t) {
                    echecsDecodage.add(cle);
                }
            });
        }
        return null;
    }

    /** Style d'une piece, ou null. C'est lui qui choisit la particule. */
    public static String style(String id) {
        Piece p = piece(id);
        return p == null ? null : p.style;
    }

    /** Nombre de pieces indexees — pour le diagnostic. */
    private static int size() {
        charger();
        synchronized (CosmeticLibrary.class) {
            return index.size();
        }
    }
}
