package fr.evergreen.mods.mixin;

import fr.evergreen.mods.FlouMouvement;
import net.minecraft.client.render.GameRenderer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Flou de mouvement : juste apres le monde, avant l'interface. */
@Mixin(GameRenderer.class)
public class FlouMouvementMixin {

    @Inject(method = "render(FJ)V",
            at = @At(value = "INVOKE",
                     target = "Lnet/minecraft/client/render/GameRenderer;renderWorld(FJ)V",
                     shift = At.Shift.AFTER),
            require = 0)
    private void evergreen$flou(float partiel, long nanos, CallbackInfo ci) {
        FlouMouvement.appliquer();
    }
}
