package fr.evergreen.mods;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Ce que le joueur POSSEDE, et pas seulement ce qu'il porte.
 *
 * ------------------------------------------------------------------------
 * Ce qui manquait
 * ------------------------------------------------------------------------
 *
 * Le jeu ne recevait que `equipped.json` : l'ecran Cosmetiques ne pouvait
 * donc montrer qu'une piece par emplacement — celle qu'on porte. Un joueur
 * avec dix-neuf pieces achetees en voyait UNE, et rien ne lui disait
 * pourquoi.
 *
 * L'ecran l'assumait en commentaire : lister le coffre « demanderait de
 * transmettre tout le catalogue au jeu ». Il l'etait deja. `catalogue.json`
 * est ecrit a chaque lancement, pese dix-huit kilo-octets et porte les deux
 * cent quatre-vingt-douze pieces — il ne manquait que la liste de celles qui
 * appartiennent au joueur.
 *
 * ------------------------------------------------------------------------
 * Pourquoi le launcher dit aussi ce qui est RENDU
 * ------------------------------------------------------------------------
 *
 * L'ecran tenait sa propre liste des emplacements dessines en jeu, ecrite a
 * la main. Elle a cesse d'etre vraie des que l'animation, le halo et le
 * compagnon ont recu leur rendu : l'ecran continuait d'annoncer qu'un
 * compagnon achete ne s'affiche pas. Une troisieme copie d'une liste qui
 * vit deja dans le launcher et dans le mod.
 *
 * Le launcher la transmet desormais. Une seule source, et elle appartient a
 * celui qui decide.
 */
public final class CoffreEverGreen {

    /** Une piece du catalogue, telle que le launcher la decrit. */
    /* `tex` a ete ajoute le 04/10. Le catalogue le porte depuis toujours —
       cent trente-cinq fichiers poses par le launcher sous textures/ — mais
       cet arbre cessait de le lire a l'analyse, et l'ecran des cosmetiques ne
       pouvait donc montrer que des noms. L'arbre 1.8.9, lui, le gardait. */
    public record Piece(String id, String slot, String style, String nom, String tex) {

        /** Vrai si cette piece a une texture a montrer. */
        public boolean aTexture() {
            return tex != null && !tex.isEmpty();
        }
    }

    private static final Map<String, Piece> index = new HashMap<>();
    private static final List<String> possedees = new ArrayList<>();
    private static final Set<String> rendus = new HashSet<>();

    private static boolean charge = false;

    private CoffreEverGreen() {
    }

    /* ------------------------------------------------------------------ */

    public static void load() {
        charge = true;
        index.clear();
        possedees.clear();
        rendus.clear();

        Path base = CosmeticState.baseDir();
        if (base == null) return;

        Path fichier = base.resolve("catalogue.json");
        if (!Files.isReadable(fichier)) {
            /* Cas normal quand le jeu est lance sans passer par le launcher.
               L'ecran affichera un coffre vide en le DISANT, plutot que de
               laisser croire a une perte. */
            EverGreenModsEntrypoint.LOGGER.info(
                "Coffre EverGreen : {} absent.", fichier);
            return;
        }

        try {
            String brut = Files.readString(fichier, StandardCharsets.UTF_8);
            JsonObject racine = JsonParser.parseString(brut).getAsJsonObject();

            if (racine.has("pieces") && racine.get("pieces").isJsonObject()) {
                JsonObject pieces = racine.getAsJsonObject("pieces");
                for (String id : pieces.keySet()) {
                    try {
                        JsonObject o = pieces.getAsJsonObject(id);
                        index.put(id, new Piece(id,
                            texte(o, "slot"), texte(o, "style"), texte(o, "n"),
                            texte(o, "tex")));
                    } catch (RuntimeException ignore) {
                        // Une entree abimee n'empeche pas les autres.
                    }
                }
            }

            if (racine.has("owned") && racine.get("owned").isJsonArray()) {
                for (var e : racine.getAsJsonArray("owned")) {
                    try {
                        String id = e.getAsString();
                        /* Une piece possedee mais ABSENTE du catalogue existe
                           reellement : des styles retires d'une version a
                           l'autre restent dans le coffre du joueur. On ne
                           l'affiche pas — on ne saurait ni la nommer ni la
                           dessiner — mais on ne casse rien pour autant. */
                        if (index.containsKey(id)) possedees.add(id);
                    } catch (RuntimeException ignore) {
                    }
                }
            }

            if (racine.has("rendus") && racine.get("rendus").isJsonArray()) {
                for (var e : racine.getAsJsonArray("rendus")) {
                    try {
                        rendus.add(e.getAsString());
                    } catch (RuntimeException ignore) {
                    }
                }
            }

            EverGreenModsEntrypoint.LOGGER.info(
                "Coffre EverGreen : {} piece(s) au catalogue, {} possedee(s).",
                index.size(), possedees.size());

        } catch (Exception e) {
            EverGreenModsEntrypoint.LOGGER.warn(
                "catalogue.json illisible — le coffre restera vide.", e);
        }
    }

    private static String texte(JsonObject o, String cle) {
        try {
            return o.has(cle) && !o.get(cle).isJsonNull() ? o.get(cle).getAsString() : "";
        } catch (RuntimeException e) {
            return "";
        }
    }

    /* ------------------------------------------------------------------ */

    private static void assurer() {
        if (!charge) load();
    }

    /** Les pieces possedees, groupees par emplacement, dans l'ordre du catalogue. */
    public static Map<String, List<Piece>> parEmplacement() {
        assurer();

        /* LinkedHashMap : l'ordre d'insertion est celui du catalogue, donc le
           meme que dans la boutique. Un ordre qui change d'une ouverture a
           l'autre obligerait a relire toute la liste a chaque fois. */
        Map<String, List<Piece>> out = new LinkedHashMap<>();
        for (String id : possedees) {
            Piece p = index.get(id);
            if (p == null || p.slot() == null || p.slot().isEmpty()) continue;
            out.computeIfAbsent(p.slot(), k -> new ArrayList<>()).add(p);
        }
        return out;
    }

    public static int nombrePossedees() {
        assurer();
        return possedees.size();
    }

    public static Piece piece(String id) {
        assurer();
        return id == null ? null : index.get(id);
    }

    /**
     * Cet emplacement est-il dessine en jeu ?
     *
     * Vrai par defaut quand le launcher n'a rien dit — catalogue absent,
     * version anterieure a cette information. Annoncer « pas rendu » sans le
     * savoir ferait chercher une panne la ou il n'y en a pas ; l'inverse
     * laisse au pire une piece muette, ce qui est le cas d'avant.
     */
    /**
     * Ou se voit une piece, en trois mots.
     *
     * ------------------------------------------------------------------------
     * Ce qu'une carte de boutique ne disait pas
     * ------------------------------------------------------------------------
     *
     * Elle portait un nom, une rarete et un prix. « Empreintes Foudre, rare,
     * 440 EC » ne dit ni ce que ca fait ni ou ca se voit — et c'est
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
    public static String ouCaSeVoit(String slot) {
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

    public static boolean estRendu(String slot) {
        assurer();
        return rendus.isEmpty() || rendus.contains(slot);
    }

    public static Set<String> emplacementsRendus() {
        assurer();
        return Collections.unmodifiableSet(rendus);
    }
}
