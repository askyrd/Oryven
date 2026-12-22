package fr.evergreen.mods;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import fr.evergreen.mods.mods.*;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.function.Supplier;

/**
 * Lit la configuration ecrite par le launcher et active les mods demandes.
 *
 * Deux points meritent d'etre expliques.
 *
 * Le format JSON passe par Gson, et non par une bibliotheque tierce : Gson
 * est deja sur le chemin de classe de Minecraft, donc l'utiliser n'ajoute
 * aucune dependance a declarer ni aucun risque de conflit de version. La
 * version precedente importait org.json.simple, absent de build.gradle : la
 * compilation echouait des le premier fichier.
 *
 * Le chemin du fichier est calcule par systeme. Une version anterieure
 * concatenait la variable APPDATA, qui n'existe que sous Windows : ailleurs
 * elle vaut null et le chemin devenait litteralement "null/EverGreenClient/
 * config.json". Aucune exception n'etait levee, le fichier etait simplement
 * introuvable et tous les mods restaient eteints sans le moindre message.
 */
public final class ModManager {

    /**
     * Mods toujours actifs, que la configuration ne peut pas eteindre.
     *
     * Ce sont les modules qui constituent l'identite du client : le menu, la
     * cape, le repere dans la liste des joueurs, les effets cosmetiques. Les
     * rendre optionnels n'avait pas de sens — un joueur qui achete une cape
     * s'attend a la voir, pas a devoir activer un mod pour cela, et un
     * oubli se traduisait par « rien ne marche » sans explication.
     *
     * Les mods de confort (FPS, coordonnees, zoom...) restent optionnels :
     * ce sont des preferences, pas l'identite du client.
     */
    private static final java.util.Set<String> ALWAYS_ON = java.util.Set.of(
        "titlescreen",        // menu EverGreen
        "cosmeticcape",       // cape
        "cosmeticfx",         // aura, trainee, empreintes
        "cosmeticcrosshair",  // viseur
        "cosmetickill",       // effet d'elimination
        "nametag"             // joueurs proches
    );

    /**
     * Mods dont le code ne fait rien.
     *
     * Verifies un par un : hitcolor a render() et tick() vides, replay
     * affiche un chronometre pour un enregistrement qui n'existe pas, et la
     * methode de screenshot journalise sans capturer ni envoyer quoi que ce
     * soit — rien ne l'appelle d'ailleurs.
     *
     * L'arbre 1.8.9 les bloquait deja (INDISPONIBLES, et le launcher fait de
     * meme). Pas celui-ci : l'ecran en jeu les proposait donc a l'activation
     * sur cette version seule, et les allumer ne produisait rien. Un mod
     * qu'on peut allumer et qui ne fait rien est pire qu'un mod absent : le
     * joueur cherche ce qu'il a mal regle.
     *
     * Ils restent VISIBLES, marques sans effet : quelqu'un qui cherche
     * « pourquoi Replay ne fait rien » doit trouver la reponse ici.
     */
    private static final java.util.Set<String> INDISPONIBLES = java.util.Set.of(
        "replay"       // chronometre sans enregistrement
    );

    /* UN client pour toutes les requetes au launcher.

       Chaque appel en construisait un neuf — un selecteur et ses fils a
       chaque clic, et quarante d'affilee pour « Ranger ». Le client est
       concu pour etre partage et sans danger entre fils. */
    private static final java.net.http.HttpClient HTTP = java.net.http.HttpClient.newBuilder()
        .connectTimeout(java.time.Duration.ofSeconds(3))
        .build();

    /* Les ecritures en serie (Ranger, Remettre) partent d'ici, HORS du fil
       de rendu. Synchrones, elles enchainaient une requete par mod : un
       launcher lent figeait le jeu jusqu'a trois secondes PAR mod. Un seul
       fil, pour que les ecritures arrivent dans l'ordre ou on les a faites ;
       demon, pour ne jamais retenir la fermeture du jeu. */
    private static final java.util.concurrent.ExecutorService ARRIERE =
        java.util.concurrent.Executors.newSingleThreadExecutor(r -> {
            Thread t = new Thread(r, "EverGreen-reglages");
            t.setDaemon(true);
            return t;
        });

    private static final Map<String, Boolean> enabled = new HashMap<>();

    /* Tous les identifiants portes, dans l'ordre d'enregistrement.
       Une LISTE et non un ensemble : l'ordre des sections de registerAll
       est celui que l'ecran en jeu affiche, et un ensemble le perdrait. */
    private static final java.util.List<String> connus = new java.util.ArrayList<>();

    /* Les noms lisibles, tels que le launcher les connait. Le mod n'a pas
       a tenir sa propre table : elle divergerait du catalogue au premier
       mod renomme, et c'est l'ecran en jeu qui afficherait l'ancien nom. */
    /* Les reglages propres a chaque mod : identifiant du mod -> cle -> valeur.

       Stockes en CHAINES et non dans leur type naturel. Un reglage est
       declare par le mod (voir Reglage), et c est lui qui dit s il s agit
       d un oui/non, d un entier borne ou d un choix : garder la valeur brute
       ici evite que ce fichier ait a connaitre la forme de chacun des
       quarante-cinq mods, et surtout evite qu une valeur soit convertie deux
       fois selon deux regles differentes — une a la lecture du fichier, une
       a la reception d une requete.

       La conversion se fait a UN seul endroit, Reglage.normaliser, et les
       trois chemins qui ecrivent ici y passent. */
    private static final Map<String, Map<String, String>> optionsMods = new HashMap<>();

