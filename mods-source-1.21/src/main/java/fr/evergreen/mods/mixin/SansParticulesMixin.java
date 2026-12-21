package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.RemoveParticlesMod;
import net.minecraft.client.particle.Particle;
import net.minecraft.client.particle.ParticleManager;
import net.minecraft.particle.ParticleEffect;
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

    @Inject(method = "addParticle(Lnet/minecraft/particle/ParticleEffect;DDDDDD)Lnet/minecraft/client/particle/Particle;",
            at = @At("HEAD"), cancellable = true, require = 0)
    private void evergreen$sansEffet(ParticleEffect effet, double x, double y, double z,
                                     double vx, double vy, double vz,
                                     CallbackInfoReturnable<Particle> cir) {
        if (RemoveParticlesMod.actif()) { cir.setReturnValue(null); return; }
        if (fr.evergreen.mods.mods.PvpModeMod.actif() && !evergreen$important(effet)) cir.setReturnValue(null);
    }

    /* Les particules qui informent sur le combat restent. */
    private static boolean evergreen$important(ParticleEffect effet) {
        final Object t = effet == null ? null : effet.getType();
        return t == net.minecraft.particle.ParticleTypes.CRIT
            || t == net.minecraft.particle.ParticleTypes.ENCHANTED_HIT
            || t == net.minecraft.particle.ParticleTypes.DAMAGE_INDICATOR
            || t == net.minecraft.particle.ParticleTypes.SWEEP_ATTACK
            || t == net.minecraft.particle.ParticleTypes.EXPLOSION
            || t == net.minecraft.particle.ParticleTypes.EXPLOSION_EMITTER;
    }
}
