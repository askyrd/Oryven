package fr.evergreen.mods.mixin;

import net.minecraft.client.network.ServerInfo;
import net.minecraft.client.option.ServerList;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Crash des packs de textures serveur : accepter le pack tuait le jeu
 * (NullPointerException dans ServerList.updateServerListEntry, ligne 92).
 *
 * Quand on rejoint un serveur sans passer par la liste multijoueur (le
 * launcher lance le jeu avec « --server »), le jeu n'a AUCUNE fiche de
 * serveur : getCurrentServerEntry() rend null. Or, apres la reponse au pack,
 * le jeu appelle updateServerListEntry(null) sans rien verifier, et lit
 * null.name. Sans fiche, il n'y a rien a enregistrer : on laisse le pack
 * se telecharger et on ignore l'enregistrement.
 */
@Mixin(ServerList.class)
public class ServerListMixin {

    @Inject(method = "updateServerListEntry", at = @At("HEAD"), cancellable = true, require = 0)
    private static void evergreen$sansFiche(ServerInfo info, CallbackInfo ci) {
        if (info == null || info.name == null || info.address == null) ci.cancel();
    }
}