    private static final Map<String, String> nomsMods = new HashMap<>();

    /* Description et regroupement, pour l ecran en jeu.

       Le launcher les envoie depuis le MEME catalogue que celui qu il
       affiche : une seconde liste en Java aurait derive sans que rien ne le
       signale, deux noms pour un meme mod selon l ecran ou on le regarde. */
    private static final Map<String, String> descMods = new HashMap<>();
    private static final java.util.List<Section> sections = new java.util.ArrayList<>();

    /* Ou le joueur a pose chaque information du HUD, s il l a deplacee.
       Vide pour un mod jamais bouge : il garde alors la position choisie a
       l ecriture du mod, qui reste un defaut raisonnable. */
    private static final Map<String, int[]> positionsHud = new HashMap<>();

    /* Et la couleur choisie, quand il y en a une. Separee des positions
       plutot que glissee dans le meme tableau : un mod deplace sans
       changement de teinte ne doit pas se voir imposer une couleur, et
       une case vide dans un tableau d entiers ne sait pas dire « aucune ».
       Une carte distincte, elle, le dit par l absence de clef. */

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

    private static final Map<String, Integer> couleursHud = new HashMap<>();

    /* Serveurs declares dans le launcher, dans l'ordre ou le joueur les a
       ranges.
     *
     * Lus dans le MEME config.json que les mods : le fichier du launcher, ou
     * « servers » est deja ecrit par l'onglet Serveurs. Aucun nouveau canal a
     * inventer, et surtout aucune seconde liste a tenir a jour.
     *
     * La 1.8.9 les lit depuis toujours et les affiche dans son propre ecran
     * multijoueur. Cet arbre-ci ne les lisait PAS : son menu ouvrait l'ecran
     * multijoueur du jeu, qui lit servers.dat — un joueur en 1.21 ne voyait
     * donc aucun des serveurs qu'il avait ajoutes dans le launcher. */
    private static final java.util.List<String> servers = new java.util.ArrayList<>();

    /** Un groupe du catalogue : son titre, sa note, et ses mods dans l ordre. */
    public record Section(String titre, String note, java.util.List<String> ids) {
    }

    private static boolean loaded = false;
    private static String pseudo = "";
    /* L'API locale du launcher, et le jeton qui l'ouvre. Le jeton est
       regenere a CHAQUE lancement : un jeton copie ne vaut rien la fois
       suivante, ce qui borne ce qu'un fichier de configuration egare
       permettrait. */
    private static String localApi = "";
    private static String localToken = "";
    private static String apiEndpoint = "";
    /* Le jeton de presence, frappe par le relais pour une identite deja
       prouvee chez Mojang. Cet arbre ne le lisait pas du tout, la ou la
       1.8.9 le lit depuis toujours — voir EverGreenPresence.announce(). */
    private static String presenceToken = "";
    /* Version du launcher, ecrite par lui dans config.json.
     *
     * Elle sert a la marque annoncee aux serveurs — « EverGreen Client
     * 1.24.0 » plutot que « fabric ». Le mod ne peut pas la deduire : sa
     * propre version (1.0.0) est celle du JAR, pas celle du launcher, et les
     * deux avancent separement.
     *
     * Le launcher ecrit `clientVersion` pour les DEUX arbres. Celui-ci ne la
     * lisait pas, et n'avait pas de marque du tout : un joueur en 1.21
     * s'annoncait « fabric » la ou un joueur en 1.8.9 s'annoncait du nom du
     * client. Voir MarqueEverGreen. */
    private static String versionLauncher = "";

    private ModManager() {
    }

    /* ------------------------------------------------------------------ */
    /* Configuration                                                       */
    /* ------------------------------------------------------------------ */

    /**
     * Emplacement du fichier ecrit par le launcher Electron, qui suit les
     * conventions de chaque systeme.
     */
    private static Path configPath() {
        String os = System.getProperty("os.name", "").toLowerCase(Locale.ROOT);
        String home = System.getProperty("user.home", ".");

        if (os.contains("win")) {
            String appData = System.getenv("APPDATA");
            if (appData != null && !appData.isBlank()) {
                return Path.of(appData, "EverGreenClient", "config.json");
            }
            return Path.of(home, "AppData", "Roaming", "EverGreenClient", "config.json");
        }
        if (os.contains("mac") || os.contains("darwin")) {
            return Path.of(home, "Library", "Application Support",
                           "EverGreenClient", "config.json");
        }
        String xdg = System.getenv("XDG_CONFIG_HOME");
        if (xdg != null && !xdg.isBlank()) {
            return Path.of(xdg, "EverGreenClient", "config.json");
        }
        return Path.of(home, ".config", "EverGreenClient", "config.json");
    }

