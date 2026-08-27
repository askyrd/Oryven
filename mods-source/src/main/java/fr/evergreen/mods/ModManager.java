package fr.evergreen.mods;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import fr.evergreen.mods.mods.*;

import java.io.IOException;
import java.io.InputStreamReader;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.function.Supplier;

/**
 * Lit la configuration ecrite par le launcher et active les mods demandes.
 *
 * Identique a la version 1.21 : ce fichier ne touche a aucune API de
 * Minecraft (juste java.nio et Gson), donc rien n'avait besoin de changer
 * pour la 1.8.9. Seule registerAll() est reduite a ce qui a ete porte.
 */
public final class ModManager {

    /* titlescreen : identite du launcher, pas un reglage de confort — un
       joueur ne doit pas pouvoir se retrouver sur le menu Minecraft nu.
       Collections.singleton(...), pas Set.of(...) : ce dernier est apparu
       en Java 9, indisponible sous --release 8 (voir build.gradle) meme
       avec un JDK plus recent pour compiler. */
    private static final java.util.Set<String> ALWAYS_ON =
        java.util.Collections.singleton("titlescreen");

    private static final Map<String, Boolean> enabled = new HashMap<String, Boolean>();
    private static boolean loaded = false;
    private static String apiEndpoint = "";

    private ModManager() {
    }

    /* ------------------------------------------------------------------ */
    /* Configuration                                                       */
    /* ------------------------------------------------------------------ */

    private static Path configPath() {
        String os = System.getProperty("os.name", "").toLowerCase(Locale.ROOT);
        String home = System.getProperty("user.home", ".");

        if (os.contains("win")) {
            String appData = System.getenv("APPDATA");
            if (appData != null && appData.trim().length() > 0) {
                return Paths.get(appData, "EverGreenClient", "config.json");
            }
            return Paths.get(home, "AppData", "Roaming", "EverGreenClient", "config.json");
        }
        if (os.contains("mac") || os.contains("darwin")) {
            return Paths.get(home, "Library", "Application Support",
                           "EverGreenClient", "config.json");
        }
        String xdg = System.getenv("XDG_CONFIG_HOME");
        if (xdg != null && xdg.trim().length() > 0) {
            return Paths.get(xdg, "EverGreenClient", "config.json");
        }
        return Paths.get(home, ".config", "EverGreenClient", "config.json");
    }

    public static void loadConfig() {
        loaded = true;
        Path path = configPath();

        if (!Files.isReadable(path)) {
            EverGreenModsEntrypoint.LOGGER.info(
                "Aucune configuration a " + path + " — les mods restent eteints.");
            return;
        }

        try {
            String raw = new String(Files.readAllBytes(path), StandardCharsets.UTF_8);
            // Gson 2.2.4 (celui que la 1.8.9 embarque) n'a ni le parseString
            // statique ni keySet() sur JsonObject : tous deux ajoutes bien
            // plus tard. Formes d'origine, disponibles depuis toujours.
            JsonObject root = new JsonParser().parse(raw).getAsJsonObject();

            if (!root.has("mods") || !root.get("mods").isJsonObject()) {
                EverGreenModsEntrypoint.LOGGER.warn(
                    "Configuration sans bloc 'mods' — les mods restent eteints.");
                return;
            }

            JsonObject mods = root.getAsJsonObject("mods");
            for (Map.Entry<String, com.google.gson.JsonElement> entry : mods.entrySet()) {
                String key = entry.getKey();
                try {
                    enabled.put(key, entry.getValue().getAsBoolean());
                } catch (RuntimeException ignored) {
                    EverGreenModsEntrypoint.LOGGER.warn(
                        "Valeur non booleenne pour le mod '" + key + "' — entree ignoree.");
                }
            }

            if (root.has("apiEndpoint")) {
                try {
                    apiEndpoint = root.get("apiEndpoint").getAsString();
                } catch (RuntimeException ignored) {
                    apiEndpoint = "";
                }
            }

            long active = 0;
            for (Boolean v : enabled.values()) if (v) active++;
            EverGreenModsEntrypoint.LOGGER.info(
                "Configuration lue : " + enabled.size() + " mods declares, " + active + " actifs.");

        } catch (Exception e) {
            EverGreenModsEntrypoint.LOGGER.error(
                "Configuration illisible a " + path + " — les mods restent eteints.", e);
        }
    }

    public static String apiEndpoint() {
        return apiEndpoint;
    }

