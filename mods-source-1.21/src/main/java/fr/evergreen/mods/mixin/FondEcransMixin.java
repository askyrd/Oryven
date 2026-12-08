package fr.evergreen.mods.mixin;

import fr.evergreen.mods.screen.FondMenu;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * La video des menus derriere les ecrans de Minecraft (Options, Controles,
 * Packs de ressources...) hors partie, a la place du panorama.
 *
 * Minecraft n'appelle renderPanoramaBackground que hors partie ; en partie
 * il voile le monde, et c'est ce qu'on veut voir derriere ses reglages.
 * `require = 0` : une cible manquee rend le panorama, elle n'empeche pas le
 * jeu de demarrer.
 */
@Mixin(Screen.class)
public abstract class FondEcransMixin {

    @Shadow public int width;
    @Shadow public int height;

    @Inject(method = "renderPanoramaBackground", at = @At("HEAD"), cancellable = true, require = 0)
    private void oryven$fondVideo(DrawContext ctx, float delta, CallbackInfo ci) {
        try {
            FondMenu.dessiner(ctx, width, height, 60);
            ci.cancel();
        } catch (Throwable t) {
            /* Rien : le panorama de Minecraft se dessine comme avant. */
        }
    }
}
