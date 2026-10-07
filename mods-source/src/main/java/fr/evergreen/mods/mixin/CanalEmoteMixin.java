package fr.evergreen.mods.mixin;

import fr.evergreen.mods.EmoteReseau;
import net.minecraft.client.network.ClientPlayNetworkHandler;
import net.minecraft.network.packet.s2c.play.CustomPayloadS2CPacket;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Ecoute le canal des emotes.
 *
 * ------------------------------------------------------------------------
 * Pourquoi un mixin et non l'API de Fabric
 * ------------------------------------------------------------------------
 *
 * Aucun module de fabric-api republie par LegacyFabric n'est utilisable dans
 * cet arbre : leurs classes referencent un intermediary perime et le
 * compilateur echoue avant meme de lire notre code (voir build.gradle).
 * `ClientPlayNetworking` n'existe donc pas ici. Le paquet, lui, existe depuis
 * toujours — on l'intercepte la ou le client le traite.
 *
 * ------------------------------------------------------------------------
 * HEAD, pas cancellable
 * ------------------------------------------------------------------------
 *
 * On REGARDE passer le paquet, on ne le detourne pas. Vanilla ignore
 * poliment un canal qu'il ne connait pas, et les autres mods qui ecoutent
 * doivent le recevoir aussi. Annuler ici reviendrait a decider pour eux.
 *
 * `require = 0` : si la cible disparait, l'emote cesse d'etre partagee et
 * rien d'autre ne change. Refuser de charger le mod entier pour une
 * decoration serait sans commune mesure — c'est la regle de tous les mixins
 * de ce paquet.
 *
 * ------------------------------------------------------------------------
 * Le fil
 * ------------------------------------------------------------------------
 *
 * Cette methode tourne sur le fil de NETTY. On ne lit pas le monde et on ne
 * pose aucune particule : on range l'identifiant, et le mod le reprend a son
 * battement. Voir EmoteReseau.
 */
@Mixin(ClientPlayNetworkHandler.class)
public class CanalEmoteMixin {

    @Inject(method = "onCustomPayload", at = @At("HEAD"), require = 0)
    private void evergreen$emoteRecue(CustomPayloadS2CPacket paquet, CallbackInfo ci) {
        try {
            if (paquet == null || !EmoteReseau.CANAL.equals(paquet.getChannel())) return;

            net.minecraft.util.PacketByteBuf corps = paquet.getPayload();
            /* Un octet de version, deux longs d'identifiant : dix-sept au
               total. Moins, et le message est tronque ; on ne lit pas un
               tampon dont on n'a pas verifie qu'il contient ce qu'on va y
               prendre — readLong leverait sur le fil reseau. */
            if (corps == null || corps.readableBytes() < 17) return;

            byte version = corps.readByte();
            long haut = corps.readLong();
            long bas = corps.readLong();
            EmoteReseau.recevoir(version, new java.util.UUID(haut, bas));

        } catch (Throwable t) {
            /* Un message mal forme vient du RESEAU : il ne doit jamais
               remonter jusqu'a la boucle de paquets, qui couperait la
               connexion. */
        }
    }
}
