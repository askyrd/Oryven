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
 * Ce fichier decrit ce que porte LE JOUEUR LOCAL, et lui seul. Il reste la
 * source de verite pour son propre rendu : elle est immediate, et ne depend
 * d'aucun reseau.
 *
 * Ce que portent les AUTRES joueurs ne vient pas d'ici mais du canal de
 * presence (EverGreenPresence), qui n'en transmet que des identifiants.
 *
 * Ce paragraphe disait le contraire — « rien n'est transmis aux autres
 * joueurs », « un autre utilisateur d'EverGreen ne verra rien ». La 1.8.9
 * l'a corrige en cablant le canal ; cet arbre a garde la phrase, et elle y
 * restait vraie par accident, puisque le cablage manquait. Le texte et le
 * code se sont donc confirmes l'un l'autre, tous les deux en retard.
 */
public final class CosmeticState {

    /** Emplacement -> informations de la piece equipee.
     *
     *  Une carte IMMUABLE, remplacee d'un bloc par load(). C'etait une seule
     *  HashMap videe puis remplie sur place : le rendu des cosmetiques et le
     *  fil de presence la lisaient pendant ce temps, et voyaient une carte
     *  vide (clignotement) ou levaient une ConcurrentModificationException.
     *  Le champ volatile publie la nouvelle carte entiere, ou pas du tout. */
    private static volatile Map<String, Piece> equipped = java.util.Collections.emptyMap();

    private static volatile boolean loaded = false;
    private static volatile int notRenderedCount = 0;
    private static volatile int coins = 0;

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
        /* On compose a part, et l'on publie a la fin, quoi qu'il arrive. */
        final Map<String, Piece> neuf = new HashMap<>();
        try {
            charger(neuf);
        } finally {
            equipped = java.util.Collections.unmodifiableMap(neuf);
            loaded = true;
        }
    }

    private static void charger(Map<String, Piece> equipped) {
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
     * La 1.8.9 l'employait pour sa carte « COLLECTION », en bas a droite
     * du menu, retiree depuis (06/12/2026). Cet arbre n'a jamais eu cette
     * carte : les deux panneaux de droite ont ete retires de sa mise en page
     * (voir drawIdentite dans EverGreenScreen), et plus rien n'appelait la
     * methode. Elle est donc retiree plutot que gardee « au cas ou ». Le
     * menu n'affiche plus ce nombre dans aucune des deux versions.
     */

    /** Solde d'Ory Coins au dernier lancement. Indicatif seulement. */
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

    /**
     * Les identifiants de ce que porte le joueur, pour l'annonce de presence.
     *
     * Des IDENTIFIANTS et rien d'autre : le relais les resout dans SON
     * catalogue et verifie qu'ils sont possedes. Lui envoyer le style ou un
     * chemin de texture ne servirait a rien, et donnerait a un client modifie
     * de quoi faire pointer les autres clients vers un fichier de son choix.
     */
    public static java.util.List<String> equippedIds() {
        if (!loaded) load();
        final Map<String, Piece> instantane = equipped;
        java.util.List<String> ids = new java.util.ArrayList<>(instantane.size());
        for (Piece p : instantane.values()) {
            if (p != null && p.id() != null && !p.id().isEmpty()) ids.add(p.id());
        }
        return ids;
    }

}
