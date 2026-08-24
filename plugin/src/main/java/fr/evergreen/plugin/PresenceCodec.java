package fr.evergreen.plugin;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * Lecture et ecriture du format d'echange avec l'API.
 *
 * Classe separee du plugin a dessein : elle ne touche a rien de Bukkit et se
 * teste donc sans serveur, sans plugin charge et sans reseau. C'est la seule
 * partie du plugin dont le comportement peut etre verifie ici, il vaut donc
 * la peine qu'elle soit isolable.
 *
 * L'analyse est faite a la main plutot qu'avec une bibliotheque JSON. La
 * forme des reponses est fixe et vient de notre propre API ; ajouter Gson ou
 * Jackson exposerait a un conflit de version avec ceux que le serveur charge
 * deja, ce qui est une source classique de plugins qui refusent de demarrer.
 */
public final class PresenceCodec {

    private PresenceCodec() {
    }

    /**
     * Construit le corps de la requete d'interrogation.
     *
     * @param uuids  identifiants a verifier
     * @param max    nombre maximal transmis ; au-dela la requete deviendrait
     *               volumineuse et l'API la tronquerait de toute facon
     */
    public static String buildCheckBody(Collection<UUID> uuids, int max) {
        StringBuilder sb = new StringBuilder("{\"uuids\":[");
        int n = 0;
        if (uuids != null) {
            for (UUID u : uuids) {
                if (u == null) continue;
                if (n >= max) break;
                if (n > 0) sb.append(',');
                sb.append('"').append(u).append('"');
                n++;
            }
        }
        return sb.append("]}").toString();
    }

    /**
     * Extrait le tableau "users" d'une reponse.
     *
     * Renvoie une liste vide sur toute entree inexploitable — nulle, tronquee,
     * ou d'une autre forme. Lever une exception ici ferait tomber la tache de
     * synchronisation a chaque reponse inattendue.
     */
    public static List<String> extractUsers(String json) {
        List<String> out = new ArrayList<>();
        if (json == null) return out;

        int key = json.indexOf("\"users\"");
        if (key < 0) return out;

        int open = json.indexOf('[', key);
        if (open < 0) return out;

        int close = json.indexOf(']', open);
        if (close < 0) return out;

        String inner = json.substring(open + 1, close);
        if (inner.isBlank()) return out;

        for (String part : inner.split(",")) {
            String v = part.trim().replace("\"", "");
            if (!v.isEmpty()) out.add(v);
        }
        return out;
    }

    /**
     * Convertit les valeurs textuelles en identifiants.
     *
     * Une valeur malformee est ecartee individuellement : une seule entree
     * abimee ne doit pas vider la liste entiere et faire disparaitre tous les
     * reperes du serveur.
     */
    public static Set<UUID> toUuids(List<String> raw) {
        Set<UUID> out = new java.util.HashSet<>();
        if (raw == null) return out;
        for (String s : raw) {
            try {
                out.add(UUID.fromString(s));
            } catch (IllegalArgumentException ignored) {
                // valeur ecartee
            }
        }
        return out;
    }

    /** Encode la liste diffusee aux clients sur le canal du plugin. */
    public static byte[] encodeBroadcast(Set<UUID> uuids) {
        StringBuilder sb = new StringBuilder();
        if (uuids != null) {
            for (UUID u : uuids) {
                if (u == null) continue;
                if (sb.length() > 0) sb.append(',');
                sb.append(u);
            }
        }
        return sb.toString().getBytes(StandardCharsets.UTF_8);
    }

    /** Decode ce que le client recoit. Symetrique de encodeBroadcast. */
    public static Set<UUID> decodeBroadcast(byte[] payload) {
        Set<UUID> out = new java.util.HashSet<>();
        if (payload == null || payload.length == 0) return out;

        String s = new String(payload, StandardCharsets.UTF_8);
        for (String part : s.split(",")) {
            String v = part.trim();
            if (v.isEmpty()) continue;
            try {
                out.add(UUID.fromString(v));
            } catch (IllegalArgumentException ignored) {
                // valeur ecartee
            }
        }
        return out;
    }

    /** Retire les barres obliques finales et les espaces d'une adresse. */
    public static String trimSlash(String s) {
        if (s == null) return "";
        String t = s.trim();
        while (t.endsWith("/")) t = t.substring(0, t.length() - 1);
        return t;
    }
}
