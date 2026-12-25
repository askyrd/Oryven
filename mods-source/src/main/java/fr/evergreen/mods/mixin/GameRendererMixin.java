package fr.evergreen.mods.mixin;

import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.mods.WaypointsMod;
import fr.evergreen.mods.mods.ZoomMod;
import net.minecraft.client.render.GameRenderer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Applique le zoom en modifiant le champ de vision.
 *
 * En 1.8.9, getFov(float tickDelta, boolean changingFov) renvoie deja un
 * float — pas de piege de type double/float comme sur les versions plus
 * recentes ou la signature a change en cours de route.
 */
@Mixin(GameRenderer.class)
public class GameRendererMixin {

    /* Le champ FINAL de l'image du monde, zoom compris : les marques des
       reperes se placent avec lui. Declare apres le zoom, donc apres lui. */
    @Inject(method = "getFov", at = @At("TAIL"), require = 0)
    private void evergreen$champ(float tickDelta, boolean changingFov,
                                 CallbackInfoReturnable<Float> cir) {
        if (changingFov) WaypointsMod.champ = cir.getReturnValue();
    }

    @Inject(method = "getFov", at = @At("RETURN"), cancellable = true)
    private void evergreen$zoom(float tickDelta, boolean changingFov,
                                 CallbackInfoReturnable<Float> cir) {
        if (!ModManager.isModEnabled("zoom")) return;

        ZoomMod zoom = ZoomMod.instance;
        /* Le facteur LISSE et non la touche : en testant isZooming(), le
           relachement coupait la transition douce et la vue sautait d'un coup.
           Et seulement quand le champ suit les reglages (changingFov) : le
           meme appel sert a la main du joueur, qu'on grossissait avec. */
        if (zoom == null || !changingFov) return;
        if (zoom.getFactor(tickDelta) == 1.0) return;

        float fov = cir.getReturnValue();
        /* Interpole : le facteur avance a chaque battement (vingt par
           seconde), le champ de vision se calcule a chaque image. */
        cir.setReturnValue((float) (fov / zoom.getFactor(tickDelta)));
    }
}
