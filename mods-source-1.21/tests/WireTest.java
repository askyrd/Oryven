/**
 * Confronte l'encodeur du plugin au decodeur du client.
 *
 * Les deux vivent dans des projets separes, compiles independamment et
 * livres dans deux jars differents. Rien dans le compilateur ne garantit
 * qu'ils s'accordent : seul un test qui les met face a face le peut.
 *
 * Ce test compile les deux et fait circuler des donnees de l'un a l'autre.
 */
import fr.evergreen.mods.EverGreenNetworking;
import fr.evergreen.plugin.PresenceCodec;

import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

public class WireTest {

    static int fails = 0;

    static void ok(boolean c, String label) {
        System.out.println((c ? "  ok     " : "  ECHEC  ") + label);
        if (!c) fails++;
    }

    public static void main(String[] args) {

        System.out.println("\n=== Plugin encode -> client decode ===");

        Set<UUID> sent = new HashSet<>();
        for (int i = 0; i < 5; i++) sent.add(UUID.randomUUID());

        byte[] wire = PresenceCodec.encodeBroadcast(sent);
        Set<UUID> received = EverGreenNetworking.decodeBroadcast(wire);

        ok(received.equals(sent), "5 identifiants traversent intacts : " + received.size() + "/5");

        System.out.println("\n=== Cas limites ===");

        ok(EverGreenNetworking.decodeBroadcast(
             PresenceCodec.encodeBroadcast(new HashSet<>())).isEmpty(),
           "ensemble vide");

        Set<UUID> one = new HashSet<>();
        one.add(UUID.fromString("11111111-1111-4111-8111-111111111111"));
        ok(EverGreenNetworking.decodeBroadcast(
             PresenceCodec.encodeBroadcast(one)).equals(one),
           "un seul identifiant, sans virgule");

        ok(EverGreenNetworking.decodeBroadcast(null).isEmpty(), "charge nulle");
        ok(EverGreenNetworking.decodeBroadcast(new byte[0]).isEmpty(), "charge vide");

        System.out.println("\n=== Resistance a la corruption ===");

        byte[] corrupt = "11111111-1111-4111-8111-111111111111,,,abc,".getBytes();
        Set<UUID> partial = EverGreenNetworking.decodeBroadcast(corrupt);
        ok(partial.size() == 1,
           "une valeur valide survit a des voisines abimees : " + partial.size());

        System.out.println("\n=== Volume ===");

        Set<UUID> many = new HashSet<>();
        for (int i = 0; i < 300; i++) many.add(UUID.randomUUID());
        byte[] big = PresenceCodec.encodeBroadcast(many);
        ok(EverGreenNetworking.decodeBroadcast(big).equals(many),
           "300 identifiants, " + big.length + " octets");

        // Les messages de plugin de Bukkit sont plafonnes a 32 767 octets.
        ok(big.length < 32767, "sous le plafond de Bukkit : " + big.length + " octets");

        System.out.println();
        System.out.println(fails == 0 ? "Tous les tests passent" : fails + " test(s) en echec");
        System.exit(fails == 0 ? 0 : 1);
    }
}
