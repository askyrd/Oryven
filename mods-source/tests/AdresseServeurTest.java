import fr.evergreen.mods.screen.AdresseServeur;

/**
 * Le decoupage d'une adresse de serveur, exerce pour de vrai.
 *
 * Ce test existe parce que le launcher s'est deja fait avoir exactement
 * ici : un simple split(":") coupe a CHAQUE deux-points, pas seulement a
 * celui du port, et « [::1]:25565 » donnait un hote egal a « [ ». La
 * connexion paraissait alors simplement injoignable — aucun message,
 * aucune trace, rien qui pointe vers l'analyse de l'adresse.
 *
 * Le mod refait ce decoupage de son cote, en Java, pour la liste de
 * serveurs en jeu. Les deux implantations doivent tomber d'accord : les
 * cas ci-dessous sont ceux de tests/server-address.test.js, rejoues ici.
 */
public class AdresseServeurTest {

    static int fails = 0;

    static void ok(boolean c, String label) {
        System.out.println((c ? "  ok     " : "  ECHEC  ") + label);
        if (!c) fails++;
    }

    static void hote(String addr, String attendu) {
        String r = AdresseServeur.hote(addr);
        boolean bon = attendu == null ? r == null : attendu.equals(r);
        ok(bon, "hote(\"" + addr + "\") = " + r + (bon ? "" : "  [attendu : " + attendu + "]"));
    }

    static void port(String addr, int attendu) {
        int r = AdresseServeur.port(addr);
        ok(r == attendu, "port(\"" + addr + "\") = " + r + (r == attendu ? "" : "  [attendu : " + attendu + "]"));
    }

    public static void main(String[] args) {
        System.out.println("\n=== Adresses ordinaires ===");
        hote("mc.evergreen.fr", "mc.evergreen.fr");
        port("mc.evergreen.fr", 25565);
        hote("mc.evergreen.fr:25565", "mc.evergreen.fr");
        port("mc.evergreen.fr:25565", 25565);
        hote("play.exemple.net:19132", "play.exemple.net");
        port("play.exemple.net:19132", 19132);

        System.out.println("\n=== IPv4 ===");
        hote("192.168.1.10", "192.168.1.10");
        port("192.168.1.10:25566", 25566);

        System.out.println("\n=== IPv6 : le cas qui avait casse le launcher ===");
        /* Forme RFC 3986. Un split(":") naif rendait ici l'hote « [ » et
           le port 1] — les deux faux, sans que rien ne le signale. */
        hote("[::1]:25565", "::1");
        port("[::1]:25565", 25565);
        hote("[2001:db8::1]:25577", "2001:db8::1");
        port("[2001:db8::1]:25577", 25577);

        // Sans port : les crochets restent la forme correcte.
        hote("[::1]", "::1");
        port("[::1]", 25565);

        /* IPv6 ecrite sans crochets : aucun port n'y est extractible sans
           ambiguite — le dernier « : » pourrait appartenir a l'adresse.
           L'adresse entiere est donc l'hote, et le port reste le defaut.
           C'est exactement ce que fait le launcher. */
        hote("2001:db8::1", "2001:db8::1");
        port("2001:db8::1", 25565);

        System.out.println("\n=== Entrees degenerees ===");
        hote(null, null);
        port(null, 25565);
        hote("", null);
        hote("   ", null);
        hote("[]:25565", null);
        hote("[:25565", null);
        hote("]:25565", null);
        hote(":25565", null);

        System.out.println("\n=== Ports illisibles ou hors plage ===");
        /* On ne refuse pas : on retombe sur le defaut, comme le client
           Minecraft lui-meme. Refuser priverait le joueur d'une connexion
           qui aurait tres bien pu aboutir. */
        port("mc.exemple.fr:", 25565);
        port("mc.exemple.fr:abc", 25565);
        port("mc.exemple.fr:0", 25565);
        port("mc.exemple.fr:65536", 25565);
        port("mc.exemple.fr:-1", 25565);
        port("mc.exemple.fr:65535", 65535);
        port("mc.exemple.fr:1", 1);

        System.out.println("\n=== Espaces autour ===");
        hote("  mc.exemple.fr:25565  ", "mc.exemple.fr");
        port("  mc.exemple.fr:25565  ", 25565);

        System.out.println("\n=== Nom affiche ===");
        ok("Mc.evergreen.fr".equals(AdresseServeur.nomAffiche("mc.evergreen.fr:25565")),
           "nomAffiche retire le port et met une majuscule");
        ok("::1".equals(AdresseServeur.nomAffiche("[::1]:25565")),
           "une IPv6 reste lisible telle quelle : " + AdresseServeur.nomAffiche("[::1]:25565"));
        /* Une adresse inexploitable doit s'afficher telle quelle plutot que
           de disparaitre : le joueur doit pouvoir voir ce qui cloche pour
           le corriger dans le launcher. */
        ok("[]:25565".equals(AdresseServeur.nomAffiche("[]:25565")),
           "une adresse illisible reste affichee : " + AdresseServeur.nomAffiche("[]:25565"));

        System.out.println("\n--- Erreurs ---");
        System.out.println(fails == 0 ? "  aucune" : "  " + fails);
        if (fails > 0) System.exit(1);
    }
}
