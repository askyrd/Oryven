package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.FreelookMod;
import net.minecraft.client.MinecraftClient;
import net.minecraft.entity.Entity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Regard libre, cote souris : pendant que la touche est tenue, le mouvement
 * de la souris tourne la camera du mod, pas le joueur.
 *
 * Entity.changeLookDirection(dx, dy) est l'endroit ou Mouse applique la
 * souris au joueur. Memes facteurs que le jeu : 0.15 degre par unite.
 */
@Mixin(Entity.class)
public class RegardLibreMixin {

    @Inject(method = "changeLookDirection", at = @At("HEAD"), cancellable = true, require = 0)
    private void evergreen$regardLibre(double dx, double dy, CallbackInfo ci) {
        try {
            if ((Object) this != MinecraftClient.getInstance().player) return;
            if (FreelookMod.tourner((float) dx * 0.15f, (float) dy * 0.15f)) ci.cancel();
        } catch (Throwable ignore) {
            /* Le joueur tourne normalement. */
        }
    }
}
