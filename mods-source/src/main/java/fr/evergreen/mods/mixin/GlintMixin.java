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
 * Releve dans le jar mappe 1.8.9 (build 604) : ItemStack.hasEnchantmentGlint()Z
 * est ce que le rendu interroge (objet tenu, inventaire, objet au sol, armure).
 * La repondre « non » retire la brillance sans toucher aux enchantements : ils
 * restent dans le NBT, agissent, et apparaissent dans l'infobulle.
 *
 * Le descripteur est ecrit en entier : la classe porte deux surcharges de ce
 * nom dans la famille Item/ItemStack, et on ne vise que celle sans argument.
 */
@Mixin(ItemStack.class)
public class GlintMixin {

    @Inject(method = "hasEnchantmentGlint()Z", at = @At("HEAD"), cancellable = true, require = 0)
    private void evergreen$sansBrillance(CallbackInfoReturnable<Boolean> cir) {
        try {
            if (GlintMod.actif()) cir.setReturnValue(false);
        } catch (Throwable t) {
            // un reglage illisible ne doit jamais changer le rendu
        }
    }
}
