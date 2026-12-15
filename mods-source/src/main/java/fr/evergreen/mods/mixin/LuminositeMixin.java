package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.LightLevelMod;
import net.minecraft.client.option.GameOptions;
import net.minecraft.client.render.GameRenderer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Redirect;

/**
 * Luminosite du mod Light : le gamma lu pour calculer la table de lumiere.
 *
 * Releve dans le jar mappe 1.8.9 (build 604) : GameRenderer.updateLightmap(F)
 * lit GameOptions.gamma une seule fois. On remplace CETTE lecture, et
 * aucune autre : le reglage du joueur reste intact dans ses options (et
 * dans options.txt), seule la table de lumiere voit le gamma du mod.
 */
@Mixin(GameRenderer.class)
public class LuminositeMixin {

    @Redirect(method = "updateLightmap",
              at = @At(value = "FIELD",
                       target = "Lnet/minecraft/client/option/GameOptions;gamma:F",
                       opcode = 180),   // GETFIELD : la lecture, pas l ecriture
              require = 0)
    private float evergreen$gamma(GameOptions options) {
        final float vanilla = options.gamma;
        try {
            return LightLevelMod.gamma(vanilla);
        } catch (Throwable t) {
            return vanilla;
        }
    }
}