    public static boolean isModEnabled(String modId) {
        if (ALWAYS_ON.contains(modId)) return true;

        if (!loaded) {
            EverGreenModsEntrypoint.LOGGER.warn(
                "isModEnabled('" + modId + "') appele avant loadConfig().");
        }
        Boolean v = enabled.get(modId);
        return v != null && v;
    }

    public static boolean isAlwaysOn(String modId) {
        return ALWAYS_ON.contains(modId);
    }

    /* ------------------------------------------------------------------ */
    /* Enregistrement                                                      */
    /* ------------------------------------------------------------------ */

    private static void reg(String id, Supplier<HudMod> factory) {
        if (!isModEnabled(id)) return;
        try {
            HudMod mod = factory.get();
            mod.registerKeys();
            if (!id.equals(mod.getModId())) {
                EverGreenModsEntrypoint.LOGGER.error(
                    "Incoherence : enregistre sous '" + id + "' mais getModId() renvoie '"
                    + mod.getModId() + "'.");
            }
            mod.register();
        } catch (Exception e) {
            EverGreenModsEntrypoint.LOGGER.error("Mod '" + id + "' non charge.", e);
        }
    }

    /**
     * Mods portes en 1.8.9 pour cette premiere passe.
     *
     * Restent a porter, dans une passe separee, les mods qui touchent a des
     * sous-systemes sans equivalent direct en 1.8.9 :
     *  - tooltip : ItemTooltipCallback n'a pas de module republie par
     *    LegacyFabric pour cette version ;
     *  - chat, bossbar, tabbadge, nametag : mixins sur ChatHud/BossBarHud/
     *    PlayerListHud, plus le canal reseau maison (EverGreenNetworking,
     *    EverGreenPresence) a reecrire sur les paquets bruts de 1.8.9 ;
     *  - cosmeticcape, cosmeticfx, cosmeticcrosshair, cosmetickill : la
     *    cape et les textures cosmetiques reposent sur NativeImage /
     *    SkinTextures, absents avant le passage aux textures modernes ;
     *  - autotext : portable, ecarte seulement faute de temps dans cette
     *    passe (8 raccourcis a reecrire) ;
     *  - hitdelay : le cooldown d'attaque qu'il affiche n'existe pas avant
     *    la 1.9 — rien a porter, le mod n'a pas de sens en 1.8.9.
     *
     * titlescreen a ete porte separement : ScreenEvents n'existe en effet
     * pas ici, mais le remplacement d'ecran n'en a pas besoin — il observe
     * l'ecran courant a chaque battement HudRenderer.tickHud() (voir
     * TitleScreenSwapper) plutot que de s'accrocher a un evenement d'API
     * absent pour cette version.
     */
    public static void registerAll() {
        /* --- Reperes et mesures --- */
        reg("fps",          FpsCounterMod::new);
        reg("ping",         PingDisplayMod::new);
        reg("coords",       CoordinatesMod::new);
        reg("coordshud",    CoordinatesHudMod::new);
        reg("clock",        ClockMod::new);
        reg("playtime",     PlaytimeMod::new);
        reg("memory",       MemoryMod::new);
        reg("lightlevel",   LightLevelMod::new);
        reg("directionhud", DirectionHudMod::new);
        reg("waypoints",    WaypointsMod::new);

        /* --- Affrontement --- */
        reg("combo",        ComboCounterMod::new);
        reg("cps",          CpsCounterMod::new);
        reg("reach",        ReachDisplayMod::new);
        reg("keystrokes",   KeystrokesMod::new);
        reg("crosshair",    CrosshairMod::new);
        reg("potionfx",     PotionEffectsMod::new);
        reg("armorstatus",  ArmorStatusMod::new);
        reg("itemcounter",  ItemCounterMod::new);
        reg("hitcolor",     HitColorMod::new);
        reg("damagetint",   DamageTintMod::new);

        /* --- Confort de jeu --- */
        reg("togglesprint", ToggleSprintMod::new);
        reg("togglesneak",  ToggleSneakMod::new);
        reg("freelook",     FreelookMod::new);
        reg("zoom",         ZoomMod::new);
        reg("motionblur",   MotionBlurMod::new);

        /* --- Interface --- */
        reg("invhud",       InventoryHudMod::new);
        reg("potionhud",    PotionHudMod::new);
        reg("scoreboard",   ScoreboardMod::new);
        reg("itemphysics",  ItemPhysicsMod::new);
        reg("tabeditor",    TabEditorMod::new);

        /* --- Divers --- */
        reg("screenshot",   ScreenshotUploaderMod::new);
        reg("replay",       ReplayModMod::new);

        /* --- Ecran-titre --- */
        reg("titlescreen",  TitleScreenMod::new);
    }
}
