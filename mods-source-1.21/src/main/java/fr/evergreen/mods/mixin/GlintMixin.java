package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.GlintMod;
import net.minecraft.item.ItemStack;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Glint : la brillance des objets enchantes.
 *
 * Releve dans le jar mappe 1.21.11 (build 6) : ItemStack.hasGlint()Z est ce
 * que le rendu interroge (objet tenu, inventaire, objet au sol, armure). La
 * repondre « non » retire la brillance sans toucher aux enchantements : ils
 * restent dans les composants de l'objet, agissent, et apparaissent dans
 * l'infobulle.
 */
@Mixin(ItemStack.class)
public class GlintMixin {

    @Inject(method = "hasGlint()Z", at = @At("HEAD"), cancellable = true, require = 0)
    private void evergreen$sansBrillance(CallbackInfoReturnable<Boolean> cir) {
        try {
            if (GlintMod.actif()) cir.setReturnValue(false);
        } catch (Throwable t) {
            // un reglage illisible ne doit jamais changer le rendu
        }
    }
}
