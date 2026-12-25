package fr.evergreen.mods;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import fr.evergreen.mods.mods.*;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.HashMap;
import java.util.List;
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
       tabbadge (le losange du TAB) en est sorti en 1.27 : le badge Oryven
       ne s'affiche plus nulle part en jeu, et le mod a ete retire.
       Collections.unmodifiableSet(new HashSet<>(Arrays.asList(...))), pas
       Set.of(...) : ce dernier est apparu en Java 9, indisponible sous
       --release 8 (voir build.gradle) meme avec un JDK plus recent pour
       compiler. */
    private static final java.util.Set<String> ALWAYS_ON =
        java.util.Collections.unmodifiableSet(new java.util.HashSet<String>(
            java.util.Arrays.asList("titlescreen")));

    /* Mods sans effet reel. Ils restent visibles — un joueur qui cherche
       « pourquoi Replay ne fait rien » doit trouver la reponse, pas une
       absence — mais ne sont plus activables, ici comme dans le launcher
       (voir UNAVAILABLE dans renderer/app.js, qui porte le detail de la
       verification de chacun).

       Un mod qu'on peut allumer et qui ne fait rien est pire qu'un mod
       absent : le joueur l'active, ne voit rien, et cherche ce qu'il a mal
       regle. */
    /* La RAISON voyage avec la liste.
     *
     * L'arbre 1.21 porte ces deux commentaires depuis toujours ; ici la liste
     * etait nue. Un identifiant seul ne dit pas si le mod est inerte parce
     * qu'il reste a ecrire, parce que l'API manque sur cette version, ou
     * parce qu'on a renonce — et c'est la premiere question qu'on se pose en
     * relisant. Sans la reponse, on finit par retirer de la liste un mod qui
     * ne marche pas, ou par y laisser un mod qui marche. */
    private static final java.util.Set<String> INDISPONIBLES =
        java.util.Collections.unmodifiableSet(new java.util.HashSet<String>(
            java.util.Arrays.asList(
                "replay"       // chronometre sans enregistrement
            )));

    private static final Map<String, Boolean> enabled = new HashMap<String, Boolean>();
    private static boolean loaded = false;
    private static String apiEndpoint = "";

    /* Identifiants de tous les mods portes, dans l'ordre d'enregistrement.
     *
     * `enabled` ne suffit pas a dresser la liste : il ne contient que ce que
     * le launcher a ecrit dans config.json. Un mod jamais touche dans les
     * options n'y figure pas, et l'ecran de reglages en jeu ne l'afficherait
     * donc jamais — precisement celui que le joueur cherche a decouvrir.
     *
     * LinkedHashSet et non HashSet : l'ordre d'enregistrement est celui des
     * sections de registerAll (reperes, combat, rendu...), et c'est le seul
     * regroupement sense qu'on ait. Un ordre de hachage melangerait tout. */
    private static final java.util.Set<String> connus =
        new java.util.LinkedHashSet<String>();

    /* Adresse et jeton de l'API LOCALE du launcher, pour les reglages faits
     * en jeu.
     *
     * Distincts d'apiEndpoint a dessein : celui-la pointe par defaut vers le
     * relais partage, seule facon de voir le badge des AUTRES joueurs. Un
     * reglage, lui, ne concerne que le launcher de cette machine — l'envoyer
     * au relais n'aurait aucun sens, et lui confier le jeton local encore
     * moins. */
    private static String localApi = "";
    private static String localToken = "";

    /* Noms lisibles, ecrits par le launcher dans config.json.
     *
     * Le catalogue est tenu a un SEUL endroit (core/mod-catalog.json, cote
     * launcher) et transmis ici. En tenir une seconde copie en Java aurait
     * derive sans que rien ne le signale — deux noms pour le meme mod, ou un
     * mod absent d'un seul cote.
     *
     * Absent, l'ecran retombe sur l'identifiant : « fps » plutot que rien.
     * Moins joli, jamais vide. */
    /* Ou le joueur a pose chaque information du HUD, s il l a deplacee.
       Vide pour un mod jamais bouge : il garde alors la position choisie a
       l ecriture du mod, qui reste un defaut raisonnable. */
    private static final Map<String, int[]> positionsHud =
        new java.util.HashMap<String, int[]>();

    /* Et la couleur choisie, quand il y en a une. Carte distincte : une
       case vide dans un tableau d entiers ne sait pas dire « aucune »,
       la ou l absence de clef le dit. */

    /* L echelle du HUD EverGreen, en POURCENTS, independante de celle du
       jeu. Le HUD suivait l echelle d interface de Minecraft sans rien y
       ajouter : sur un grand ecran en echelle 3 ou 4, les compteurs
       devenaient enormes et mangeaient le chat. Baisser l echelle du JEU
       aurait rapetisse aussi le chat, le tableau des scores et la barre
       d objets — tout ce que le joueur n a pas demande a changer.

       Soixante-dix par defaut : visiblement plus petit que vanilla des
       le premier lancement, sans rien avoir a regler. */
    /* Borne des coordonnees d'un bloc de HUD.
     *
     * Huit mille cent quatre-vingt-douze : au-dela, la position ne decrit
     * plus un ecran mais une erreur — une valeur arrivee d'un config.json
     * corrompu, ou d'un editeur qui a perdu son repere. On borne plutot que
     * de refuser, pour qu'un bloc egare revienne a l'ecran au lieu de
     * disparaitre.
     *
     * Le MEME nombre borne la route /v1/settings/hud cote launcher, sous le
     * nom HUD_MAX dans main.js. Il etait ici un litteral nu, repete trois
     * fois : trois endroits a changer ensemble, et rien pour le dire. Le test
     * bornes-communes tient les deux cotes. */
    public static final int HUD_MAX = 8192;

    public static final int ECHELLE_MIN = 50;
    public static final int ECHELLE_MAX = 150;
    private static int echelleHud = 70;

    /* Concurrente : les envois au launcher partent du fil des reglages
       (Fond.enFile) et y relisent la teinte, pendant que le rendu peut en
       poser une autre. */
    private static final Map<String, Integer> couleursHud =
        new java.util.concurrent.ConcurrentHashMap<String, Integer>();

    /* Les reglages propres a chaque mod : identifiant du mod -> cle -> valeur.

       Stockes en CHAINES et non dans leur type naturel. Un reglage est
       declare par le mod (voir Reglage), et c est lui qui dit s il s agit
       d un oui/non, d un entier borne ou d un choix : garder la valeur
       brute ici evite que ce fichier ait a connaitre la forme de chacun des
       quarante-cinq mods, et surtout evite qu une valeur soit convertie
       deux fois selon deux regles differentes — une fois a la lecture du
       fichier, une fois a la reception d une requete.

       La conversion se fait a UN seul endroit, Reglage.normaliser, et les
       trois chemins qui ecrivent ici y passent. */
    private static final Map<String, Map<String, String>> optionsMods =
        new HashMap<String, Map<String, String>>();

    private static final Map<String, String> nomsMods = new HashMap<String, String>();

    /* Description et regroupement, pour l ecran en jeu.

       Le launcher les envoie depuis le MEME catalogue que celui qu il
       affiche. Cet arbre ne les lisait pas : l ecran en jeu montrait
       quarante-quatre lignes plates et sans explication, la ou la 1.21
       les range en sections depuis. Deux ecrans pour les memes mods,
       dont un seul renseigne. */
    private static final Map<String, String> descMods = new HashMap<String, String>();
    private static final List<Section> sections = new java.util.ArrayList<Section>();

    /** Un groupe du catalogue : son titre, sa note, et ses mods dans l ordre. */
    public static final class Section {
        public final String titre;
        public final String note;
        public final List<String> ids;

        /* PUBLIC : l'ecran des mods vit dans un autre paquet, et construit une
           section « AUTRES » pour les mods qu'aucun groupe ne nomme. Un
           constructeur de paquet suffisait tant que seule cette classe en
           fabriquait. */
        public Section(String titre, String note, List<String> ids) {
            this.titre = titre;
            this.note = note;
            this.ids = ids;
        }
    }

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

    /* Version du launcher, ecrite par lui dans config.json.
     *
     * Elle sert a la marque annoncee aux serveurs — « EverGreen Client
     * 1.24.0 » plutot que « fabric ». Le mod ne peut pas la deduire : sa
     * propre version (1.0.0) est celle du JAR, pas celle du launcher, et les
     * deux avancent separement. */
    private static String versionLauncher = "";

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

            if (root.has("clientVersion")) {
                try {
                    versionLauncher = root.get("clientVersion").getAsString();
                } catch (RuntimeException ignored) {
                    versionLauncher = "";
                }
            } else {
                versionLauncher = "";
            }

            if (root.has("apiEndpoint")) {
                try {
                    apiEndpoint = root.get("apiEndpoint").getAsString();
                } catch (RuntimeException ignored) {
                    apiEndpoint = "";
                }
            }

            /* Le launcher retire ces deux cles quand son API locale n'a pas
               demarre. On les remet donc a vide a chaque relecture plutot
               que de garder les precedentes : une adresse morte ferait
               echouer chaque bascule sans que personne comprenne pourquoi. */
            /* Les positions posees en jeu. Bornes RELUES ici : le fichier
               peut avoir ete edite a la main entre deux lancements, et une
               coordonnee absurde placerait un compteur hors de l ecran sans
               moyen de le rattraper autrement qu en editant le fichier. */
            /* L echelle des MENUS EverGreen, distincte de celle du HUD.
               Les deux se reglent au meme endroit et voyagent par la meme
               route, mais elles ne mesurent pas la meme chose : l une
               dimensionne ce qui se superpose au jeu, l autre ce qui le
               remplace. Les confondre obligerait a choisir entre un HUD
               discret et des menus lisibles. */
            if (root.has("modsMenusEchelle")) {
                try {
                    fr.evergreen.mods.screen.Echelle.setPourcents(
                        root.get("modsMenusEchelle").getAsInt());
                } catch (RuntimeException ignore) {
                    /* Valeur abimee : l echelle par defaut fera l affaire. */
                }
            }

            if (root.has("modsHudEchelle")) {
                try {
                    int e = root.get("modsHudEchelle").getAsInt();
                    if (e >= ECHELLE_MIN && e <= ECHELLE_MAX) echelleHud = e;
                } catch (RuntimeException ignore) {
                    /* Valeur abimee : on garde le defaut. */
                }
            }

            positionsHud.clear();
            couleursHud.clear(); // sinon une couleur retiree survit au rechargement
            if (root.has("modsHud") && root.get("modsHud").isJsonObject()) {
                JsonObject h = root.getAsJsonObject("modsHud");
                for (java.util.Map.Entry<String, com.google.gson.JsonElement> e
                         : h.entrySet()) {
                    try {
                        JsonObject o = e.getValue().getAsJsonObject();
                        int px = o.get("x").getAsInt();
                        int py = o.get("y").getAsInt();
                        /* Le scoreboard se range par ecart, negatif permis (ScoreboardMod.positionMin). */
                        final int bas = "scoreboard".equals(e.getKey()) ? -HUD_MAX : 0;
                        if (px < bas || py < bas || px > HUD_MAX || py > HUD_MAX) continue;
                        positionsHud.put(e.getKey(), new int[] { px, py });

                        if (o.has("c")) {
                            int c = o.get("c").getAsInt();
                            if (c >= 0 && c <= 0xFFFFFF) {
                                couleursHud.put(e.getKey(), Integer.valueOf(c));
                            }
                        }
                    } catch (RuntimeException ignore) {
                        /* Une entree abimee n emporte pas les autres. */
                    }
                }
            }

            /* Les reglages par mod.

               Lus SANS etre valides ici : la declaration qui dit ce qui est
               acceptable appartient au mod, et les mods ne sont pas encore
               construits a ce stade (registerAll vient apres). La validation
               a donc lieu a la LECTURE de chaque valeur, dans option() —
               c est le seul moment ou le mod existe et peut etre interroge.

               Conserver une valeur invalide sans la servir est volontaire :
               un config.json ecrit par une version plus recente du launcher
               porte peut-etre des reglages que cet arbre ne connait pas
               encore, et les effacer a la relecture les ferait disparaitre
               du fichier au premier lancement de l ancienne version. */
            optionsMods.clear();
            if (root.has("modsOptions") && root.get("modsOptions").isJsonObject()) {
                JsonObject opts = root.getAsJsonObject("modsOptions");
                for (java.util.Map.Entry<String, com.google.gson.JsonElement> e
                         : opts.entrySet()) {
                    try {
                        JsonObject o = e.getValue().getAsJsonObject();
                        Map<String, String> m = new HashMap<String, String>();
                        for (java.util.Map.Entry<String, com.google.gson.JsonElement> k
                                 : o.entrySet()) {
                            /* Borne de longueur, ici et nulle part ailleurs :
                               ce fichier peut avoir ete edite a la main, et
                               une valeur d un mega-octet n a aucune raison
                               d entrer en memoire pour etre refusee ensuite. */
                            String v = k.getValue().getAsString();
                            if (v != null && v.length() <= 64) m.put(k.getKey(), v);
                        }
                        if (!m.isEmpty()) optionsMods.put(e.getKey(), m);
                    } catch (RuntimeException ignore) {
                        /* Une entree abimee n emporte pas les autres. */
                    }
                }
            }

            /* Les descriptions et les sections. Absentes d un config.json
               ecrit par un launcher plus ancien : l ecran retombe alors sur
               une liste plate, ce qu il a toujours affiche. */
            descMods.clear();
            if (root.has("modsDesc") && root.get("modsDesc").isJsonObject()) {
                JsonObject d = root.getAsJsonObject("modsDesc");
                for (java.util.Map.Entry<String, com.google.gson.JsonElement> e
                         : d.entrySet()) {
                    try { descMods.put(e.getKey(), e.getValue().getAsString()); }
                    catch (RuntimeException ignore) { }
                }
            }

            sections.clear();
            if (root.has("modsSections") && root.get("modsSections").isJsonArray()) {
                com.google.gson.JsonArray arr = root.getAsJsonArray("modsSections");
                for (int i = 0; i < arr.size(); i++) {
                    try {
                        JsonObject o = arr.get(i).getAsJsonObject();
                        List<String> ids = new java.util.ArrayList<String>();
                        com.google.gson.JsonArray a = o.getAsJsonArray("ids");
                        for (int k = 0; k < a.size(); k++) ids.add(a.get(k).getAsString());
                        sections.add(new Section(
                            o.has("c") ? o.get("c").getAsString() : "",
                            o.has("n") ? o.get("n").getAsString() : "", ids));
                    } catch (RuntimeException ignore) {
                        /* Une section abimee n emporte pas les autres. */
                    }
                }
            }

            nomsMods.clear();
            if (root.has("modsCatalog") && root.get("modsCatalog").isJsonObject()) {
                JsonObject cat = root.getAsJsonObject("modsCatalog");
                for (Map.Entry<String, com.google.gson.JsonElement> e : cat.entrySet()) {
                    try {
                        nomsMods.put(e.getKey(), e.getValue().getAsString());
                    } catch (RuntimeException ignored) {
                        /* Une entree illisible ne doit pas emporter les
                           autres : l'ecran retombera sur l'identifiant pour
                           celle-la seulement. */
                    }
                }
            }

            localApi = "";
            localToken = "";
            if (root.has("localApi") && root.has("localToken")) {
                try {
                    String adresse = root.get("localApi").getAsString();
                    String jeton = root.get("localToken").getAsString();
                    /* Boucle locale uniquement. Le jeton autorise a modifier
                       les reglages : l'envoyer ailleurs qu'a 127.0.0.1 le
                       remettrait a qui a souffle l'adresse. */
                    if (AdresseLocale.estBoucleLocale(adresse)) {
                        localApi = adresse;
                        localToken = jeton;
                    } else {
                        EverGreenModsEntrypoint.LOGGER.warn(
                            "Adresse d'API locale hors boucle refusee (" + adresse
                            + ") — reglages en jeu desactives.");
                    }
                } catch (RuntimeException ignored) {
                    localApi = "";
                    localToken = "";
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
        /* Avant tout le reste : un mod sans effet ne doit pas se dire actif,
           meme si config.json le porte a true d'une version anterieure. */
        if (INDISPONIBLES.contains(modId)) return false;

        if (isAlwaysOn(modId)) return true;

        if (!loaded) {
            EverGreenModsEntrypoint.LOGGER.warn(
                "isModEnabled('" + modId + "') appele avant loadConfig().");
        }
        Boolean v = enabled.get(modId);
        return v != null && v;
    }

    private static boolean isAlwaysOn(String modId) {
        return ALWAYS_ON.contains(modId);
    }

    /* ------------------------------------------------------------------ */
    /* Reglage en jeu                                                      */
    /* ------------------------------------------------------------------ */

    /** Adresse de l'API locale du launcher, ou chaine vide. */
    public static String localApi() {
        return localApi;
    }

    /** Version du launcher, ou chaine vide s'il ne l'a pas dite.
     *
     * Comme les autres accesseurs : la configuration est lue une fois au
     * demarrage, pas a chaque appel. Celui-ci est interroge au moment de la
     * connexion a un serveur, et relire un fichier la n'apporterait rien
     * qu'une lecture disque sur le fil du reseau. */
    public static String versionLauncher() {
        return versionLauncher;
    }

    /** Jeton de l'API locale, ou chaine vide. */
    public static String localToken() {
        return localToken;
    }

    /** Nom lisible d'un mod, ou son identifiant a defaut. */
    public static String nomMod(String modId) {
        String n = nomsMods.get(modId);
        return (n != null && n.length() > 0) ? n : modId;
    }

    /** Ce que ce mod fait, en une phrase, ou une chaine vide. */
    public static String descMod(String modId) {
        String d = descMods.get(modId);
        return d == null ? "" : d;
    }

    /**
     * Les mods groupes comme dans le launcher, ou une liste vide.
     *
     * Vide quand le launcher est plus ancien que cette information :
     * l ecran retombe alors sur la liste plate, qui reste juste.
     */
    public static List<Section> sections() {
        return java.util.Collections.unmodifiableList(sections);
    }

    /** Tous les mods portes, dans l'ordre des sections de registerAll(). */
    public static java.util.List<String> modsConnus() {
        return new java.util.ArrayList<String>(connus);
    }

    /** Vrai si le joueur peut regler ce mod en jeu. */
    public static boolean reglable(String modId) {
        return connus.contains(modId)
            && !isAlwaysOn(modId)
            && !INDISPONIBLES.contains(modId);
    }

    /** Vrai si ce mod figure au catalogue mais n'a aucun effet. */
    public static boolean indisponible(String modId) {
        return INDISPONIBLES.contains(modId);
    }

    /**
     * Bascule un mod depuis le jeu.
     *
     * Deux effets, dans cet ordre, et l'ordre compte :
     *
     *   1. la carte en memoire change — l'effet est IMMEDIAT, parce que
     *      HudRenderer relit isEnabled() a chaque frame ;
     *   2. le launcher est prevenu, pour que le reglage survive a la partie.
     *
     * Si le launcher ne repond pas, on garde quand meme (1) : le joueur a vu
     * son reglage prendre effet, le lui reprendre parce qu'une requete a
     * echoue serait pire que de le perdre au prochain demarrage. La valeur
     * de retour dit lequel des deux cas s'est produit, pour que l'ecran
     * puisse le signaler honnetement.
     *
     * L'envoi au launcher part EN FOND (voir envoyer()) : il partait du clic,
     * donc du fil de rendu, et un launcher ferme figeait l'image jusqu'au
     * bout du delai d'attente — par mod, quarante fois pour « Tout eteindre ».
     *
     * @param retour prevenu, sur le fil client, de ce que l'ecriture a
     *               donne : true si le reglage est aussi PERSISTE, false
     *               s'il n'est qu'en memoire pour cette partie. Peut etre null.
     * @return true si le reglage est applique (mod reglable).
     */
    public static boolean setModEnabled(final String modId, final boolean actif, Retour retour) {
        if (!reglable(modId)) return false;

        enabled.put(modId, Boolean.valueOf(actif));
        envoyer("bascule", new java.util.concurrent.Callable<Boolean>() {
            public Boolean call() { return Boolean.valueOf(persister(modId, actif)); }
        }, retour);
        return true;
    }

    /** Ce que l'ecriture au launcher a donne, annonce depuis le fil des reglages. */
    public interface Retour {
        void fait(boolean retenu);
    }

    /**
     * Confie une ecriture au fil des reglages, et en previent `retour`.
     *
     * Le rappel est rendu au FIL CLIENT (MinecraftClient.execute) : il y
     * tourne apres le clic qui l'a provoque, donc apres le message immediat
     * de l'ecran, et peut toucher a l'ecran sans precaution.
     */
    private static void envoyer(String nom, final java.util.concurrent.Callable<Boolean> envoi,
                                final Retour retour) {
        Fond.enFile(nom, new Runnable() {
            public void run() {
                boolean ok = false;
                try {
                    Boolean r = envoi.call();
                    ok = r != null && r.booleanValue();
                } catch (Exception e) {
                    EverGreenModsEntrypoint.LOGGER.warn("Reglage non transmis : " + e);
                }
                if (retour == null) return;
                final boolean retenu = ok;
                surFilClient(new Runnable() {
                    public void run() { retour.fait(retenu); }
                });
            }
        });
    }

    /**
     * Fait tourner `r` sur le fil client : tout de suite si on y est deja,
     * sinon au prochain passage de sa file (MinecraftClient.execute).
     */
    public static void surFilClient(final Runnable r) {
        net.minecraft.client.MinecraftClient client =
            net.minecraft.client.MinecraftClient.getInstance();
        if (client == null) return;
        client.execute(new java.util.concurrent.Callable<Object>() {
            public Object call() {
                r.run();
                return null;
            }
        });
    }

    /**
     * Transmet le reglage au launcher, seul ecrivain de config.json.
     *
     * Pourquoi ne pas ecrire le fichier directement : le launcher en garde
     * une copie en memoire et la reecrit entiere a chaque changement. Deux
     * ecrivains, et le dernier a fermer efface l'autre — sans un mot, ce qui
     * est la pire forme de perte de reglages.
     */
    /**
     * Applique les positions retenues aux mods deja construits.
     *
     * APRES registerAll, jamais pendant : un mod qui explose a la
     * construction n existe pas, et lui poser une position avant de savoir
     * s il existe demanderait de gerer ce cas deux fois.
     */
    public static void appliquerPositions() {
        for (java.util.Map.Entry<String, int[]> e : positionsHud.entrySet()) {
            HudMod mod = HudRenderer.parId(e.getKey());
            if (mod != null) mod.setPosition(e.getValue()[0], e.getValue()[1]);
        }
        for (java.util.Map.Entry<String, Integer> e : couleursHud.entrySet()) {
            HudMod mod = HudRenderer.parId(e.getKey());
            if (mod != null) mod.setColor(e.getValue().intValue());
        }
    }

    /**
     * Change la teinte d une information du HUD, et tente de la retenir.
     *
     * La POSITION voyage avec : la route ecrit l entree entiere, et
     * omettre la position l effacerait a chaque choix de couleur.
     */


    /**
     * Le joueur a-t-il deja pose ce mod lui-meme ?
     *
     * Ceux qu il n a jamais touches coulent en colonne a chaque image,
     * selon leur hauteur reelle. Ceux qu il a places restent ou il les a
     * mis : un rangement automatique qui deplacerait un bloc choisi a la
     * main serait le contraire d un service.
     */
    public static boolean positionRetenue(String modId) {
        return positionsHud.containsKey(modId);
    }

    /** Position enregistree au coin haut gauche, la ou se dessine la premiere carte du HUD. */
    public static boolean retenueAuCoin(String modId) {
        final int[] p = positionsHud.get(modId);
        return p != null && Math.abs(p[0] - 6) <= 3 && Math.abs(p[1] - 6) <= 3;
    }

    /** L echelle du HUD, en pourcents. */
    public static int echelle() {
        return echelleHud;
    }

    /** L echelle du HUD, prete a multiplier une coordonnee. */
    public static float facteurEchelle() {
        return echelleHud / 100.0f;
    }

    /**
     * Change l echelle du HUD, et tente de la retenir.
     *
     * Persistee par la meme route que les positions : c est le meme geste,
     * regler sa disposition. Le launcher la range a part, parce qu elle
     * vaut pour tout le HUD et non pour un mod.
     */
    /**
     * Change l echelle des MENUS, et tente de la retenir.
     *
     * Meme route que l echelle du HUD : c est le meme geste, et une
     * deuxieme route pour un entier serait une deuxieme garde a tenir a
     * jour. Le launcher les range a part, parce qu elles ne mesurent pas
     * la meme chose.
     */
    /** @return false s'il n'y a aucun mod par ou faire passer l'ecriture ;
     *          le resultat de l'ecriture elle-meme arrive par `retour`. */
    public static boolean setEchelleMenus(int pourcents, Retour retour) {
        fr.evergreen.mods.screen.Echelle.setPourcents(pourcents);
        final int pose = fr.evergreen.mods.screen.Echelle.pourcents();

        for (String id : connus) {
            final HudMod m = HudRenderer.parId(id);
            if (m == null) continue;
            final String fid = id;
            final int[] place = positionAEnvoyer(id, m);
            final int fx = place[0], fy = place[1];
            envoyer("echelle-menus", new java.util.concurrent.Callable<Boolean>() {
                public Boolean call() {
                    return Boolean.valueOf(persisterHud(fid, fx, fy, couleursHud.get(fid),
                                                        null, Integer.valueOf(pose)));
                }
            }, retour);
            return true;
        }
        return false;
    }

    public static boolean setEchelle(int pourcents, Retour retour) {
        if (pourcents < ECHELLE_MIN) pourcents = ECHELLE_MIN;
        if (pourcents > ECHELLE_MAX) pourcents = ECHELLE_MAX;
        echelleHud = pourcents;
        final int pose = pourcents;

        /* Il faut un mod CONNU du launcher pour emprunter la route : on
           prend le premier enregistre, et on lui renvoie sa propre
           position inchangee. */
        for (String id : connus) {
            final HudMod m = HudRenderer.parId(id);
            if (m == null) continue;
            final String fid = id;
            final int[] place = positionAEnvoyer(id, m);
            final int fx = place[0], fy = place[1];
            envoyer("echelle", new java.util.concurrent.Callable<Boolean>() {
                public Boolean call() {
                    return Boolean.valueOf(persisterHud(fid, fx, fy, couleursHud.get(fid),
                                                        Integer.valueOf(pose)));
                }
            }, retour);
            return true;
        }
        return false;
    }

    /** @return false si la teinte est refusee ; l'ecriture arrive par `retour`. */
    public static boolean setCouleur(final String modId, int couleur, Retour retour) {
        HudMod mod = HudRenderer.parId(modId);
        if (mod == null) return false;

        /* Un mod dont la couleur vient d ailleurs la refuse ici aussi.
         *
         * Le tableau de bord a cesse d offrir la palette pour ces mods-la,
         * mais cette methode reste atteignable par la route /v1/settings/hud
         * de l API locale. Sans ce controle elle repondait « fait » et
         * ecrivait une couleur que rien ne lit jamais — le meme reglage
         * fantome qu on vient de retirer de l ecran, une couche plus bas. */
        if (!mod.teintable()) return false;

        if (couleur < 0) couleur = 0;
        if (couleur > 0xFFFFFF) couleur = 0xFFFFFF;

        mod.setColor(couleur);
        couleursHud.put(modId, Integer.valueOf(couleur));
        final int[] place = positionAEnvoyer(modId, mod);
        final int fcouleur = couleur;
        envoyer("couleur", new java.util.concurrent.Callable<Boolean>() {
            public Boolean call() {
                return Boolean.valueOf(
                    persisterHud(modId, place[0], place[1], Integer.valueOf(fcouleur)));
            }
        }, retour);
        return true;
    }

    /**
     * Deplace une information du HUD, et tente de le retenir.
     *
     * Comme pour la bascule : le deplacement est applique IMMEDIATEMENT —
     * le joueur le voit sous sa souris — et la persistance passe par le
     * launcher. S il ne repond pas, la position vaut pour cette partie et
     * l ecran le dit, plutot que de sauter sous les doigts.
     */
    public static boolean setPosition(final String modId, int px, int py, Retour retour) {
        HudMod mod = HudRenderer.parId(modId);
        if (mod == null) return false;
        /* Le plancher vient du mod : zero pour ceux dont la position est une
           adresse a l ecran, negatif pour le tableau des scores, dont la
           position est un ECART autour d un point neutre (voir
           ScoreboardMod.positionMin). */
        final int min = mod.positionMin();
        if (px < min) px = min;
        if (py < min) py = min;
        if (px > HUD_MAX) px = HUD_MAX;
        if (py > HUD_MAX) py = HUD_MAX;

        mod.setPosition(px, py);
        positionsHud.put(modId, new int[] { px, py });
        envoyerPosition(modId, px, py, retour);
        return true;
    }

    private static void envoyerPosition(final String modId, final int px, final int py,
                                        Retour retour) {
        envoyer("position", new java.util.concurrent.Callable<Boolean>() {
            public Boolean call() {
                /* La couleur deja choisie part avec : omettre la teinte
                   l effacerait a chaque deplacement. */
                return Boolean.valueOf(persisterHud(modId, px, py, couleursHud.get(modId)));
            }
        }, retour);
    }

    /* ------------------------------------------------------------------ */
    /* Reglages par mod                                                    */
    /* ------------------------------------------------------------------ */

    /** La declaration d un reglage donne, ou null si le mod ne l offre pas. */
    private static Reglage declaration(String modId, String cle) {
        HudMod mod = HudRenderer.parId(modId);
        if (mod == null || cle == null) return null;
        List<Reglage> rs = mod.reglages();
        for (int i = 0; i < rs.size(); i++) {
            if (cle.equals(rs.get(i).cle)) return rs.get(i);
        }
        return null;
    }

    /**
     * La valeur d un reglage, validee contre la declaration du mod.
     *
     * C est le SEUL chemin de lecture, et c est lui qui tranche. Une valeur
     * hors bornes — fichier edite a la main, launcher d une autre version,
     * reglage retire depuis — rend le defaut plutot que de se propager
     * jusqu au rendu, ou personne ne saurait plus d ou elle vient.
     */
    public static String option(String modId, String cle, String defaut) {
        Map<String, String> m = optionsMods.get(modId);
        String brut = m == null ? null : m.get(cle);
        if (brut == null) return defaut;

        Reglage r = declaration(modId, cle);
        /* Pas de declaration : on ne sait pas juger, donc on ne sert pas.
           Servir une valeur qu aucun code ne reconnait reviendrait a
           laisser un fichier decider du comportement sans qu une seule
           ligne du programme ne l ait prevu. */
        if (r == null) return defaut;

        String v = r.normaliser(brut);
        return v == null ? defaut : v;
    }

    /**
     * Change un reglage, et tente de le retenir.
     *
     * Meme contrat que la bascule et le deplacement : applique
     * IMMEDIATEMENT — le joueur voit l effet — et persiste par le launcher.
     * Rend false si la valeur est refusee OU si elle n a pu etre ecrite, et
     * l ecran distingue les deux par `declaration() != null`.
     */
    public static boolean setOption(final String modId, final String cle, String valeur,
                                    Retour retour) {
        if (!appliquerOption(modId, cle, valeur)) return false;
        final String v = option(modId, cle, null);
        if (v == null) return false;
        envoyer("option", new java.util.concurrent.Callable<Boolean>() {
            public Boolean call() { return Boolean.valueOf(persisterOption(modId, cle, v)); }
        }, retour);
        return true;
    }

    /**
     * Applique un reglage EN MEMOIRE seulement, sans rien envoyer.
     *
     * Pour les glissieres : la valeur suit la souris a chaque cran, et
     * l'ecriture au launcher n'a lieu qu'au relachement (setOption).
     */
    public static boolean appliquerOption(String modId, String cle, String valeur) {
        Reglage r = declaration(modId, cle);
        if (r == null) return false;

        String v = r.normaliser(valeur);
        if (v == null) return false;

        Map<String, String> m = optionsMods.get(modId);
        if (m == null) {
            m = new HashMap<String, String>();
            optionsMods.put(modId, m);
        }
        m.put(cle, v);
        return true;
    }

    private static boolean persisterOption(String modId, String cle, String valeur) {
        if (localApi.isEmpty() || localToken.isEmpty()) return false;

        java.net.HttpURLConnection conn = null;
        try {
            conn = (java.net.HttpURLConnection)
                new java.net.URL(localApi + "/v1/settings/mod-option").openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(2000);
            conn.setReadTimeout(2000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("X-EverGreen-Local", localToken);

            String corps = "{\"id\":\"" + echapperJson(modId)
                         + "\",\"k\":\"" + echapperJson(cle)
                         + "\",\"v\":\"" + echapperJson(valeur) + "\"}";
            conn.getOutputStream().write(corps.getBytes(StandardCharsets.UTF_8));
            conn.getOutputStream().flush();
            return conn.getResponseCode() == 200;

        } catch (IOException e) {
            EverGreenModsEntrypoint.LOGGER.warn(
                "Launcher injoignable — reglage « " + cle + " » non retenu.");
            return false;
        } catch (RuntimeException e) {
            EverGreenModsEntrypoint.LOGGER.error("Reglage non transmis.", e);
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    /**
     * La position a transmettre au launcher quand on change AUTRE CHOSE qu'elle (couleur, echelle).
     *
     * Un mod jamais deplace est range par le HUD : envoyer sa place du moment en ferait un choix du
     * joueur, et il quitterait sa carte au lancement suivant. Le coin 6,6 se relit « non deplace ».
     */
    private static int[] positionAEnvoyer(String modId, HudMod m) {
        final int[] p = positionsHud.get(modId);
        if (p != null) return p;
        return m.rangeable() ? new int[] { 6, 6 } : new int[] { m.getX(), m.getY() };
    }

    private static boolean persisterHud(String modId, int px, int py, Integer couleur) {
        return persisterHud(modId, px, py, couleur, null, null);
    }

    private static boolean persisterHud(String modId, int px, int py,
                                        Integer couleur, Integer echelle) {
        return persisterHud(modId, px, py, couleur, echelle, null);
    }

    private static boolean persisterHud(String modId, int px, int py, Integer couleur,
                                        Integer echelle, Integer echelleMenus) {
        if (localApi.isEmpty() || localToken.isEmpty()) return false;

        java.net.HttpURLConnection conn = null;
        try {
            /* HttpURLConnection et non java.net.http.HttpClient : ce dernier
               est apparu en Java 11, et le mod compile sous --release 8. */
            conn = (java.net.HttpURLConnection)
                new java.net.URL(localApi + "/v1/settings/hud").openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(2000);
            conn.setReadTimeout(2000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("X-EverGreen-Local", localToken);

            String corps = "{\"id\":\"" + modId + "\",\"x\":" + px
                         + ",\"y\":" + py
                         + (couleur == null ? "" : ",\"c\":" + couleur.intValue())
                         + (echelle == null ? "" : ",\"e\":" + echelle.intValue())
                         + (echelleMenus == null ? "" : ",\"m\":" + echelleMenus.intValue())
                         + "}";
            conn.getOutputStream().write(corps.getBytes(StandardCharsets.UTF_8));
            conn.getOutputStream().flush();
            return conn.getResponseCode() == 200;

        } catch (IOException e) {
            EverGreenModsEntrypoint.LOGGER.warn(
                "Launcher injoignable — position de « " + modId + " » non retenue.");
            return false;
        } catch (RuntimeException e) {
            EverGreenModsEntrypoint.LOGGER.error("Position non transmise.", e);
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static boolean persister(String modId, boolean actif) {
        if (localApi.isEmpty() || localToken.isEmpty()) {
            EverGreenModsEntrypoint.LOGGER.warn(
                "Aucune API locale declaree — « " + modId
                + " » est bascule pour cette partie seulement.");
            return false;
        }

        java.net.HttpURLConnection conn = null;
        try {
            /* HttpURLConnection et non java.net.http.HttpClient : ce dernier
               est apparu en Java 11, et le mod compile sous --release 8
               (voir build.gradle). Meme choix que EverGreenPresence. */
            conn = (java.net.HttpURLConnection)
                new java.net.URL(localApi + "/v1/settings/mod").openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(2000);
            conn.setReadTimeout(2000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("X-EverGreen-Local", localToken);

            String corps = "{\"id\":\"" + modId + "\",\"enabled\":" + actif + "}";
            conn.getOutputStream().write(corps.getBytes(StandardCharsets.UTF_8));
            conn.getOutputStream().flush();

            int code = conn.getResponseCode();
            if (code == 200) return true;

            EverGreenModsEntrypoint.LOGGER.warn(
                "Le launcher a refuse le reglage de « " + modId + " » (HTTP " + code
                + ") — bascule pour cette partie seulement.");
            return false;

        } catch (IOException e) {
            EverGreenModsEntrypoint.LOGGER.warn(
                "Launcher injoignable — « " + modId + " » est bascule pour cette "
                + "partie seulement (" + e.getMessage() + ").");
            return false;
        } catch (RuntimeException e) {
            /* error et non warn : une exception d'execution ici n'est pas un
               launcher absent (deja traite au-dessus), c'est un defaut de ce
               code. La trace vaut d'etre imprimee — et Log n'expose de toute
               facon la forme a deux arguments que sur error(). */
            EverGreenModsEntrypoint.LOGGER.error(
                "Reglage de « " + modId + " » non transmis.", e);
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    /**
     * Demande au launcher d'ajouter un serveur a SA liste.
     *
     * Le joueur devait sinon quitter la partie, ouvrir l'onglet Serveurs,
     * saisir l'adresse, puis relancer le jeu pour la voir apparaitre. La
     * liste etant unique — le config.json du launcher, jamais une copie —
     * l'ecrire d'ici la rend visible partout, sans synchronisation.
     *
     * Appel BLOQUANT : a lancer depuis Fond.executer, jamais depuis le fil
     * de rendu. La relecture de la liste, elle, est rendue au fil client.
     *
     * Rend null si tout s'est bien passe, sinon le message a montrer au
     * joueur. On ne modifie PAS la liste en memoire ici : c'est le launcher
     * qui fait foi, et relire apres coup evite d'afficher un serveur que le
     * fichier n'aurait finalement pas accepte.
     */
    public static String ajouterServeur(String adresse) {
        return envoyerServeur("/v1/settings/server", adresse, "Adresse refusee par le launcher.");
    }

    /**
     * Demande au launcher de RETIRER un serveur de sa liste.
     *
     * Meme chemin que l'ajout, meme jeton, meme relecture : le launcher fait
     * foi, et l'onglet Serveurs se met a jour tout seul (il ecoute
     * « servers-changed »). Rend null si c'est fait, sinon le message.
     */
    public static String retirerServeur(String adresse) {
        return envoyerServeur("/v1/settings/server/remove", adresse,
                              "Ce serveur n'est plus dans la liste.");
    }

    /** Envoi commun a l'ajout et au retrait : une seule facon de parler au launcher. */
    private static String envoyerServeur(String route, String adresse, String refus) {
        if (adresse == null || adresse.trim().length() == 0) {
            return "Adresse vide.";
        }
        final String brut = adresse.trim();

        if (localApi == null || localApi.length() == 0
            || localToken == null || localToken.length() == 0) {
            return "Launcher injoignable.";
        }

        java.net.HttpURLConnection conn = null;
        try {
            conn = (java.net.HttpURLConnection)
                new java.net.URL(localApi + route).openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(2000);
            conn.setReadTimeout(2000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("X-EverGreen-Local", localToken);

            /* L'adresse est echappee : une guillemet dans la saisie couperait
               le JSON en deux et ferait refuser une adresse pourtant valide
               — ou pire, en ferait passer une autre. */
            String corps = "{\"address\":\"" + echapperJson(brut) + "\"}";
            conn.getOutputStream().write(corps.getBytes(StandardCharsets.UTF_8));
            conn.getOutputStream().flush();

            int code = conn.getResponseCode();
            if (code == 200) {
                /* On relit le fichier plutot que d'ajouter l'adresse a la
                   liste en memoire : le launcher vient de l'ecrire, et c'est
                   lui qui fait foi. Cela evite d'afficher un serveur que le
                   fichier n'aurait finalement pas retenu — et cela rattrape
                   au passage tout ce qui aurait change a cote.

                   Sur le fil client : cette methode tourne en fond (voir
                   EverGreenMultiplayerScreen), et loadConfig() vide puis
                   remplit des tables que le rendu lit a chaque image. */
                surFilClient(new Runnable() {
                    public void run() { loadConfig(); }
                });
                return null;
            }
            if (code == 400) return refus;
            return "Le launcher a refuse (HTTP " + code + ").";

        } catch (IOException e) {
            return "Launcher injoignable.";
        } catch (RuntimeException e) {
            EverGreenModsEntrypoint.LOGGER.error("Demande de serveur non transmise.", e);
            return "Demande impossible.";
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    /** Echappe le strict necessaire pour une valeur JSON sur une ligne. */
    private static String echapperJson(String s) {
        StringBuilder b = new StringBuilder(s.length() + 8);
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c >= ' ') b.append(c);
        }
        return b.toString();
    }

    /* ------------------------------------------------------------------ */
    /* Enregistrement                                                      */
    /* ------------------------------------------------------------------ */

    private static void reg(String id, Supplier<HudMod> factory) {
        /* Le mod est construit MEME s'il est eteint.
         *
         * Il y avait ici un « if (!isModEnabled(id)) return; ». C'etait
         * l'unique chose qui empechait de regler les mods en jeu : un mod
         * eteint au demarrage n'existait pas en memoire, donc l'allumer en
         * cours de partie ne pouvait rien faire — il n'y avait rien a
         * allumer.
         *
         * Et ce filtre etait deja redondant : HudRenderer teste
         * mod.isEnabled() a CHAQUE frame et a chaque tick (voir ses boucles
         * de rendu et de tick). Un mod eteint construit ne dessine rien et
         * ne bat pas. Ce qu'on paie a le construire quand meme, c'est un
         * objet en memoire par mod — quelques dizaines d'octets, une fois.
         *
         * Ce qu'on aurait paye si le projet utilisait de vraies KeyBinding
         * Fabric : les touches des mods eteints apparaitraient dans les
         * options du jeu. Ce n'est pas le cas ici — faute de module
         * republie pour la 1.8.9, tous les mods lisent des touches fixes
         * par LWJGL (voir ZoomMod, FreelookMod), et registerKeys() ne fait
         * rien nulle part. */
        connus.add(id);
        try {
            HudMod mod = factory.get();
            /* Avant appliquerPositions : c est la position du constructeur
               que l editeur rendra quand on lui demande « Remettre ». */
            mod.retenirOrigine();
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
        reg("perfmonitor",  PerfMoniteurMod::new);
        reg("perfengine",   PerfEngineMod::new);
        reg("lightlevel",   LightLevelMod::new);
        reg("minimap",      MiniMapMod::new);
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
        reg("hurtcam",      HurtCamMod::new);
        reg("noblind",      NoBlindMod::new);
        reg("glint",        GlintMod::new);

        /* --- Interface --- */
        reg("invhud",       InventoryHudMod::new);
        reg("potionhud",    PotionHudMod::new);
        reg("scoreboard",   ScoreboardMod::new);
        reg("hudfond",      HudFondMod::new);
        reg("playerhealth", VieJoueursMod::new);
        reg("hitboxes",     HitboxesMod::new);
        reg("mediaplayer",  MediaPlayerMod::new);
        reg("nickhider",    NickHiderMod::new);
        reg("removeparticles", RemoveParticlesMod::new);
        reg("pvpmode", PvpModeMod::new);
        reg("nohitdelay",   NoHitDelayMod::new);
        reg("souris",       SourisMod::new);
        reg("animations17", Animations17Mod::new);
        reg("itemphysics",  ItemPhysicsMod::new);
        reg("tabeditor",    TabEditorMod::new);
        reg("tooltip",      ItemTooltipMod::new);
        reg("chat",         ChatMod::new);
        reg("nametag",      NametagMod::new);
        reg("selfnametag",  EtiquetteSoiMod::new);

        /* --- Cosmetiques --- */
        reg("cosmeticcape",      CosmeticCapeMod::new);
        reg("cosmeticfx",        CosmeticParticlesMod::new);
        reg("cosmeticcrosshair", CosmeticCrosshairMod::new);
        reg("cosmetickill",      CosmeticKillEffectMod::new);
        reg("cosmeticemote",     CosmeticEmoteMod::new);

        /* --- Divers --- */
        reg("screenshot",   ScreenshotUploaderMod::new);
        reg("replay",       ReplayModMod::new);
        reg("autotext",     AutoTextMod::new);

        /* --- Ecran-titre --- */
        reg("titlescreen",  TitleScreenMod::new);
    }
}
