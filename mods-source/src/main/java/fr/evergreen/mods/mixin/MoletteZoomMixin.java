package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.ZoomMod;
import net.minecraft.entity.player.PlayerInventory;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * La molette regle le zoom, et rien d'autre, tant qu'on zoome.
 *
 * ZoomMod lit la molette par Mouse.getDWheel() pour changer le grossissement.
 * Mais le jeu, lui, lit les evenements de souris de son cote, et faisait
 * defiler la barre d'objets du meme cran : on changeait d'arme en reglant sa
 * lunette. On annule donc le defilement de la barre pendant le zoom.
 *
 * `require = 0` : si la cible venait a manquer, la barre defile comme avant
 * — le defaut d'origine — plutot que d'empecher le jeu de demarrer.
 */
@Mixin(PlayerInventory.class)
public class MoletteZoomMixin {

    @Inject(method = "scrollInHotbar", at = @At("HEAD"), cancellable = true, require = 0)
    private void evergreen$molettePourLeZoom(int crans, CallbackInfo ci) {
        try {
            ZoomMod zoom = ZoomMod.instance;
            if (zoom != null && zoom.isEnabled() && zoom.isZooming()) ci.cancel();
        } catch (Throwable ignore) {
            /* Throwable : une API absente leve une Error, et elle remonterait
               dans la boucle d'entree du jeu. La barre defile, simplement. */
        }
    }
}
