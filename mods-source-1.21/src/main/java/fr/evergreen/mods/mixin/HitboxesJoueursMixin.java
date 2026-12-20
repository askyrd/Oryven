package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.HitboxesMod;
import net.minecraft.client.render.debug.EntityHitboxDebugRenderer;
import net.minecraft.entity.Entity;
import net.minecraft.entity.player.PlayerEntity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Reglage « joueurs seulement » : les autres entites ne sont pas tracees. */
@Mixin(EntityHitboxDebugRenderer.class)
public class HitboxesJoueursMixin {

    @Inject(method = "drawHitbox", at = @At("HEAD"), cancellable = true, require = 0)
    private void evergreen$joueurs(Entity entite, float tickProgress, boolean b, CallbackInfo ci) {
        try {
            if (HitboxesMod.actif() && HitboxesMod.joueursSeulement()
                && !(entite instanceof PlayerEntity)) {
                ci.cancel();
            }
        } catch (Throwable ignore) {
        }
    }
}
