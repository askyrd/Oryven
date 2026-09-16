package fr.evergreen.mods.mixin;

import fr.evergreen.mods.MarqueEverGreen;
import net.minecraft.client.network.ClientPlayNetworkHandler;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Redirect;

/**
 * Annonce EverGreen aux serveurs, plutot que « fabric ».
 *
 * ------------------------------------------------------------------------
 * Ou exactement
 * ------------------------------------------------------------------------
 *
 * A la connexion, `ClientPlayNetworkHandler.onGameJoin` construit une charge
 * utile sur le canal « MC|Brand ». Le releve du jar mappe montre la sequence
 * exacte :
 *
 *     194: new           CustomPayloadC2SPacket
 *     198: ldc_w         "MC|Brand"
 *     211: invokestatic  ClientBrandRetriever.getClientModName()
 *     214: invokevirtual PacketByteBuf.writeString(String)
 *     217: invokespecial CustomPayloadC2SPacket.<init>(String, PacketByteBuf)
 *
 * C'est l'appel de l'offset 211 qu'on redirige. Pas la classe
 * `ClientBrandRetriever` elle-meme : Fabric Loader fournit la sienne a la
 * place de celle du jeu, et les classes du chargeur ne sont pas
 * transformables. Le SITE D'APPEL, lui, est du code de Minecraft.
 *
 * ------------------------------------------------------------------------
 * Pourquoi un Redirect, et pas un paquet de plus
 * ------------------------------------------------------------------------
 *
 * On aurait pu laisser le paquet d'origine partir et en envoyer un second
 * avec la bonne marque, en pariant que le serveur garde le dernier. C'est un
 * pari : rien ne l'impose, certains gardent le premier, et le joueur se
 * retrouverait avec une marque qui depend du serveur.
 *
 * Rediriger l'appel ne laisse qu'un seul paquet partir, avec la bonne
 * valeur. Aucune ambiguite a l'arrivee.
 *
 * `require = 0` : une cible manquee ne doit jamais empecher Minecraft de
 * demarrer. La marque redevient « fabric », le jeu se lance.
 */
@Mixin(ClientPlayNetworkHandler.class)
public class ClientBrandMixin {

    @Redirect(
        method = "onGameJoin",
        at = @At(
            value = "INVOKE",
            target = "Lnet/minecraft/client/ClientBrandRetriever;"
                   + "getClientModName()Ljava/lang/String;"),
        require = 0)
    private String evergreen$marque() {
        try {
            return MarqueEverGreen.nom();
        } catch (Throwable t) {
            /* Cette valeur part dans le premier paquet de la connexion : une
               erreur ici empecherait de rejoindre un serveur. Le repli est
               la marque d'origine. */
            return "fabric";
        }
    }
}
