package fr.evergreen.mods;

import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayNetworking;
import net.fabricmc.fabric.api.networking.v1.PayloadTypeRegistry;
import net.minecraft.network.RegistryByteBuf;
import net.minecraft.network.codec.PacketCodec;
import net.minecraft.network.packet.CustomPayload;
import net.minecraft.util.Identifier;

import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

/**
 * Reception des diffusions du plugin Paper.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier existe
 * ------------------------------------------------------------------------
 *
 * Le plugin emettait jusqu'ici sur un canal que personne n'ecoutait : sa
 * diffusion ne servait a rien. Sans recepteur, le plugin n'apportait
 * strictement aucun benefice au badge, et le client interrogeait l'API en
 * boucle meme sur un serveur equipe.
 *
 * ------------------------------------------------------------------------
 * Le repli est le point important
 * ------------------------------------------------------------------------
 *
 * L'API reseau de Fabric a beaucoup change entre versions, et ce fichier est
 * celui dont la conformite est la moins sure de tout le projet. Il est donc
 * concu pour que son echec soit sans consequence : si aucune diffusion
 * n'arrive — plugin absent, canal refuse, code errone — le client continue
 * simplement d'interroger l'API lui-meme, comme avant. La fonction reste
 * entiere, seule l'economie de requetes est perdue.
 *
 * C'est la raison pour laquelle le sondage n'est jamais coupe, seulement
 * ralenti : couper franchement rendrait toute erreur ici fatale au badge.
 */
public final class EverGreenNetworking {

    /** Doit correspondre exactement au canal du plugin. */
    private static final String NAMESPACE = "evergreen";
    private static final String PATH = "presence";

    private static volatile long lastBroadcast = 0;

    private EverGreenNetworking() {
    }

    /**
     * Charge utile : la liste brute telle que le plugin l'envoie.
     *
     * Le format est volontairement trivial — des identifiants separes par des
     * virgules, en UTF-8. Un format binaire compact ferait gagner quelques
     * octets et couterait un encodeur et un decodeur a maintenir des deux
     * cotes, dans deux langages differents.
     */
    public record PresencePayload(byte[] data) implements CustomPayload {

        public static final CustomPayload.Id<PresencePayload> ID =
            new CustomPayload.Id<>(Identifier.of(NAMESPACE, PATH));

        public static final PacketCodec<RegistryByteBuf, PresencePayload> CODEC =
            PacketCodec.of(
                (payload, buf) -> buf.writeByteArray(payload.data()),
                buf -> new PresencePayload(buf.readByteArray()));

        @Override
        public CustomPayload.Id<? extends CustomPayload> getId() {
            return ID;
        }
    }

    /**
     * Declare le canal et pose le recepteur.
     *
     * Toute erreur est avalee : un echec d'enregistrement ne doit pas
     * empecher le mod de se charger, puisque le sondage direct fonctionne
     * sans lui.
     */
    public static void register() {
        try {
            PayloadTypeRegistry.playS2C().register(PresencePayload.ID, PresencePayload.CODEC);

            ClientPlayNetworking.registerGlobalReceiver(PresencePayload.ID,
                (payload, context) -> handle(payload.data()));

            /* La derniere diffusion appartient au serveur QUI l'a envoyee.
               Sans cette remise a zero, passer d'un serveur equipe du plugin
               a un autre qui ne l'est pas laissait croire trois minutes que
               le plugin parlait encore. */
            ClientPlayConnectionEvents.JOIN.register((handler, sender, client) -> lastBroadcast = 0);
            ClientPlayConnectionEvents.DISCONNECT.register((handler, client) -> lastBroadcast = 0);

            EverGreenModsEntrypoint.LOGGER.info(
                "Canal {}:{} enregistre — les serveurs equipes du plugin "
                + "eviteront au client d'interroger l'API.", NAMESPACE, PATH);

        } catch (Throwable t) {
            // Throwable et non Exception : une API absente leve NoSuchMethodError
            // ou NoClassDefFoundError, qui ne sont pas des Exception.
            EverGreenModsEntrypoint.LOGGER.warn(
                "Canal de presence non enregistre — le client interrogera "
                + "l'API directement.", t);
        }
    }

    /**
     * Decode une diffusion.
     *
     * Public et sans dependance a Minecraft, pour etre confrontee directement
     * a l'encodeur du plugin. Les deux moities vivent dans des projets
     * separes, compiles independamment : sans un test qui les met face a
     * face, rien ne garantit qu'elles parlent le meme langage.
     *
     * Toute valeur illisible est ecartee individuellement — une entree abimee
     * ne doit pas vider la liste et faire disparaitre tous les reperes.
     */
    private static Set<UUID> decodeBroadcast(byte[] raw) {
        Set<UUID> out = new HashSet<>();
        if (raw == null || raw.length == 0) return out;

        String text = new String(raw, StandardCharsets.UTF_8);
        for (String part : text.split(",")) {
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

    private static void handle(byte[] raw) {
        try {
            Set<UUID> fresh = decodeBroadcast(raw);
            lastBroadcast = System.currentTimeMillis();
            EverGreenPresence.acceptBroadcast(fresh);
        } catch (Exception e) {
            EverGreenModsEntrypoint.LOGGER.warn("Diffusion de presence illisible", e);
        }
    }

    /**
     * Un plugin alimente-t-il ce client en ce moment ?
     *
     * La fenetre est large : le plugin ne diffuse qu'au changement de liste,
     * et une partie calme peut rester plusieurs minutes sans nouvelle. La
     * juger trop courte relancerait le sondage sans raison.
     */
    public static boolean pluginActive() {
        return lastBroadcast > 0 && System.currentTimeMillis() - lastBroadcast < 180000;
    }

}
