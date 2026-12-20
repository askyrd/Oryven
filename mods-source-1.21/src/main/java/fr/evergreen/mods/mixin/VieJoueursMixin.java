package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.VieJoueursMod;
import net.minecraft.client.render.entity.LivingEntityRenderer;
import net.minecraft.client.render.entity.state.LivingEntityRenderState;
import net.minecraft.client.render.entity.state.PlayerEntityRenderState;
import net.minecraft.entity.LivingEntity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Retire la ligne « sous le nom » (les coeurs de l'objectif du tableau des
 * scores) d'un joueur : PlayerEntityRenderState.playerName ne porte que ce
 * texte (AbstractClientPlayerEntity.getMannequinName lit l'objectif
 * BELOW_NAME). Le mettre a null supprime la ligne, le pseudo reste.
 */
@Mixin(LivingEntityRenderer.class)
public class VieJoueursMixin {

    @Inject(method = "updateRenderState(Lnet/minecraft/entity/LivingEntity;Lnet/minecraft/client/render/entity/state/LivingEntityRenderState;F)V",
            at = @At("RETURN"), require = 0)
    private void evergreen$sansVie(LivingEntity entite, LivingEntityRenderState etat,
                                   float delta, CallbackInfo ci) {
        try {
            if (etat instanceof PlayerEntityRenderState && VieJoueursMod.masquerSousPseudo()) {
                ((PlayerEntityRenderState) etat).playerName = null;
            }
        } catch (Throwable ignore) {
            /* Appele pour chaque joueur a chaque image : jamais d'exception. */
        }
    }
}
