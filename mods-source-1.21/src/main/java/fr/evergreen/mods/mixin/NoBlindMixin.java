package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.NoBlindMod;
import net.minecraft.block.enums.CameraSubmersionType;
import net.minecraft.client.render.fog.BlindnessEffectFogModifier;
import net.minecraft.client.render.fog.StatusEffectFogModifier;
import net.minecraft.entity.Entity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Sans cecite : le brouillard de la potion de Cecite.
 *
 * Releve dans le jar mappe 1.21.11 (build 6) : FogRenderer interroge chaque
 * FogModifier par shouldApply(CameraSubmersionType, Entity) avant de lui
 * laisser fixer la distance et la couleur du brouillard. BlindnessEffectFogModifier
 * n'en declare pas : il herite de StatusEffectFogModifier, qui sert aussi la
 * Tenebres (DarknessEffectFogModifier). On vise donc la classe mere et on ne
 * repond « non » que pour une instance de BlindnessEffectFogModifier : la
 * Tenebres du Warden n'est pas touchee.
 *
 * require = 0 comme partout ici : une cible manquee ne doit pas empecher le
 * jeu de demarrer. La resolution est verifiee apres compilation dans le jar
 * livre (le nom doit y devenir un method_NNNNN).
 */
@Mixin(StatusEffectFogModifier.class)
public class NoBlindMixin {

    @Inject(method = "shouldApply", at = @At("HEAD"), cancellable = true, require = 0)
    private void evergreen$sansCecite(CameraSubmersionType type, Entity entite,
                                      CallbackInfoReturnable<Boolean> cir) {
        try {
            if ((Object) this instanceof BlindnessEffectFogModifier && NoBlindMod.actif()) {
                cir.setReturnValue(false);
            }
        } catch (Throwable t) {
            // un reglage illisible ne doit jamais changer le rendu
        }
    }
}
