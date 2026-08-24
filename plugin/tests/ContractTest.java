/**
 * Verifie que l'analyseur du plugin lit correctement ce que l'API produit
 * reellement.
 *
 * Les reponses ci-dessous ne sont pas inventees : elles sont capturees en
 * interrogeant le serveur Node, puis rejouees ici. C'est le seul moyen de
 * s'assurer que les deux moities du systeme s'accordent, puisqu'elles sont
 * ecrites dans deux langages et testees separement.
 */
import fr.evergreen.plugin.PresenceCodec;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

public class ContractTest {

    static int fails = 0;

    static void ok(boolean cond, String label) {
        System.out.println((cond ? "  ok     " : "  ECHEC  ") + label);
        if (!cond) fails++;
    }

    public static void main(String[] args) throws Exception {

        System.out.println("\n=== Reponses reelles de l'API ===");

        // Capturees par tests/capture.sh
        String withUsers = Files.readString(Path.of(args[0])).trim();
        String empty     = Files.readString(Path.of(args[1])).trim();

        List<String> parsed = PresenceCodec.extractUsers(withUsers);
        ok(parsed.size() == 2, "deux uuid lus dans la reponse reelle : " + parsed.size());
        ok(parsed.get(0).matches("[0-9a-f-]{36}"), "format d'uuid preserve : " + parsed.get(0));

        ok(PresenceCodec.extractUsers(empty).isEmpty(),
           "reponse sans utilisateur -> liste vide");

        System.out.println("\n=== Robustesse de l'analyseur ===");

        ok(PresenceCodec.extractUsers(null).isEmpty(), "entree nulle");
        ok(PresenceCodec.extractUsers("").isEmpty(), "chaine vide");
        ok(PresenceCodec.extractUsers("pas du json").isEmpty(), "texte quelconque");
        ok(PresenceCodec.extractUsers("{\"count\":0}").isEmpty(), "champ users absent");
        ok(PresenceCodec.extractUsers("{\"users\":[").isEmpty(), "tableau non ferme");
        ok(PresenceCodec.extractUsers("{\"users\":[]}").isEmpty(), "tableau vide");
        ok(PresenceCodec.extractUsers("{\"users\":[   ]}").isEmpty(), "tableau d'espaces");

        List<String> spaced = PresenceCodec.extractUsers(
            "{ \"users\" : [ \"aaa\" , \"bbb\" ] }");
        ok(spaced.size() == 2 && spaced.get(1).equals("bbb"),
           "espaces autour des valeurs toleres");

        System.out.println("\n=== Normalisation d'adresse ===");

        ok(PresenceCodec.trimSlash("http://x/").equals("http://x"), "barre finale retiree");
        ok(PresenceCodec.trimSlash("http://x///").equals("http://x"), "barres multiples");
        ok(PresenceCodec.trimSlash("  http://x  ").equals("http://x"), "espaces retires");
        ok(PresenceCodec.trimSlash(null).isEmpty(), "entree nulle");
        ok(PresenceCodec.trimSlash("http://x").equals("http://x"), "adresse deja propre");

        System.out.println("\n=== Aller-retour de diffusion ===");

        java.util.Set<java.util.UUID> set = new java.util.HashSet<>();
        set.add(java.util.UUID.fromString("11111111-1111-4111-8111-111111111111"));
        set.add(java.util.UUID.fromString("22222222-2222-4222-8222-222222222222"));

        byte[] wire = PresenceCodec.encodeBroadcast(set);
        java.util.Set<java.util.UUID> back = PresenceCodec.decodeBroadcast(wire);
        ok(back.equals(set), "encodage puis decodage rend le meme ensemble");

        ok(PresenceCodec.decodeBroadcast(new byte[0]).isEmpty(), "charge vide");
        ok(PresenceCodec.decodeBroadcast(null).isEmpty(), "charge nulle");
        ok(PresenceCodec.decodeBroadcast("abc,,def".getBytes()).isEmpty(),
           "valeurs invalides ecartees sans exception");

        java.util.Set<java.util.UUID> mixed = PresenceCodec.decodeBroadcast(
            ("11111111-1111-4111-8111-111111111111,pas-un-uuid").getBytes());
        ok(mixed.size() == 1, "une valeur abimee n'invalide pas les autres : " + mixed.size());

        ok(PresenceCodec.encodeBroadcast(null).length == 0, "ensemble nul -> charge vide");

        System.out.println("\n=== Construction de la requete ===");

        String body = PresenceCodec.buildCheckBody(set, 500);
        ok(body.startsWith("{\"uuids\":[") && body.endsWith("]}"), "forme attendue : " + body.substring(0, 12) + "...");
        ok(PresenceCodec.extractUsers(body.replace("uuids", "users")).size() == 2,
           "corps relu par notre propre analyseur");

        java.util.List<java.util.UUID> many = new java.util.ArrayList<>();
        for (int i = 0; i < 20; i++) many.add(java.util.UUID.randomUUID());
        ok(PresenceCodec.extractUsers(
             PresenceCodec.buildCheckBody(many, 5).replace("uuids", "users")).size() == 5,
           "plafond respecte");

        ok(PresenceCodec.buildCheckBody(null, 10).equals("{\"uuids\":[]}"), "entree nulle");

        System.out.println();
        System.out.println(fails == 0 ? "Tous les tests passent" : fails + " test(s) en echec");
        System.exit(fails == 0 ? 0 : 1);
    }
}
