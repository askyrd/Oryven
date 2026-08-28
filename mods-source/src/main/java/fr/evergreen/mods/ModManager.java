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

    /* titlescreen, tabbadge : identite du launcher, pas un reglage de
       confort — un joueur ne doit pas pouvoir se retrouver sur le menu
       Minecraft nu, ni desactiver le repere EverGreen dans le TAB.
       Collections.unmodifiableSet(new HashSet<>(Arrays.asList(...))), pas
       Set.of(...) : ce dernier est apparu en Java 9, indisponible sous
       --release 8 (voir build.gradle) meme avec un JDK plus recent pour
       compiler. */
    private static final java.util.Set<String> ALWAYS_ON =
        java.util.Collections.unmodifiableSet(new java.util.HashSet<String>(
            java.util.Arrays.asList("titlescreen", "tabbadge")));

    private static final Map<String, Boolean> enabled = new HashMap<String, Boolean>();
    private static boolean loaded = false;
    private static String apiEndpoint = "";

    /* Jeton de presence, depose dans config.json par le launcher.

       L'annonce de presence n'est plus ouverte : le relais exige un jeton
       lie a une identite deja prouvee chez Mojang. Le mod n'a pas le jeton
       Minecraft du joueur sous la main — c'etait la raison pour laquelle la
       route etait restee ouverte — mais il n'en a pas besoin : le launcher,
       lui, est authentifie, et lui transmet ce jeton-ci par le seul canal
       qui existe entre eux, config.json.

       Ce jeton ne permet que d'annoncer une presence. Le jeton Minecraft,
       qui donne acces au compte entier, n'est jamais ecrit dans un
       fichier. */
    private static String presenceToken = "";

    /* Pseudo du compte connecte, tel que le launcher l'a ecrit.

       Pourquoi ne pas le demander a Minecraft : sur un ECRAN DE MENU, il
       n'y a pas de joueur — client.player est nul, et c'est par lui que le
       reste du projet obtient le pseudo (voir EverGreenPresence). La
       session du client l'expose bien, mais par une API dont la forme n'est
       pas confirmee pour la 1.8.9, et ce projet ne compile pas contre les
       vraies classes de Minecraft.

       Le launcher, lui, connait ce pseudo — c'est meme lui qui le donne au
       jeu au lancement. Le relire ici s'appuie sur du deja verifie plutot
       que d'ajouter un point d'API devine. */
    private static String pseudo = "";

    /* Serveurs declares dans le launcher, dans l'ordre ou le joueur les a
       ranges. Lus dans le MEME config.json que les mods : c'est le fichier
       du launcher, et « servers » y est deja ecrit par l'onglet Serveurs
       (voir renderServers() dans renderer/app.js). Aucun nouveau canal a
       inventer, et surtout aucune seconde liste a tenir a jour — celle du
       launcher et celle du jeu sont litteralement la meme. */
    private static final java.util.List<String> servers = new java.util.ArrayList<String>();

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

            /* La liste de serveurs. Absente ou malformee, on repart d'une
               liste vide : l'ecran multijoueur affiche alors son message
               « aucun serveur », ce qui est exact et lisible. Une entree
               abimee au milieu d'une liste saine ne doit pas emporter les
               autres — d'ou le try par element. */
            servers.clear();
            if (root.has("servers") && root.get("servers").isJsonArray()) {
                com.google.gson.JsonArray arr = root.getAsJsonArray("servers");
                for (int i = 0; i < arr.size(); i++) {
                    try {
                        String addr = arr.get(i).getAsString();
                        if (addr != null) {
                            addr = addr.trim();
                            // Meme plafond que parseServerAddress cote launcher
                            // (core/ServerAddress.js) : au-dela, ce n'est pas
                            // une adresse mais une chaine egaree.
                            if (addr.length() > 0 && addr.length() <= 260 && !servers.contains(addr)) {
                                servers.add(addr);
                            }
                        }
                    } catch (RuntimeException ignored) {
                        EverGreenModsEntrypoint.LOGGER.warn(
                            "Entree de serveur illisible a l'index " + i + " — ignoree.");
                    }
                }
            }

            /* account.name : le launcher ecrit l'objet `account` avec le
               profil Microsoft ou hors-ligne retenu. */
            pseudo = "";
            if (root.has("account") && root.get("account").isJsonObject()) {
                JsonObject compte = root.getAsJsonObject("account");
                if (compte.has("name")) {
                    try {
                        pseudo = compte.get("name").getAsString();
                    } catch (Exception e) {
                        pseudo = "";
                    }
                }
            }

            if (root.has("presenceToken")) {
                try {
                    presenceToken = root.get("presenceToken").getAsString();
                } catch (Exception e) {
                    presenceToken = "";
                }
            } else {
                presenceToken = "";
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

    /** Pseudo du compte connecte, ou chaine vide si le launcher n'en a pas ecrit. */
    public static String pseudo() {
        return pseudo;
    }

    /** Jeton de presence, ou chaine vide si le launcher n'en a pas depose. */
    public static String presenceToken() {
        return presenceToken;
    }

    /**
     * Serveurs declares dans le launcher.
     *
     * Copie defensive : l'ecran multijoueur itere dessus pendant le rendu,
     * et une relecture de configuration au meme instant remplacerait la
     * liste sous ses pieds.
     */
    public static java.util.List<String> servers() {
        return new java.util.ArrayList<String>(servers);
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
     * Mods portes en 1.8.9.
     *
     * Un seul mod reste en dehors de cette liste, et de UNAVAILABLE cote
     * launcher (renderer/app.js) — pas un portage incomplet, une
     * fonctionnalite absente de cette version du jeu :
     *  - hitdelay : le cooldown d'attaque qu'il affiche est une addition de
     *    la 1.9 (Combat Update). En 1.8.9 tous les coups portent des degats
     *    pleins quel que soit le rythme : il n'existe aucune valeur a
     *    afficher, rien a porter.
     *
     * bossbar est porte en version REDUITE : une seule ligne, sans couleur
     * de barre. Le systeme generique multi-barres colorees est bien une
     * addition de la 1.9, mais la 1.8.9 affiche une barre pour le Dragon et
     * le Wither — de quoi tirer un nom et un pourcentage. Voir l'en-tete de
     * BossBarMod pour ce qui est perdu et pourquoi il lit l'entite plutot
     * que la structure de barre du jeu.
     *
     * Tout le reste a ete porte, avec un niveau de confiance tres inegal
     * selon les fichiers — voir AUDIT.md, section « Portage des mods
     * restants », pour le detail complet :
     *  - tooltip, chat, tabbadge, cosmeticcape : ItemTooltipCallback et les
     *    evenements Fabric equivalents n'ont pas de module republie pour
     *    cette version, donc mixin plutot qu'evenement — mais la cible
     *    exacte (nom de methode, forme du retour) n'a jamais ete confrontee
     *    a un vrai build depuis cet environnement. Chacun de ces mixins
     *    passe require = 0 sur son injecteur : une cible manquee desactive
     *    silencieusement CE mixin plutot que d'empecher tout le mod de se
     *    charger.
     *  - tabbadge s'appuie en plus sur EverGreenPresence, reecrite avec
     *    java.net.HttpURLConnection (java.net.http.HttpClient, utilise par
     *    la 1.21, est absent du JDK 8 qu'impose --release 8). Le canal
     *    reseau maison EverGreenNetworking (diffusion du plugin, pure
     *    optimisation) n'est pas porte : la voie de repli qu'il optimisait
     *    — l'interrogation directe de l'API — est la seule voie desormais,
     *    et elle suffit a la fonction.
     *  - nametag, cosmeticfx, cosmetickill, cosmeticcrosshair : aucun
     *    mixin, aucun reseau — seulement des methodes d'entite et de
     *    particules deja stables en 1.8.9. Confiance nettement plus haute
     *    que les precedents.
     *  - autotext : plus de KeyBindingHelper (fabric-key-binding-api-v1,
     *    documente plus haut dans build.gradle comme inutilisable pour
     *    cette version) — huit touches fixes du pave numerique, lues
     *    directement comme le reste du projet (voir FreelookMod, ZoomMod),
     *    non rebindables depuis les options du jeu.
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
        reg("bossbar",      BossBarMod::new);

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
        reg("tooltip",      ItemTooltipMod::new);
        reg("chat",         ChatMod::new);
        reg("tabbadge",     TabBadgeMod::new);
        reg("nametag",      NametagMod::new);

        /* --- Cosmetiques --- */
        reg("cosmeticcape",      CosmeticCapeMod::new);
        reg("cosmeticfx",        CosmeticParticlesMod::new);
        reg("cosmeticcrosshair", CosmeticCrosshairMod::new);
        reg("cosmetickill",      CosmeticKillEffectMod::new);

        /* --- Divers --- */
        reg("screenshot",   ScreenshotUploaderMod::new);
        reg("replay",       ReplayModMod::new);
        reg("autotext",     AutoTextMod::new);

        /* --- Ecran-titre --- */
        reg("titlescreen",  TitleScreenMod::new);
    }
}
