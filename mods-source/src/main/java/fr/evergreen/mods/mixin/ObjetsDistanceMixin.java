package fr.evergreen.mods.mixin;

import fr.evergreen.mods.perf.Budgets;
import net.minecraft.client.render.CameraView;
import net.minecraft.client.render.entity.EntityRenderDispatcher;
import net.minecraft.entity.Entity;
import net.minecraft.entity.ItemEntity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Les objets au sol au-dela de la distance reglee ne sont pas dessines. Seuls les objets : jamais un
 * joueur ni un monstre, pour qu'aucun ennemi ne disparaisse a cause d'une optimisation.
 */
@Mixin(EntityRenderDispatcher.class)
public class ObjetsDistanceMixin {

    @Inject(method = "shouldRender(Lnet/minecraft/entity/Entity;Lnet/minecraft/client/render/CameraView;DDD)Z",
            at = @At("HEAD"), cancellable = true, require = 0)
    private void evergreen$objetsLoin(Entity entite, CameraView vue, double cx, double cy, double cz,
                                      CallbackInfoReturnable<Boolean> cir) {
        if (entite instanceof ItemEntity && Budgets.refuserObjet(entite.x, entite.y, entite.z, cx, cy, cz)) {
            cir.setReturnValue(Boolean.FALSE);
        }
    }
}
