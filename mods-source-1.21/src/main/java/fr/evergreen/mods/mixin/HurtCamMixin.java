package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.HurtCamMod;
import net.minecraft.client.render.GameRenderer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.Constant;
import org.spongepowered.asm.mixin.injection.ModifyConstant;

/**
 * Hurt Cam : l'angle du balancement quand le joueur est blesse.
 *
 * Releve dans le jar mappe 1.21.11 (build 6) : tiltViewWhenHurt(MatrixStack, float)
 * fait pivoter la vue de « -h * 14.0 » (un double), et cette constante n'apparait
 * qu'une fois dans la methode. La rotation de la mort, dans la meme
 * methode, emploie d'autres constantes et reste intacte.
 *
 * require = 0 comme partout ici : une cible manquee ne doit pas empecher
 * le jeu de demarrer. La resolution est verifiee apres compilation dans le
 * jar livre (le nom doit y devenir un method_NNNNN).
 */
@Mixin(GameRenderer.class)
public class HurtCamMixin {

    @ModifyConstant(method = "tiltViewWhenHurt",
                    constant = @Constant(doubleValue = 14.0), require = 0)
    private double evergreen$hurtCam(double angle) {
        try {
            return angle * HurtCamMod.facteur();
        } catch (Throwable t) {
            return angle;
        }
    }
}
