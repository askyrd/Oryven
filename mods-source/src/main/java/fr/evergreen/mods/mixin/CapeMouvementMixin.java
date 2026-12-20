package fr.evergreen.mods.mixin;

import fr.evergreen.mods.CapeOnde;
import net.minecraft.client.network.AbstractClientPlayerEntity;
import net.minecraft.client.render.entity.feature.CapeFeatureRenderer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Previent CapeOnde du joueur dont la cape va etre dessinee (sa vitesse
 * regle l'amplitude des ondulations) juste avant que le jeu la dessine.
 */
@Mixin(CapeFeatureRenderer.class)
public class CapeMouvementMixin {

    @Inject(method = "render(Lnet/minecraft/client/network/AbstractClientPlayerEntity;FFFFFFF)V",
            at = @At("HEAD"), require = 0)
    private void evergreen$joueur(AbstractClientPlayerEntity joueur, float a, float b, float c,
                                  float d, float e, float f, float g, CallbackInfo ci) {
        CapeOnde.suivre(joueur);
    }
}
