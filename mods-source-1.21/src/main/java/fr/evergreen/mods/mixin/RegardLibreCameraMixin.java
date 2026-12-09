package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.FreelookMod;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.render.Camera;
import net.minecraft.entity.Entity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Redirect;

/**
 * Regard libre, cote camera : Camera.update oriente la vue d'apres
 * getYaw(tickDelta)/getPitch(tickDelta) de l'entite suivie. Pendant le regard
 * libre, et pour le joueur seulement, ces lectures rendent l'angle du mod.
 * Le recul de la vue exterieure (moveBy, clipToSpace) suit ensuite ce nouvel
 * angle de lui-meme.
 */
@Mixin(Camera.class)
public class RegardLibreCameraMixin {

    private static boolean evergreen$libre(Entity e) {
        try {
            return FreelookMod.regardLibre() && e == MinecraftClient.getInstance().player;
        } catch (Throwable t) {
            return false;
        }
    }

    @Redirect(method = "update", require = 0,
        at = @At(value = "INVOKE", target = "Lnet/minecraft/entity/Entity;getYaw(F)F"))
    private float evergreen$yaw(Entity e, float tickDelta) {
        return evergreen$libre(e) ? FreelookMod.camYaw() : e.getYaw(tickDelta);
    }

    @Redirect(method = "update", require = 0,
        at = @At(value = "INVOKE", target = "Lnet/minecraft/entity/Entity;getPitch(F)F"))
    private float evergreen$pitch(Entity e, float tickDelta) {
        return evergreen$libre(e) ? FreelookMod.camPitch() : e.getPitch(tickDelta);
    }
}
