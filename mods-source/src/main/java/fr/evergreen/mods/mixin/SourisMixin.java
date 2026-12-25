package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.SourisMod;
import net.minecraft.client.MouseInput;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * L'unique endroit ou la 1.8.9 lit la souris pour tourner la vue.
 *
 * GameRenderer.render appelle updateMouse() une fois par image, puis applique la sensibilite a
 * MouseInput.x et .y. On passe APRES la lecture d'origine : LWJGL vide sa file et recentre le
 * curseur comme avant, et ses deux entiers restent si le capteur ne repond pas.
 *
 * `require = 0` : une cible absente laisse la souris d'origine.
 */
@Mixin(MouseInput.class)
public class SourisMixin {

    @Inject(method = "updateMouse", at = @At("TAIL"), require = 0)
    private void evergreen$lireLeCapteur(CallbackInfo ci) {
        try {
            SourisMod.apresLecture((MouseInput) (Object) this);
        } catch (Throwable ignore) {
            /* La lecture d'origine est deja faite. */
        }
    }

    @Inject(method = "lockMouse", at = @At("TAIL"), require = 0)
    private void evergreen$repriseDeLaVue(CallbackInfo ci) {
        try {
            SourisMod.capture();
        } catch (Throwable ignore) {
        }
    }
}
