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
        "tabbadge",           // repere dans la liste des joueurs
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
        "hitcolor",    // render() et tick() vides
        "replay",      // chronometre sans enregistrement
        "screenshot"   // journalise, ne capture pas
    );

    private static final Map<String, Boolean> enabled = new HashMap<>();

    /* Tous les identifiants portes, dans l'ordre d'enregistrement.
       Une LISTE et non un ensemble : l'ordre des sections de registerAll
       est celui que l'ecran en jeu affiche, et un ensemble le perdrait. */
    private static final java.util.List<String> connus = new java.util.ArrayList<>();

    /* Les noms lisibles, tels que le launcher les connait. Le mod n'a pas
       a tenir sa propre table : elle divergerait du catalogue au premier
       mod renomme, et c'est l'ecran en jeu qui afficherait l'ancien nom. */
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

       Quatre-vingts par defaut : visiblement plus petit que vanilla des
       le premier lancement, sans rien avoir a regler. */
    public static final int ECHELLE_MIN = 50;
    public static final int ECHELLE_MAX = 150;
    private static int echelleHud = 80;

    private static final Map<String, Integer> couleursHud = new HashMap<>();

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
            if (root.has("localApi")) {
                try { localApi = root.get("localApi").getAsString(); }
                catch (RuntimeException ignored) { localApi = ""; }
            }
            if (root.has("localToken")) {
                try { localToken = root.get("localToken").getAsString(); }
                catch (RuntimeException ignored) { localToken = ""; }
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
            if (root.has("modsHudEchelle")) {
                try {
                    int e = root.get("modsHudEchelle").getAsInt();
                    if (e >= ECHELLE_MIN && e <= ECHELLE_MAX) echelleHud = e;
                } catch (RuntimeException ignore) {
                    /* Valeur abimee : on garde le defaut. */
                }
            }

            positionsHud.clear();
            if (root.has("modsHud") && root.get("modsHud").isJsonObject()) {
                JsonObject h = root.getAsJsonObject("modsHud");
                for (String cle : h.keySet()) {
                    try {
                        JsonObject o = h.getAsJsonObject(cle);
                        int x = o.get("x").getAsInt();
                        int y = o.get("y").getAsInt();
                        if (x < 0 || y < 0 || x > 8192 || y > 8192) continue;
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
            && !ALWAYS_ON.contains(modId)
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

            java.net.http.HttpResponse<String> res = java.net.http.HttpClient.newBuilder()
                .connectTimeout(java.time.Duration.ofSeconds(3))
                .build()
                .send(req, java.net.http.HttpResponse.BodyHandlers.ofString());

            return res.statusCode() == 200;
        } catch (Exception e) {
            /* Le launcher ferme, ou son API locale non demarree. Le reglage
               reste applique pour CETTE partie et l'ecran le dit : annuler ce
               que le joueur vient de voir prendre effet serait plus deroutant
               que de le perdre au prochain demarrage. */
            return false;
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
        if (ALWAYS_ON.contains(modId)) return true;

        if (!loaded) {
            EverGreenModsEntrypoint.LOGGER.warn(
                "isModEnabled('{}') appele avant loadConfig().", modId);
        }
        return enabled.getOrDefault(modId, false);
    }

    /** Ce mod peut-il etre eteint depuis le launcher ? */
    public static boolean isAlwaysOn(String modId) {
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
            return persisterHud(id, m.getX(), m.getY(), couleursHud.get(id), Integer.valueOf(pourcents));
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
        return persisterHud(modId, mod.getX(), mod.getY(), couleur);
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
        HudMod mod = HudRenderer.parId(modId);
        if (mod == null) return false;
        if (x < 0) x = 0;
        if (y < 0) y = 0;
        if (x > 8192) x = 8192;
        if (y > 8192) y = 8192;

        mod.setPosition(x, y);
        positionsHud.put(modId, new int[] { x, y });
        /* La couleur deja choisie part avec : la route ecrit l entree
           entiere, et omettre la teinte l effacerait a chaque
           deplacement. */
        return persisterHud(modId, x, y, couleursHud.get(modId));
    }

    private static boolean persisterHud(String modId, int x, int y, Integer couleur) {
        return persisterHud(modId, x, y, couleur, null);
    }

    private static boolean persisterHud(String modId, int x, int y,
                                        Integer couleur, Integer echelle) {
        String api = localApi();
        String jeton = localToken();
        if (api.isEmpty() || jeton.isEmpty()) return false;

        try {
            String corps = "{\"id\":\"" + modId + "\",\"x\":" + x
                         + ",\"y\":" + y
                         + (couleur == null ? "" : ",\"c\":" + couleur)
                         + (echelle == null ? "" : ",\"e\":" + echelle) + "}";
            java.net.http.HttpRequest req =
                java.net.http.HttpRequest.newBuilder(
                        java.net.URI.create(api + "/v1/settings/hud"))
                    .timeout(java.time.Duration.ofSeconds(3))
                    .header("content-type", "application/json")
                    .header("X-EverGreen-Local", jeton)
                    .POST(java.net.http.HttpRequest.BodyPublishers.ofString(corps))
                    .build();

            java.net.http.HttpResponse<String> res = java.net.http.HttpClient.newBuilder()
                .connectTimeout(java.time.Duration.ofSeconds(3))
                .build()
                .send(req, java.net.http.HttpResponse.BodyHandlers.ofString());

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
        reg("hitdelay",     HitDelayMod::new);
        reg("hitcolor",     HitColorMod::new);
        reg("damagetint",   DamageTintMod::new);

        /* --- Confort de jeu --- */
        reg("togglesprint", ToggleSprintMod::new);
        reg("togglesneak",  ToggleSneakMod::new);
        reg("freelook",     FreelookMod::new);
        reg("zoom",         ZoomMod::new);
        reg("motionblur",   MotionBlurMod::new);
        reg("autotext",     AutoTextMod::new);

        /* --- Interface --- */
        reg("invhud",       InventoryHudMod::new);
        reg("potionhud",    PotionHudMod::new);
        reg("tooltip",      ItemTooltipMod::new);
        reg("chat",         ChatMod::new);
        reg("nametag",      NametagMod::new);
        reg("selfnametag",  EtiquetteSoiMod::new);
        reg("scoreboard",   ScoreboardMod::new);
        reg("bossbar",      BossBarMod::new);
        reg("tabeditor",    TabEditorMod::new);
        reg("itemphysics",  ItemPhysicsMod::new);

        reg("tabbadge",     TabBadgeMod::new);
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
