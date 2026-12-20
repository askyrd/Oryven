package fr.evergreen.mods.mixin;

import fr.evergreen.mods.ModManager;
import net.minecraft.client.network.AbstractClientPlayerEntity;
import net.minecraft.client.render.entity.feature.CapeFeatureRenderer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.Constant;
import org.spongepowered.asm.mixin.injection.ModifyConstant;

/**
 * Cape plus vivante : le jeu d'origine calcule le balancement de la cape a
 * partir de la vitesse du joueur (avant/arriere, cote, montee/descente) avec
 * des facteurs faibles : la cape reste presque collee au dos. On amplifie
 * ces trois facteurs, ce qui donne un vrai battement quand on court, qu'on
 * tourne ou qu'on saute, sans toucher au reste du rendu.
 *
 * Les constantes visees (releve au bytecode de CapeFeatureRenderer.render) :
 * 10.0 (vitesse verticale), puis les deux 100.0 (vitesse avant, vitesse
 * laterale).
 */
@Mixin(CapeFeatureRenderer.class)
public class CapeMouvementMixin {

    private static final String CIBLE =
        "render(Lnet/minecraft/client/network/AbstractClientPlayerEntity;FFFFFFF)V";

    private static boolean actif() {
        try {
            return ModManager.isModEnabled("cosmeticfx");
        } catch (Throwable t) {
            return false;
        }
    }

    @ModifyConstant(method = CIBLE, constant = @Constant(floatValue = 10.0f, ordinal = 0), require = 0)
    private float evergreen$verticale(float d) {
        return actif() ? 16.0f : d;
    }

    @ModifyConstant(method = CIBLE, constant = @Constant(floatValue = 100.0f, ordinal = 0), require = 0)
    private float evergreen$avant(float d) {
        return actif() ? 170.0f : d;
    }

    @ModifyConstant(method = CIBLE, constant = @Constant(floatValue = 100.0f, ordinal = 1), require = 0)
    private float evergreen$cote(float d) {
        return actif() ? 190.0f : d;
    }
}
