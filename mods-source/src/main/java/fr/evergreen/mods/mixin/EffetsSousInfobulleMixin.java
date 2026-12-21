package fr.evergreen.mods.mixin;

import fr.evergreen.mods.TooltipVu;
import net.minecraft.client.gui.screen.ingame.InventoryScreen;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Dans l'inventaire, les effets de potion sont dessines APRES le reste, donc par-dessus l'infobulle d'un objet :
 * le nom de l'objet disparaissait derriere. Quand une infobulle vient d'etre dessinee, on saute les effets.
 */
@Mixin(InventoryScreen.class)
public class EffetsSousInfobulleMixin {

    @Inject(method = "drawStatusEffects()V", at = @At("HEAD"), cancellable = true, require = 0)
    private void evergreen$sousInfobulle(CallbackInfo ci) {
        if (TooltipVu.recent()) ci.cancel();
    }
}
