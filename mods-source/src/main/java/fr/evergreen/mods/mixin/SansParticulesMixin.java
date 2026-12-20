package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.RemoveParticlesMod;
import net.minecraft.client.particle.Particle;
import net.minecraft.client.particle.ParticleManager;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Remove Particles : refuse toute particule, par les deux chemins d'ajout. */
@Mixin(ParticleManager.class)
public class SansParticulesMixin {

    @Inject(method = "addParticle(Lnet/minecraft/client/particle/Particle;)V",
            at = @At("HEAD"), cancellable = true, require = 0)
    private void evergreen$sansObjet(Particle particule, CallbackInfo ci) {
        if (RemoveParticlesMod.actif()) ci.cancel();
    }

    @Inject(method = "addParticle(IDDDDDD[I)Lnet/minecraft/client/particle/Particle;",
            at = @At("HEAD"), cancellable = true, require = 0)
    private void evergreen$sansType(int type, double x, double y, double z, double vx, double vy, double vz,
                                    int[] donnees, CallbackInfoReturnable<Particle> cir) {
        if (RemoveParticlesMod.actif()) { cir.setReturnValue(null); return; }
        if (fr.evergreen.mods.perf.Budgets.refuserParticule(type, x, y, z)) cir.setReturnValue(null);
    }
}
