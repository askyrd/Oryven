package fr.evergreen.mods;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.minecraft.client.MinecraftClient;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Collections;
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
 * presence (EverGreenPresence), qui n'en transmet que des identifiants —
 * CosmeticLibrary les traduit en textures. Cela demandait un relais, pas un
 * plugin de serveur : le rendu reste entierement cote client, et fonctionne
 * donc sur n'importe quel serveur, entre porteurs d'EverGreen.
 */
public final class CosmeticState {

    /**
     * Emplacement -> informations de la piece equipee.
     *
     * load() tourne aussi sur le fil de presence (equippedIds()) pendant que
     * le rendu lit get()/has(). Vider puis remplir une HashMap partagee
     * faisait clignoter les cosmetiques, voire lever une
     * ConcurrentModificationException : load() construit donc une table
     * neuve, et la publie d'un bloc, immuable, par ce champ volatile.
     */
    private static volatile Map<String, Piece> equipped = Collections.emptyMap();

    private static volatile boolean loaded = false;
    private static volatile int notRenderedCount = 0;
    private static volatile int coins = 0;

    private CosmeticState() {
    }

    /** Une piece equipee. */
    public static final class Piece {
        public final String id, style, name;
        public final int colourA, colourB;

        Piece(String id, String style, String name, int colourA, int colourB) {
            this.id = id;
            this.style = style;
            this.name = name;
            this.colourA = colourA;
            this.colourB = colourB;
        }
    }

    /* ------------------------------------------------------------------ */

    /** Dossier ecrit par le launcher, a cote des sauvegardes du jeu. */
    private static Path baseDir() {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.runDirectory == null) return null;
        return client.runDirectory.toPath().resolve("evergreen");
    }

    /**
     * Dossier ou le launcher depose les textures des cosmetiques.
     *
     * Expose pour CosmeticTexture, qui charge cape et ailes de la meme
     * facon : lui faire rededuire ce chemin le ferait diverger de celui-ci
     * a la premiere retouche.
     */
    public static Path cosmeticDir() {
        return baseDir();
    }

    /* ------------------------------------------------------------------ */

    public static synchronized void load() {
        Map<String, Piece> next = new HashMap<String, Piece>();
        try {
            lire(next);
        } finally {
            // Publication d'un bloc : un lecteur voit l'ancienne table ou la
            // nouvelle, jamais une table a moitie videe.
            equipped = Collections.unmodifiableMap(next);
            loaded = true;
        }
    }

    private static void lire(Map<String, Piece> equipped) {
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
                "Aucun cosmetique equipe (" + file + " absent).");
            return;
        }

        try {
            String raw = new String(Files.readAllBytes(file), StandardCharsets.UTF_8);
            // Gson 2.2.4 (celui que la 1.8.9 embarque) n'a ni le parseString
            // statique ni keySet() sur JsonObject : tous deux ajoutes bien
            // plus tard. Formes d'origine, disponibles depuis toujours —
            // memes formes que ModManager.loadConfig().
            JsonObject root = new JsonParser().parse(raw).getAsJsonObject();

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
            for (Map.Entry<String, com.google.gson.JsonElement> entry : slots.entrySet()) {
                String slot = entry.getKey();
                try {
                    JsonObject o = slots.getAsJsonObject(slot);
                    equipped.put(slot, new Piece(
                        str(o, "id"), str(o, "style"), str(o, "name"),
                        colour(o, 0), colour(o, 1)));
                } catch (RuntimeException e) {
                    // Une entree abimee ne doit pas empecher les autres de
                    // se charger.
                    EverGreenModsEntrypoint.LOGGER.warn(
                        "Cosmetique illisible pour l'emplacement '" + slot + "'.");
                }
            }

            EverGreenModsEntrypoint.LOGGER.info(
                "Cosmetiques charges : " + equipped.size() + " rendu(s), "
                + notRenderedCount + " non rendu(s) en jeu.");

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

    /**
     * Identifiants des pieces equipees, pour les annoncer au relais.
     *
     * On n'envoie QUE des identifiants : le relais les resout dans son propre
     * catalogue et verifie qu'ils sont possedes. Lui transmettre le style ou
     * le chemin de texture ne servirait a rien — il les connait — et
     * donnerait a un client modifie de quoi mentir.
     */
    public static java.util.List<String> equippedIds() {
        load();
        java.util.List<String> ids = new java.util.ArrayList<String>();
        for (Piece p : equipped.values()) { // instantane immuable
            if (p != null && p.id != null) ids.add(p.id);
        }
        return ids;
    }

    /** Solde d'Ory Coins au dernier lancement. Indicatif seulement. */
    public static int coins() {
        if (!loaded) load();
        return coins;
    }

}
