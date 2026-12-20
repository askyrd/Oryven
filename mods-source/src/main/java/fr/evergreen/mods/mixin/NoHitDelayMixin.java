package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.NoHitDelayMod;
import net.minecraft.client.MinecraftClient;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * doAttack() refuse de frapper tant que attackCooldown > 0 (10 battements
 * poses apres un clic dans le vide). On le remet a zero en tete de methode :
 * le clic suivant passe immediatement.
 */
@Mixin(MinecraftClient.class)
public abstract class NoHitDelayMixin {

    @Shadow private int attackCooldown;

    @Inject(method = "doAttack", at = @At("HEAD"), require = 0)
    private void evergreen$sansDelai(CallbackInfo ci) {
        try {
            if (NoHitDelayMod.actif()) this.attackCooldown = 0;
        } catch (Throwable ignore) {
        }
    }
}
