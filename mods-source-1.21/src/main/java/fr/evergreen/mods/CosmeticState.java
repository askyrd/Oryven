package fr.evergreen.mods;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.minecraft.client.MinecraftClient;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;

/**
 * Cosmetiques equipes, tels que le launcher les a ecrits.
 *
 * ------------------------------------------------------------------------
 * D'ou vient l'information
 * ------------------------------------------------------------------------
 *
 * Le launcher ecrit `<dossier de jeu>/evergreen/equipped.json` juste avant
 * de lancer la partie. Ce fichier est distinct de `config.json` : celui-ci
 * contient le compte et le jeton de session, qu'il n'y a aucune raison de
 * donner a lire au jeu.
 *
 * Le chemin est deduit du dossier d'execution de Minecraft plutot que
 * reconstruit a partir du systeme. Le launcher permet de choisir un dossier
 * de jeu quelconque : le deviner echouerait des que l'utilisateur en change.
 *
 * ------------------------------------------------------------------------
 * Portee
 * ------------------------------------------------------------------------
 *
 * Ces cosmetiques ne sont visibles que par le joueur lui-meme. Rien n'est
 * transmis au serveur ni aux autres joueurs : le rendu se fait entierement
 * cote client, sur la base d'un fichier local. Un autre joueur, meme
 * utilisateur d'EverGreen, ne verra rien.
 *
 * C'est une limite du fonctionnement local, pas un reglage : faire voir une
 * cape aux autres demanderait que le serveur relaie l'information, donc un
 * plugin et un protocole — ce que fait le badge TAB, mais pour une donnee
 * autrement plus lourde qu'un identifiant.
 */
public final class CosmeticState {

    /** Emplacement -> informations de la piece equipee. */
    private static final Map<String, Piece> equipped = new HashMap<>();

    private static boolean loaded = false;
    private static int notRenderedCount = 0;
    private static int coins = 0;

    private CosmeticState() {
    }

    /** Une piece equipee. */
    public record Piece(String id, String style, String name, int colourA, int colourB) {
    }

    /* ------------------------------------------------------------------ */

    /** Dossier ecrit par le launcher, a cote des sauvegardes du jeu. */
    /** Le dossier evergreen/ du jeu. Public : CosmeticTexture en a besoin
     *  pour toutes les textures, pas seulement la cape. */
    public static Path baseDir() {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.runDirectory == null) return null;
        return client.runDirectory.toPath().resolve("evergreen");
    }

    public static Path capeTexturePath() {
        Path base = baseDir();
        return base == null ? null : base.resolve("capes").resolve("active.png");
    }

    /* ------------------------------------------------------------------ */

    public static void load() {
        loaded = true;
        equipped.clear();
        notRenderedCount = 0;

        Path base = baseDir();
        if (base == null) {
            EverGreenModsEntrypoint.LOGGER.warn(
                "Dossier de jeu inconnu — cosmetiques non charges.");
            return;
        }

        Path file = base.resolve("equipped.json");
        if (!Files.isReadable(file)) {
            // Cas normal : le joueur n'a rien equipe, ou lance le jeu sans
            // passer par le launcher.
            EverGreenModsEntrypoint.LOGGER.info(
                "Aucun cosmetique equipe ({} absent).", file);
            return;
        }

        try {
            String raw = Files.readString(file, StandardCharsets.UTF_8);
            JsonObject root = JsonParser.parseString(raw).getAsJsonObject();

            if (root.has("notRendered") && root.get("notRendered").isJsonArray()) {
                notRenderedCount = root.getAsJsonArray("notRendered").size();
            }

            // Le solde est affiche a titre indicatif dans le menu en jeu ;
            // il n'y est pas modifiable, la boutique vivant dans le launcher.
            if (root.has("coins")) {
                try {
                    coins = root.get("coins").getAsInt();
                } catch (RuntimeException ignored) {
                    coins = 0;
                }
            }

            if (!root.has("slots") || !root.get("slots").isJsonObject()) {
                EverGreenModsEntrypoint.LOGGER.warn("Fichier de cosmetiques sans bloc 'slots'.");
                return;
            }

            JsonObject slots = root.getAsJsonObject("slots");
            for (String slot : slots.keySet()) {
                try {
                    JsonObject o = slots.getAsJsonObject(slot);
                    equipped.put(slot, new Piece(
                        str(o, "id"), str(o, "style"), str(o, "name"),
                        colour(o, 0), colour(o, 1)));
                } catch (RuntimeException e) {
                    // Une entree abimee ne doit pas empecher les autres de
                    // se charger.
                    EverGreenModsEntrypoint.LOGGER.warn(
                        "Cosmetique illisible pour l'emplacement '{}'.", slot);
                }
            }

            EverGreenModsEntrypoint.LOGGER.info(
                "Cosmetiques charges : {} rendu(s), {} non rendu(s) en jeu.",
                equipped.size(), notRenderedCount);

        } catch (Exception e) {
            EverGreenModsEntrypoint.LOGGER.error(
                "Cosmetiques illisibles — la partie continue sans.", e);
        }
    }

    private static String str(JsonObject o, String key) {
        return o.has(key) ? o.get(key).getAsString() : "";
    }

    /**
     * Lit une couleur du tableau `colors`, au format « #RRGGBB ».
     *
     * Renvoie du blanc si la valeur manque : une couleur absente donnerait
     * sinon du noir, indistinguable d'une particule sans couleur.
     */
    private static int colour(JsonObject o, int index) {
        try {
            String hex = o.getAsJsonArray("colors").get(index).getAsString();
            return Integer.parseInt(hex.replace("#", ""), 16);
        } catch (RuntimeException e) {
            return 0xFFFFFF;
        }
    }

    /* ------------------------------------------------------------------ */

    public static Piece get(String slot) {
        if (!loaded) load();
        return equipped.get(slot);
    }

    public static boolean has(String slot) {
        return get(slot) != null;
    }

    /* Pas de `count()` dans cet arbre, et c'est un constat, pas un oubli.
     *
     * La 1.8.9 l'emploie pour sa carte « COLLECTION », en bas a droite du
     * menu. Cet arbre n'a pas cette carte : les deux panneaux de droite ont
     * ete retires de sa mise en page (voir drawIdentite dans
     * EverGreenScreen), et plus rien n'appelait la methode.
     *
     * Elle est donc retiree plutot que gardee « au cas ou ». Reste une
     * question de mise en page, qui n'appartient pas au code : le joueur en
     * 1.21 ne voit nulle part combien de pieces il possede, la ou la 1.8.9
     * le lui dit sur le menu. C'est consigne dans AUDIT.md.
     */

    /** Solde d'Ever Coins au dernier lancement. Indicatif seulement. */
    public static int coins() {
        if (!loaded) load();
        return coins;
    }

    /** Nombre de pieces equipees dont le rendu en jeu n'existe pas. */
    /**
     * Les emplacements equipes, avec leur piece.
     *
     * L'ecran des cosmetiques en jeu en a besoin pour LISTER ce que le
     * joueur porte. Une copie, pas la carte elle-meme : l'ecran ne doit
     * pas pouvoir modifier l'etat en le parcourant.
     */
    public static java.util.Map<String, Piece> equipes() {
        if (!loaded) load();
        return new java.util.LinkedHashMap<>(equipped);
    }

}
