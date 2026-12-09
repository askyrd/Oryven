package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.FreelookMod;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.render.GameRenderer;
import net.minecraft.entity.Entity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Redirect;

/**
 * Regard libre, cote camera : transformCamera oriente la vue d'apres les
 * champs yaw/pitch (et prevYaw/prevPitch pour l'interpolation) de l'entite
 * suivie. Pendant le regard libre, et pour le joueur seulement, ces lectures
 * rendent l'angle du mod a la place.
 *
 * L'angle du mod change a chaque image (voir RegardLibreMixin) : pas besoin
 * d'interpoler, prev et courant rendent la meme valeur.
 */
@Mixin(GameRenderer.class)
public class RegardLibreCameraMixin {

    private static boolean evergreen$libre(Entity e) {
        try {
            return FreelookMod.regardLibre() && e == MinecraftClient.getInstance().player;
        } catch (Throwable t) {
            return false;
        }
    }

    @Redirect(method = "transformCamera", require = 0,
        at = @At(value = "FIELD", target = "Lnet/minecraft/entity/Entity;yaw:F", opcode = 180))
    private float evergreen$yaw(Entity e) {
        return evergreen$libre(e) ? FreelookMod.camYaw() : e.yaw;
    }

    @Redirect(method = "transformCamera", require = 0,
        at = @At(value = "FIELD", target = "Lnet/minecraft/entity/Entity;prevYaw:F", opcode = 180))
    private float evergreen$prevYaw(Entity e) {
        return evergreen$libre(e) ? FreelookMod.camYaw() : e.prevYaw;
    }

    @Redirect(method = "transformCamera", require = 0,
        at = @At(value = "FIELD", target = "Lnet/minecraft/entity/Entity;pitch:F", opcode = 180))
    private float evergreen$pitch(Entity e) {
        return evergreen$libre(e) ? FreelookMod.camPitch() : e.pitch;
    }

    @Redirect(method = "transformCamera", require = 0,
        at = @At(value = "FIELD", target = "Lnet/minecraft/entity/Entity;prevPitch:F", opcode = 180))
    private float evergreen$prevPitch(Entity e) {
        return evergreen$libre(e) ? FreelookMod.camPitch() : e.prevPitch;
    }
}