    public static void loadConfig() {
        loaded = true;
        Path path = configPath();

        if (!Files.isReadable(path)) {
            // Cas normal au tout premier lancement : le launcher n'a pas
            // encore ecrit sa configuration. On le dit, sans crier.
            EverGreenModsEntrypoint.LOGGER.info(
                "Aucune configuration a {} — les mods restent eteints.", path);
            return;
        }

        try {
            String raw = Files.readString(path, StandardCharsets.UTF_8);
            JsonObject root = JsonParser.parseString(raw).getAsJsonObject();

            if (!root.has("mods") || !root.get("mods").isJsonObject()) {
                EverGreenModsEntrypoint.LOGGER.warn(
                    "Configuration sans bloc 'mods' — les mods restent eteints.");
                return;
            }

            JsonObject mods = root.getAsJsonObject("mods");
            for (String key : mods.keySet()) {
                try {
                    enabled.put(key, mods.get(key).getAsBoolean());
                } catch (RuntimeException ignored) {
                    // Valeur non booleenne : on ignore cette entree seule
                    // plutot que d'abandonner toute la configuration.
                    EverGreenModsEntrypoint.LOGGER.warn(
                        "Valeur non booleenne pour le mod '{}' — entree ignoree.", key);
                }
            }

            if (root.has("apiEndpoint")) {
                try {
                    apiEndpoint = root.get("apiEndpoint").getAsString();
                } catch (RuntimeException ignored) {
                    apiEndpoint = "";
                }
            }

            if (root.has("localApi")) {
                try { localApi = root.get("localApi").getAsString(); }
                catch (RuntimeException ignored) { localApi = ""; }
            }
            if (root.has("localToken")) {
                try { localToken = root.get("localToken").getAsString(); }
                catch (RuntimeException ignored) { localToken = ""; }
            }

            /* Les adresses sont ANALYSEES avant de porter un jeton, comme en
             * 1.8.9 (voir AdresseLocale). Cet arbre les prenait telles quelles :
             * « http://127.0.0.1:8787@evil.example.com » passait pour l'API
             * locale, et URI.create en tire host = evil.example.com — le jeton
             * local (achats, reglages, ouverture de dossiers) partait chez
             * l'attaquant. Meme chose pour l'adresse de presence, qui porte le
             * jeton de presence : https, ou http sur la boucle seulement. */
            if (!localApi.isEmpty() && !AdresseLocale.estBoucleLocale(localApi)) {
                EverGreenModsEntrypoint.LOGGER.warn(
                    "Adresse d'API locale hors boucle refusee — reglages en jeu desactives.");
                localApi = "";
                localToken = "";
            }
            if (!apiEndpoint.isEmpty() && !AdresseLocale.estRelaisAcceptable(apiEndpoint)) {
                EverGreenModsEntrypoint.LOGGER.warn(
                    "Adresse de presence refusee (ni https, ni boucle locale) — badges desactives.");
                apiEndpoint = "";
            }

            /* Remis a vide quand la cle est absente, jamais conserve : le
               launcher la RETIRE des qu il n a pas de jeton valide, et garder
               le precedent ferait echouer chaque annonce en 401 sans que rien
               ne le dise. */
            presenceToken = "";
            if (root.has("presenceToken")) {
                try { presenceToken = root.get("presenceToken").getAsString(); }
                catch (RuntimeException ignored) { presenceToken = ""; }
            }

            /* Meme traitement : remise a vide avant lecture. Une version
               conservee d'une relecture precedente annoncerait aux serveurs
               un numero que le launcher ne porte plus. */
            versionLauncher = "";
            if (root.has("clientVersion")) {
                try { versionLauncher = root.get("clientVersion").getAsString(); }
                catch (RuntimeException ignored) { versionLauncher = ""; }
            }

            /* Vide a CHAQUE relecture plutot que fusionne : un mod retire
               du catalogue doit disparaitre de l'ecran, pas y survivre
               sous son ancien nom. */
            nomsMods.clear();
            if (root.has("modsCatalog") && root.get("modsCatalog").isJsonObject()) {
                JsonObject cat = root.getAsJsonObject("modsCatalog");
                for (String cle : cat.keySet()) {
                    try { nomsMods.put(cle, cat.get(cle).getAsString()); }
                    catch (RuntimeException ignored) {
                        /* Une entree illisible ne doit pas emporter les autres :
                           l'ecran retombera sur l'identifiant pour celle-la. */
                    }
                }
            }

            /* Les reglages par mod.

               Lus SANS etre valides ici : la declaration qui dit ce qui est
               acceptable appartient au mod, et les mods ne sont pas encore
               construits a ce stade (registerAll vient apres). La validation
               a donc lieu a la LECTURE de chaque valeur, dans option() — le
               seul moment ou le mod existe et peut etre interroge.

               Conserver une valeur invalide sans la servir est volontaire :
               un config.json ecrit par une version plus recente du launcher
               porte peut-etre des reglages que cet arbre ne connait pas
               encore, et les effacer a la relecture les ferait disparaitre du
               fichier au premier lancement de l ancienne version. */
            optionsMods.clear();
            if (root.has("modsOptions") && root.get("modsOptions").isJsonObject()) {
                JsonObject opts = root.getAsJsonObject("modsOptions");
                for (String cle : opts.keySet()) {
                    try {
                        JsonObject o = opts.getAsJsonObject(cle);
                        Map<String, String> m = new HashMap<>();
                        for (String k : o.keySet()) {
                            /* Borne de longueur, ici et nulle part ailleurs :
                               ce fichier peut avoir ete edite a la main, et
                               une valeur d un mega-octet n a aucune raison
                               d entrer en memoire pour etre refusee ensuite. */
                            String v = o.get(k).getAsString();
                            if (v != null && v.length() <= 64) m.put(k, v);
                        }
                        if (!m.isEmpty()) optionsMods.put(cle, m);
                    } catch (RuntimeException ignored) {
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
                for (String cle : d.keySet()) {
                    try { descMods.put(cle, d.get(cle).getAsString()); }
                    catch (RuntimeException ignored) { }
                }
            }

            sections.clear();
            if (root.has("modsSections") && root.get("modsSections").isJsonArray()) {
                for (var e : root.getAsJsonArray("modsSections")) {
                    try {
                        JsonObject o = e.getAsJsonObject();
                        java.util.List<String> ids = new java.util.ArrayList<>();
                        for (var i : o.getAsJsonArray("ids")) ids.add(i.getAsString());
                        sections.add(new Section(
                            o.has("c") ? o.get("c").getAsString() : "",
                            o.has("n") ? o.get("n").getAsString() : "", ids));
                    } catch (RuntimeException ignored) {
                        /* Une section abimee n emporte pas les autres. */
                    }
                }
            }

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
                for (String cle : h.keySet()) {
                    try {
                        JsonObject o = h.getAsJsonObject(cle);
                        int x = o.get("x").getAsInt();
                        int y = o.get("y").getAsInt();
                        /* Le tableau des scores se range par ecart, negatif permis (ScoreboardMod.positionMin). */
                        final int min = "scoreboard".equals(cle) ? -HUD_MAX : 0;
                        if (x < min || y < min || x > HUD_MAX || y > HUD_MAX) continue;
                        positionsHud.put(cle, new int[] { x, y });

                        if (o.has("c")) {
                            int c = o.get("c").getAsInt();
                            if (c >= 0 && c <= 0xFFFFFF) couleursHud.put(cle, c);
                        }
                    } catch (RuntimeException ignored) {
                        /* Une entree abimee n emporte pas les autres. */
                    }
                }
            }

            /* Une liste absente ou illisible donne une liste vide :
               l'ecran multijoueur affiche alors son message « aucun
               serveur », ce qui est exact et lisible. Une entree abimee au
               milieu d'une liste saine ne doit pas emporter les autres —
               d'ou le try par element. */
            servers.clear();
            if (root.has("servers") && root.get("servers").isJsonArray()) {
                com.google.gson.JsonArray arr = root.getAsJsonArray("servers");
                for (int i = 0; i < arr.size(); i++) {
                    try {
                        String addr = arr.get(i).getAsString();
                        if (addr != null) {
                            addr = addr.trim();
                            /* Meme plafond que parseServerAddress cote
                               launcher (core/ServerAddress.js) : au-dela, ce
                               n'est pas une adresse mais une chaine egaree. */
                            if (addr.length() > 0 && addr.length() <= 260
                                    && !servers.contains(addr)) {
                                servers.add(addr);
                            }
                        }
                    } catch (RuntimeException ignored) {
                        EverGreenModsEntrypoint.LOGGER.warn(
                            "Entree de serveur illisible a l'index {} — ignoree.", i);
                    }
                }
            }

            /* Le pseudo du compte connecte.
             *
             * L'ecran EverGreen le lisait sur `client.player`, qui est NUL
             * tant qu'aucun monde n'est charge : depuis le menu principal, il
             * affichait donc « Joueur » a un joueur parfaitement identifie.
             * Le launcher, lui, connait ce pseudo — c'est meme lui qui le
             * donne au jeu. Il suffisait de le lire.
             *
             * Chaque etage est garde separement : un bloc `account` present
             * mais sans `name` ne doit pas faire perdre le reste de la
             * configuration. */
            pseudo = "";
            if (root.has("account") && root.get("account").isJsonObject()) {
                try {
                    JsonObject compte = root.getAsJsonObject("account");
                    if (compte.has("name")) pseudo = compte.get("name").getAsString();
                } catch (RuntimeException ignored) {
                    pseudo = "";
                }
            }

            long active = enabled.values().stream().filter(Boolean::booleanValue).count();
            EverGreenModsEntrypoint.LOGGER.info(
                "Configuration lue : {} mods declares, {} actifs.", enabled.size(), active);

        } catch (Exception e) {
            EverGreenModsEntrypoint.LOGGER.error(
                "Configuration illisible a {} — les mods restent eteints.", path, e);
        }
    }

    /* ------------------------------------------------------------------ */
    /* Reglage des mods EN JEU                                             */
    /* ------------------------------------------------------------------ */

    /** Tous les mods portes, dans l'ordre des sections de registerAll(). */
    public static java.util.List<String> modsConnus() {
        return new java.util.ArrayList<>(connus);
    }

    /** Le nom lisible, ou l'identifiant a defaut. */
    public static String nomMod(String modId) {
        String n = nomsMods.get(modId);
        return (n != null && !n.isEmpty()) ? n : modId;
    }

    /** Ce que ce mod fait, en une phrase, ou une chaine vide. */
    public static String descMod(String modId) {
        String d = descMods.get(modId);
        return d == null ? "" : d;
    }

    /**
     * Les mods groupes comme dans le launcher, ou une liste vide.
     *
     * Vide quand le launcher est plus ancien que cette information : l ecran
     * retombe alors sur la liste plate, qui reste juste.
     */
    public static java.util.List<Section> sections() {
        return java.util.Collections.unmodifiableList(sections);
    }

    /**
     * Le joueur peut-il regler ce mod depuis le jeu ?
     *
     * Non pour les modules d'identite : le menu, la cape, le repere dans la
     * liste des joueurs sont ce qui FAIT le client. Les rendre optionnels
     * n'avait pas de sens — un joueur qui achete une cape s'attend a la voir,
     * pas a devoir activer un mod pour cela.
     */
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
     * Allume ou eteint un mod, et tente de le retenir.
     *
     * Le reglage est applique IMMEDIATEMENT en memoire — HudRenderer relit
     * isEnabled() a chaque image, il n'y a donc rien a recharger. La
     * persistance, elle, passe par le launcher : les deux processus lisent le
     * meme config.json, et deux ecrivains sur un fichier dont le launcher
     * garde une copie en memoire feraient perdre au joueur, sans un mot, ce
     * qu'il vient de regler dans l'autre.
     *
     * @return vrai si le launcher a confirme l'avoir retenu
     */
    public static boolean setModEnabled(String modId, boolean actif) {
        if (!reglable(modId)) return false;
        enabled.put(modId, actif);
        return persister(modId, actif);
    }

    /**
     * Demande au launcher d'ecrire ce reglage.
     *
     * Synchrone, et c'est assume : l'appel part d'un clic dans un ecran qui
     * met le jeu en pause, avec un delai d'attente court. Le rendre
     * asynchrone obligerait a afficher un etat « en cours » pour une requete
     * qui aboutit en quelques millisecondes sur la boucle locale.
     */
    private static boolean persister(String modId, boolean actif) {
        String api = localApi();
        String jeton = localToken();
        if (api.isEmpty() || jeton.isEmpty()) return false;

        try {
            String corps = "{\"id\":\"" + modId + "\",\"enabled\":" + actif + "}";
            java.net.http.HttpRequest req =
                java.net.http.HttpRequest.newBuilder(
                        java.net.URI.create(api + "/v1/settings/mod"))
                    .timeout(java.time.Duration.ofSeconds(3))
                    .header("content-type", "application/json")
                    .header("X-EverGreen-Local", jeton)
                    .POST(java.net.http.HttpRequest.BodyPublishers.ofString(corps))
                    .build();

            java.net.http.HttpResponse<String> res =
                HTTP.send(req, java.net.http.HttpResponse.BodyHandlers.ofString());

            return res.statusCode() == 200;
        } catch (Exception e) {
            /* Le launcher ferme, ou son API locale non demarree. Le reglage
               reste applique pour CETTE partie et l'ecran le dit : annuler ce
               que le joueur vient de voir prendre effet serait plus deroutant
               que de le perdre au prochain demarrage. */
            return false;
        }
    }

    /**
     * Demande au launcher d'ajouter un serveur a SA liste, celle de l'onglet
     * Serveurs : il n'y a qu'une liste, le config.json du launcher. Rend null
     * si c'est fait, sinon le message a montrer au joueur.
     */
    public static String ajouterServeur(String adresse) {
        return envoyerServeur("/v1/settings/server", adresse, "Adresse refusee par le launcher.");
    }

    /** Demande au launcher de retirer un serveur de sa liste. Null si c'est fait. */
    public static String retirerServeur(String adresse) {
        return envoyerServeur("/v1/settings/server/remove", adresse,
                              "Ce serveur n'est plus dans la liste.");
    }

    /**
     * Envoi commun a l'ajout et au retrait. Synchrone, comme persister() : il
     * part d'un clic dans un ecran en pause, sur la boucle locale, avec un
     * delai court. On relit ensuite la configuration plutot que de modifier
     * la liste en memoire : c'est le launcher qui fait foi.
     */
    private static String envoyerServeur(String route, String adresse, String refus) {
        if (adresse == null || adresse.isBlank()) return "Adresse vide.";
        final String brut = adresse.trim();
        String api = localApi();
        String jeton = localToken();
        if (api.isEmpty() || jeton.isEmpty()) return "Launcher injoignable.";

        try {
            String corps = "{\"address\":\"" + echapper(brut) + "\"}";
            java.net.http.HttpRequest req =
                java.net.http.HttpRequest.newBuilder(java.net.URI.create(api + route))
                    .timeout(java.time.Duration.ofSeconds(3))
                    .header("content-type", "application/json")
                    .header("X-EverGreen-Local", jeton)
                    .POST(java.net.http.HttpRequest.BodyPublishers.ofString(corps))
                    .build();
            java.net.http.HttpResponse<String> res =
                HTTP.send(req, java.net.http.HttpResponse.BodyHandlers.ofString());

            int code = res.statusCode();
            if (code == 200) {
                loadConfig();
                return null;
            }
            if (code == 400) return refus;
            return "Le launcher a refuse (HTTP " + code + ").";
        } catch (Exception e) {
            return "Launcher injoignable.";
        }
    }

    /** Adresse de l'API locale du launcher, ou chaine vide. */
    public static String localApi() {
        return localApi;
    }

    /** Jeton qui authentifie nos appels a cette API. */
    public static String localToken() {
        return localToken;
    }

    /**
     * Jeton de presence, ou chaine vide.
     *
     * Le relais REFUSE l annonce sans lui (401). Vide signifie « on ne
     * peut pas s annoncer », pas « on s annonce anonymement ».
     */
    public static String presenceToken() {
        return presenceToken;
    }

    /**
     * Version du launcher, ou chaine vide.
     *
     * Vide signifie « le launcher ne l'a pas dite » : MarqueEverGreen
     * annonce alors le nom seul, jamais un numero invente.
     */
    public static String versionLauncher() {
        return versionLauncher;
    }

    /**
     * Les serveurs du launcher, dans l'ordre ou le joueur les a ranges.
     *
     * Copie defensive : l'appelant itere pendant que `loadConfig()` peut
     * relire le fichier.
     */
    public static java.util.List<String> servers() {
        return new java.util.ArrayList<>(servers);
    }

    /** Le pseudo du compte connecte, tel que le launcher le donne. */
    public static String pseudo() {
        return pseudo;
    }

    /** Adresse de l'API de presence, telle que reglee dans le launcher. */
    public static String apiEndpoint() {
        return apiEndpoint;
    }

    public static boolean isModEnabled(String modId) {
        /* Avant tout le reste : un mod sans effet ne doit pas se dire actif,
           meme si config.json le porte a true — regle faite dans le launcher
           avant que ce mod ne soit reconnu inerte, ou configuration recopiee
           d'une installation plus ancienne. */
        if (INDISPONIBLES.contains(modId)) return false;

        // Les modules d'identite ne consultent pas la configuration : ils
        // sont actifs meme si le fichier est absent, illisible, ou porte
        // une valeur a false heritee d'une version precedente.
        if (isAlwaysOn(modId)) return true;

        if (!loaded) {
            EverGreenModsEntrypoint.LOGGER.warn(
                "isModEnabled('{}') appele avant loadConfig().", modId);
        }
        return enabled.getOrDefault(modId, false);
    }

    /** Ce mod peut-il etre eteint depuis le launcher ? */
    private static boolean isAlwaysOn(String modId) {
        return ALWAYS_ON.contains(modId);
    }

    /* ------------------------------------------------------------------ */
    /* Enregistrement                                                      */
    /* ------------------------------------------------------------------ */

    /**
     * Construit un mod seulement s'il est actif.
     *
     * Le fournisseur differe la construction : sans lui, l'expression
     * new XxxMod() serait evaluee avant le test, et le constructeur de chaque
     * mod tournerait meme quand le mod est eteint. Plusieurs constructeurs
     * affectent un champ "instance" statique, si bien qu'un mod desactive se
     * retrouvait tout de meme cable aux mixins.
     */
    private static void reg(String id, Supplier<HudMod> factory) {
        /* Le mod est construit MEME s'il est eteint.
         *
         * Il y avait ici un « if (!isModEnabled(id)) return; ». C'etait
         * l'unique chose qui empechait de regler les mods EN JEU : un mod
         * eteint au demarrage n'existait pas en memoire, donc l'allumer en
         * cours de partie ne pouvait rien faire — il n'y avait rien a
         * allumer.
         *
         * Le filtre est de toute facon redondant : HudRenderer teste
         * `mod.isEnabled()` a chaque image ET a chaque battement. Un mod
         * eteint construit ne dessine rien et ne bat pas.
         *
         * CE QUE CELA COUTE, et qu'il faut assumer : la 1.21 emploie de
         * vraies KeyBinding Fabric, donc les raccourcis des mods eteints
         * apparaissent desormais dans l'ecran des commandes du jeu. C'est
         * un choix, pas un oubli — pouvoir assigner une touche avant
         * d'activer le mod vaut mieux qu'une liste qui change sous les
         * doigts. La 1.8.9 n'avait pas ce cout, ses mods lisant des touches
         * fixes par LWJGL. */
        connus.add(id);
        try {
            HudMod mod = factory.get();
            mod.registerKeys();
            if (!id.equals(mod.getModId())) {
                EverGreenModsEntrypoint.LOGGER.error(
                    "Incoherence : enregistre sous '{}' mais getModId() renvoie '{}'.",
                    id, mod.getModId());
            }
            mod.register();
        } catch (Exception e) {
            // Un mod qui explose a la construction ne doit pas empecher
            // les autres de se charger.
            EverGreenModsEntrypoint.LOGGER.error("Mod '{}' non charge.", id, e);
        }
    }

    /**
     * Applique les positions retenues aux mods deja construits.
     *
     * APRES registerAll, jamais pendant : un mod qui explose a la
     * construction n existe pas, et lui poser une position avant de savoir
     * s il existe demanderait de gerer ce cas deux fois.
     */
    public static void appliquerPositions() {
        for (Map.Entry<String, int[]> e : positionsHud.entrySet()) {
            HudMod mod = HudRenderer.parId(e.getKey());
            if (mod != null) mod.setPosition(e.getValue()[0], e.getValue()[1]);
        }
        for (Map.Entry<String, Integer> e : couleursHud.entrySet()) {
            HudMod mod = HudRenderer.parId(e.getKey());
            if (mod != null) mod.setColor(e.getValue());
        }
    }

    /**
     * Change la teinte d une information du HUD, et tente de la retenir.
     *
     * La POSITION voyage avec : la route en a besoin, et l envoyer evite
     * qu une couleur posee sans deplacement efface la position retenue.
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
    public static boolean setEchelle(int pourcents) {
        if (pourcents < ECHELLE_MIN) pourcents = ECHELLE_MIN;
        if (pourcents > ECHELLE_MAX) pourcents = ECHELLE_MAX;
        echelleHud = pourcents;

        /* Il faut un mod CONNU du launcher pour emprunter la route : on
           prend le premier enregistre, et on lui renvoie sa propre
           position inchangee. */
        for (String id : connus) {
            HudMod m = HudRenderer.parId(id);
            if (m == null) continue;
            final int[] place = positionAEnvoyer(id, m);
            return persisterHud(id, place[0], place[1], couleursHud.get(id), Integer.valueOf(pourcents));
        }
        return false;
    }

