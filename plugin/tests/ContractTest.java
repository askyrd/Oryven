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
import fr.evergreen.plugin.LicenceGuard;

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

        /* ---------------------------------------------------------------- *
         * Revue groupee : lecture de la reponse de /v1/access
         *
         * Le plugin n'embarque pas d'analyseur JSON : il delimite le bloc de
         * chaque UUID en comptant les accolades. Ce qui doit tenir, c'est
         * qu'un bloc ne deborde jamais sur le suivant — sinon le verdict
         * d'un joueur s'appliquerait a un autre, ce qui en expulserait un
         * qui n'a rien demande.
         * ---------------------------------------------------------------- */
        System.out.println("\n=== Lecture de la revue groupee ===");

        String a = "11111111-1111-4111-8111-111111111111";
        String b = "22222222-2222-4222-8222-222222222222";
        String c = "33333333-3333-4333-8333-333333333333";

        String lot = "{\"ok\":true,\"results\":{"
            + "\"" + a + "\":{\"licensed\":true,\"banned\":false,\"motif\":null},"
            + "\"" + b + "\":{\"licensed\":false,\"banned\":true,\"motif\":\"triche\"},"
            + "\"" + c + "\":{\"licensed\":false,\"banned\":false,\"motif\":null}}}";

        String blocA = LicenceGuard.blocDe(lot, a);
        String blocB = LicenceGuard.blocDe(lot, b);
        String blocC = LicenceGuard.blocDe(lot, c);

        ok(blocA != null && LicenceGuard.champBooleen(blocA, "licensed"),
           "le premier joueur est lu comme licencie");
        ok(blocA != null && !LicenceGuard.champBooleen(blocA, "banned"),
           "et son bloc ne deborde pas sur le banni qui suit");
        ok(blocB != null && LicenceGuard.champBooleen(blocB, "banned"),
           "le deuxieme est lu comme banni");
        ok(blocB != null && "triche".equals(LicenceGuard.champTexte(blocB, "motif")),
           "avec son motif : " + (blocB == null ? "-" : LicenceGuard.champTexte(blocB, "motif")));
        ok(blocC != null && !LicenceGuard.champBooleen(blocC, "licensed")
                         && !LicenceGuard.champBooleen(blocC, "banned"),
           "le troisieme n'est ni licencie ni banni");

        ok(LicenceGuard.blocDe(lot, "44444444-4444-4444-8444-444444444444") == null,
           "un joueur absent de la reponse rend null, jamais un verdict par defaut");

        /* Accolades imbriquees : le comptage doit tenir, sinon le bloc est
           tronque et les champs qui suivent sont perdus. */
        String imbrique = "{\"results\":{\"" + a + "\":{\"licensed\":true,\"extra\":{\"x\":1},"
                        + "\"banned\":false}}}";
        String blocI = LicenceGuard.blocDe(imbrique, a);
        ok(blocI != null && blocI.endsWith("}") && LicenceGuard.champBooleen(blocI, "licensed"),
           "un objet imbrique ne tronque pas le bloc");

        /* Revue du 07/12/2026 (S3) : une accolade dans une chaine (motif de
           bannissement) ne compte pas, guillemet echappe compris. */
        String chaine = "{\"results\":{\"" + a + "\":{\"banned\":true,\"motif\":\"a } \\\" {\"},"
                      + "\"" + b + "\":{\"licensed\":true,\"banned\":false}}}";
        String blocS = LicenceGuard.blocDe(chaine, a);
        ok(blocS != null && blocS.endsWith("\"}") && !blocS.contains("\"licensed\":true"),
           "une accolade dans une chaine ne coupe ni ne prolonge le bloc : " + blocS);

        ok(LicenceGuard.blocDe(null, a) == null, "entree nulle");
        ok(LicenceGuard.blocDe("{\"results\":{}}", a) == null, "resultats vides");
        ok(LicenceGuard.blocDe("{\"" + a + "\":", a) == null, "reponse tronquee");

        /* ---------------------------------------------------------------- *
         * Signature des verdicts
         *
         * Le point le plus fragile de tout le dispositif : la chaine signee
         * est reconstruite des DEUX cotes, en JavaScript et en Java. Un
         * separateur de plus, un ordre different, un booleen ecrit
         * autrement, et plus aucune signature ne concorde — le serveur se
         * fermerait alors a tout le monde, sans que rien n'indique pourquoi.
         *
         * Les vecteurs ci-dessous sont produits par le vrai code du Worker
         * (tests/helpers/relais-reference.mjs) et rejoues ici. C'est le seul
         * moyen de verifier que les deux moities s'accordent, puisqu'elles
         * sont ecrites dans deux langages et testees separement.
         * ---------------------------------------------------------------- */
        System.out.println("\n=== Signature des verdicts ===");

        String secret = Files.readString(Path.of(args[2])).trim();
        String[] vect = Files.readString(Path.of(args[3])).trim().split("\n");

        int concordent = 0;
        for (String ligne : vect) {
            // nonce \t uuid \t licensed \t banned \t emisA \t signature-attendue
            String[] ch = ligne.split("\t");
            if (ch.length != 6) continue;
            String calcule = LicenceGuard.hmac(secret, LicenceGuard.chaineSignee(
                ch[0], ch[1], "1".equals(ch[2]), "1".equals(ch[3]), ch[4]));
            if (calcule.equals(ch[5])) concordent++;
            else System.out.println("      ecart sur " + ch[1] + " : " + calcule + " != " + ch[5]);
        }
        ok(vect.length > 0 && concordent == vect.length,
           "les " + vect.length + " signatures du Worker sont reproduites a l'identique : "
           + concordent + "/" + vect.length);

        /* La chaine elle-meme, pour que l'ecart soit lisible si un jour il
           apparait — comparer deux HMAC ne dit jamais OU ils divergent. */
        ok(LicenceGuard.chaineSignee("abc", "11111111-1111-4111-8111-111111111111", true, false, "1700000000000")
             .equals("v1|abc|11111111-1111-4111-8111-111111111111|1|0|1700000000000"),
           "forme canonique : " + LicenceGuard.chaineSignee("abc", "u", true, false, "1"));

        /* Une signature ne doit valoir que pour SON nonce, SON joueur et
           SON verdict. Chaque variation doit casser la verification —
           sinon le rejeu redevient possible. */
        String base = LicenceGuard.hmac(secret,
            LicenceGuard.chaineSignee("n1", "u1", true, false, "1700000000000"));
        ok(!base.equals(LicenceGuard.hmac(secret,
            LicenceGuard.chaineSignee("n2", "u1", true, false, "1700000000000"))),
           "changer le nonce change la signature");
        ok(!base.equals(LicenceGuard.hmac(secret,
            LicenceGuard.chaineSignee("n1", "u2", true, false, "1700000000000"))),
           "changer le joueur change la signature");
        ok(!base.equals(LicenceGuard.hmac(secret,
            LicenceGuard.chaineSignee("n1", "u1", false, false, "1700000000000"))),
           "passer de licencie a non licencie change la signature");
        ok(!base.equals(LicenceGuard.hmac(secret,
            LicenceGuard.chaineSignee("n1", "u1", true, false, "1700000000001"))),
           "changer l'horodatage change la signature");
        ok(!base.equals(LicenceGuard.hmac("autre-cle",
            LicenceGuard.chaineSignee("n1", "u1", true, false, "1700000000000"))),
           "sans la bonne cle, la signature ne peut pas etre produite");

        ok(LicenceGuard.egalConstant("abc", "abc"), "comparaison constante : egaux");
        ok(!LicenceGuard.egalConstant("abc", "abd"), "comparaison constante : differents");
        ok(!LicenceGuard.egalConstant("abc", "ab"), "comparaison constante : longueurs differentes");
        ok(!LicenceGuard.egalConstant(null, "abc"), "comparaison constante : null");

        System.out.println("\n=== Lecture d'un champ numerique ===");
        ok("1700000000000".equals(LicenceGuard.champNombre("{\"emis_a\":1700000000000}", "emis_a")),
           "emis_a lu sans guillemets");
        ok(LicenceGuard.champNombre("{\"emis_a\":\"x\"}", "emis_a") == null,
           "une valeur non numerique rend null");
        ok(LicenceGuard.champNombre("{}", "emis_a") == null, "champ absent");

        System.out.println();
        System.out.println(fails == 0 ? "Tous les tests passent" : fails + " test(s) en echec");
        System.exit(fails == 0 ? 0 : 1);
    }
}
