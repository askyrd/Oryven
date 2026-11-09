package fr.evergreen.mods.mixin;

import fr.evergreen.mods.MarqueEverGreen;
import net.minecraft.client.network.ClientLoginNetworkHandler;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Redirect;

/**
 * Annonce EverGreen aux serveurs, plutot que « fabric ».
 *
 * ------------------------------------------------------------------------
 * Ou exactement — et pourquoi ce n'est PAS la meme cible qu'en 1.8.9
 * ------------------------------------------------------------------------
 *
 * L'arbre 1.8.9 redirige le meme appel dans
 * `ClientPlayNetworkHandler.onGameJoin` : la marque y partait une fois la
 * partie rejointe. Depuis la 1.20.2, la connexion passe par une phase de
 * CONFIGURATION avant la phase de jeu, et la marque part la — donc plus tot,
 * et depuis une autre classe. Recopier la cible de la 1.8.9 aurait produit
 * un mixin qui ne s'applique jamais, silencieusement, puisque `require = 0`
 * autorise justement une cible manquee.
 *
 * La cible vient donc du jar mappe de la 1.21.11 (yarn 1.21.11+build.6,
 * celui-la meme que ce build emploie), dans
 * `ClientLoginNetworkHandler.onSuccess` :
 *
 *     112: invokevirtual ClientConnection.send(Packet)        <- EnterConfiguration
 *     122: invokevirtual ClientConnection.transitionOutbound(NetworkState)
 *     129: new           CustomPayloadC2SPacket
 *     133: new           BrandCustomPayload
 *     137: invokestatic  ClientBrandRetriever.getClientModName()
 *
 * C'est l'appel de l'offset 137 qu'on redirige. Pas la classe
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
 * demarrer. La marque redevient « fabric », le jeu se lance. C'est pour cela
 * que ce fichier porte le releve ci-dessus plutot qu'une cible plausible :
 * la garde qui rend l'echec inoffensif rend aussi l'echec MUET.
 */
@Mixin(ClientLoginNetworkHandler.class)
public class ClientBrandMixin {

    @Redirect(
        method = "onSuccess",
        at = @At(
            value = "INVOKE",
            target = "Lnet/minecraft/client/ClientBrandRetriever;"
                   + "getClientModName()Ljava/lang/String;"),
        require = 0)
    private String evergreen$marque() {
        try {
            return MarqueEverGreen.nom();
        } catch (Throwable t) {
            /* Cette valeur part dans les premiers paquets de la connexion :
               une erreur ici empecherait de rejoindre un serveur. Le repli
               est la marque d'origine. */
            return "fabric";
        }
    }
}