    public static boolean setCouleur(String modId, int couleur) {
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
        couleursHud.put(modId, couleur);
        final int[] place = positionAEnvoyer(modId, mod);
        return persisterHud(modId, place[0], place[1], couleur);
    }

    /**
     * Deplace une information du HUD, et tente de le retenir.
     *
     * Comme pour la bascule : le deplacement est applique IMMEDIATEMENT —
     * le joueur le voit sous sa souris — et la persistance passe par le
     * launcher. S il ne repond pas, la position vaut pour cette partie et
     * l ecran le dit, plutot que de sauter sous les doigts.
     *
     * @return vrai si le launcher a confirme l avoir retenue
     */
    public static boolean setPosition(String modId, int x, int y) {
        int[] p = poserPosition(modId, x, y);
        if (p == null) return false;
        /* La couleur deja choisie part avec : la route ecrit l entree
           entiere, et omettre la teinte l effacerait a chaque
           deplacement. */
        return persisterHud(modId, p[0], p[1], couleursHud.get(modId));
    }

    /**
     * Meme chose, mais l'ecriture part en ARRIERE-PLAN.
     *
     * Pour les gestes qui touchent tous les blocs d'un coup (Ranger,
     * Remettre) : la position est appliquee tout de suite, et les requetes
     * suivent sans figer le jeu. Rend vrai si le mod existe.
     */
    public static boolean setPositionEnArriere(String modId, int x, int y) {
        final int[] p = poserPosition(modId, x, y);
        if (p == null) return false;
        final Integer couleur = couleursHud.get(modId);
        try {
            ARRIERE.execute(() -> {
                if (!persisterHud(modId, p[0], p[1], couleur)) {
                    EverGreenModsEntrypoint.LOGGER.warn(
                        "Position de {} non enregistree (launcher injoignable).", modId);
                }
            });
        } catch (Exception e) {
            /* Executeur refuse (jeu en fermeture) : la position vaut pour
               cette partie, comme quand le launcher ne repond pas. */
        }
        return true;
    }

