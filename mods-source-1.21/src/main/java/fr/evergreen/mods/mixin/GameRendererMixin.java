package fr.evergreen.mods.mixin;

import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.mods.ZoomMod;
import net.minecraft.client.render.Camera;
import net.minecraft.client.render.GameRenderer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Applique le zoom en modifiant le champ de vision.
 *
 * C'est la seule facon correcte de zoomer : diviser l'angle de vue produit un
 * vrai grossissement optique, avec une profondeur et une visee coherentes.
 * Agrandir l'image apres coup donnerait une bouillie de pixels.
 *
 * L'ancienne version de ce fichier appelait trois methodes vides a chaque
 * image et ne zoomait pas. Elle appelait aussi applyMotionBlur(), methode qui
 * n'existe plus : la compilation echouait la.
 */
@Mixin(GameRenderer.class)
public class GameRendererMixin {

    /**
     * getFov renvoie un double en 1.21.1.
     *
     * Le type de CallbackInfoReturnable doit correspondre exactement au type
     * de retour de la methode ciblee, sinon Mixin refuse l'injection au
     * chargement du jeu — et aucune compilation ne le signale, puisque
     * javac ne relie jamais un @Inject a sa cible.
     *
     * Attention en changeant de version : getFov est passe a float en 1.21.4.
     * Ce mixin est ecrit pour 1.21.1.
     */
    @Inject(method = "getFov", at = @At("RETURN"), cancellable = true)
    private void evergreen$zoom(Camera camera, float tickDelta, boolean changing,
                                CallbackInfoReturnable<Double> cir) {
        if (!ModManager.isModEnabled("zoom")) return;

        ZoomMod zoom = ZoomMod.instance;
        if (zoom == null || !zoom.isZooming()) return;

        double fov = cir.getReturnValue();
        cir.setReturnValue(fov / zoom.getFactor());
    }
}