    /** Borne et applique une position en memoire. Null si le mod est inconnu. */
    private static int[] poserPosition(String modId, int x, int y) {
        HudMod mod = HudRenderer.parId(modId);
        if (mod == null) return null;
        final int min = mod.positionMin();
        if (x < min) x = min;
        if (y < min) y = min;
        if (x > HUD_MAX) x = HUD_MAX;
        if (y > HUD_MAX) y = HUD_MAX;

        mod.setPosition(x, y);
        int[] p = new int[] { x, y };
        positionsHud.put(modId, p);
        return p;
    }

    /* ------------------------------------------------------------------ */
    /* Reglages par mod                                                    */
    /* ------------------------------------------------------------------ */

    /** La declaration d un reglage donne, ou null si le mod ne l offre pas. */
    private static Reglage declaration(String modId, String cle) {
        HudMod mod = HudRenderer.parId(modId);
        if (mod == null || cle == null) return null;
        for (Reglage r : mod.reglages()) {
            if (cle.equals(r.cle)) return r;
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
           Servir une valeur qu aucun code ne reconnait reviendrait a laisser
           un fichier decider du comportement sans qu une seule ligne du
           programme ne l ait prevu. */
        if (r == null) return defaut;

        String v = r.normaliser(brut);
        return v == null ? defaut : v;
    }

    /**
     * Change un reglage, et tente de le retenir.
     *
     * Meme contrat que la bascule et le deplacement : applique IMMEDIATEMENT
     * — le joueur voit l effet — et persiste par le launcher. Rend false si
     * la valeur est refusee OU si elle n a pu etre ecrite.
     */
    public static boolean setOption(String modId, String cle, String valeur) {
        Reglage r = declaration(modId, cle);
        if (r == null) return false;

        String v = r.normaliser(valeur);
        if (v == null) return false;

        optionsMods.computeIfAbsent(modId, k -> new HashMap<>()).put(cle, v);
        return persisterOption(modId, cle, v);
    }

    private static boolean persisterOption(String modId, String cle, String valeur) {
        String api = localApi();
        String jeton = localToken();
        if (api.isEmpty() || jeton.isEmpty()) return false;

        try {
            /* Les trois sont echappes, pas seulement la valeur. L identifiant
               et la cle viennent du code — ils tiennent dans [a-z0-9_] par
               construction — mais une garde qui depend de la provenance de
               son argument n en est pas une : il suffit d un appelant de plus
               pour qu elle cesse d etre vraie, sans que rien ne le signale. */
            String corps = "{\"id\":\"" + echapper(modId) + "\",\"k\":\"" + echapper(cle)
                         + "\",\"v\":\"" + echapper(valeur) + "\"}";
            java.net.http.HttpRequest req =
                java.net.http.HttpRequest.newBuilder(
                        java.net.URI.create(api + "/v1/settings/mod-option"))
                    .timeout(java.time.Duration.ofSeconds(3))
                    .header("content-type", "application/json")
                    .header("X-EverGreen-Local", jeton)
                    .POST(java.net.http.HttpRequest.BodyPublishers.ofString(corps))
                    .build();

            java.net.http.HttpResponse<String> res =
                HTTP.send(req, java.net.http.HttpResponse.BodyHandlers.ofString());
            return res.statusCode() == 200;
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * Echappe ce qui irait casser le JSON construit a la main.
     *
     * Les valeurs sont bornees a l autre bout — l API refuse les caracteres
     * de controle et plafonne la longueur — mais le corps est assemble par
     * concatenation ici, et une valeur portant un guillemet produirait un
     * JSON invalide que le launcher rejetterait sans dire pourquoi.
     */
    private static String echapper(String s) {
        return s == null ? "" : s.replace("\\", "\\\\").replace("\"", "\\\"");
    }

    /**
     * Change l echelle des MENUS, et tente de la retenir.
     *
     * Meme route que l echelle du HUD : c est le meme geste, et une deuxieme
     * route pour un entier serait une deuxieme garde a tenir a jour. Le
     * launcher les range a part, parce qu elles ne mesurent pas la meme
     * chose.
     */
    public static boolean setEchelleMenus(int pourcents) {
        fr.evergreen.mods.screen.Echelle.setPourcents(pourcents);
        final int pose = fr.evergreen.mods.screen.Echelle.pourcents();

        for (String id : connus) {
            HudMod m = HudRenderer.parId(id);
            if (m == null) continue;
            final int[] place = positionAEnvoyer(id, m);
            return persisterHud(id, place[0], place[1], couleursHud.get(id),
                                null, Integer.valueOf(pose));
        }
        return false;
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

    private static boolean persisterHud(String modId, int x, int y, Integer couleur) {
        return persisterHud(modId, x, y, couleur, null, null);
    }

    private static boolean persisterHud(String modId, int x, int y,
                                        Integer couleur, Integer echelle) {
        return persisterHud(modId, x, y, couleur, echelle, null);
    }

    private static boolean persisterHud(String modId, int x, int y, Integer couleur,
                                        Integer echelle, Integer echelleMenus) {
        String api = localApi();
        String jeton = localToken();
        if (api.isEmpty() || jeton.isEmpty()) return false;

        try {
            String corps = "{\"id\":\"" + modId + "\",\"x\":" + x
                         + ",\"y\":" + y
                         + (couleur == null ? "" : ",\"c\":" + couleur)
                         + (echelle == null ? "" : ",\"e\":" + echelle)
                         + (echelleMenus == null ? "" : ",\"m\":" + echelleMenus) + "}";
            java.net.http.HttpRequest req =
                java.net.http.HttpRequest.newBuilder(
                        java.net.URI.create(api + "/v1/settings/hud"))
                    .timeout(java.time.Duration.ofSeconds(3))
                    .header("content-type", "application/json")
                    .header("X-EverGreen-Local", jeton)
                    .POST(java.net.http.HttpRequest.BodyPublishers.ofString(corps))
                    .build();

            java.net.http.HttpResponse<String> res =
                HTTP.send(req, java.net.http.HttpResponse.BodyHandlers.ofString());

            return res.statusCode() == 200;
        } catch (Exception e) {
            return false;
        }
    }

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
        reg("hitdelay",     HitDelayMod::new);
        reg("hitcolor",     HitColorMod::new);
        reg("damagetint",   DamageTintMod::new);

        /* --- Confort de jeu --- */
        reg("togglesprint", ToggleSprintMod::new);
        reg("togglesneak",  ToggleSneakMod::new);
        reg("freelook",     FreelookMod::new);
        reg("zoom",         ZoomMod::new);
        reg("motionblur",   MotionBlurMod::new);
        reg("hurtcam",      HurtCamMod::new);
        reg("noblind",      NoBlindMod::new);
        reg("glint",        GlintMod::new);
        reg("autotext",     AutoTextMod::new);

        /* --- Interface --- */
        reg("invhud",       InventoryHudMod::new);
        reg("potionhud",    PotionHudMod::new);
        reg("tooltip",      ItemTooltipMod::new);
        reg("chat",         ChatMod::new);
        reg("nametag",      NametagMod::new);
        reg("selfnametag",  EtiquetteSoiMod::new);
        reg("scoreboard",   ScoreboardMod::new);
        reg("hudfond",      HudFondMod::new);
        reg("playerhealth", VieJoueursMod::new);
        reg("hitboxes",     HitboxesMod::new);
        reg("mediaplayer",  MediaPlayerMod::new);
        reg("nickhider",    NickHiderMod::new);
        reg("removeparticles", RemoveParticlesMod::new);
        reg("pvpmode", PvpModeMod::new);
        reg("bossbar",      BossBarMod::new);
        reg("tabeditor",    TabEditorMod::new);
        reg("itemphysics",  ItemPhysicsMod::new);

        reg("titlescreen",  TitleScreenMod::new);
        reg("cosmeticcape", CosmeticCapeMod::new);
        reg("cosmeticfx",   CosmeticParticlesMod::new);
        reg("cosmeticcrosshair", CosmeticCrosshairMod::new);
        reg("cosmetickill", CosmeticKillEffectMod::new);
        reg("cosmeticemote", CosmeticEmoteMod::new);

        /* --- Divers --- */
        reg("screenshot",   ScreenshotUploaderMod::new);
        reg("replay",       ReplayModMod::new);
    }
}
