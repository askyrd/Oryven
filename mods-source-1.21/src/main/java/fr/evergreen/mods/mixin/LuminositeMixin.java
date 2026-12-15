package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.LightLevelMod;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.option.SimpleOption;
import net.minecraft.client.render.LightmapTextureManager;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Redirect;

/**
 * Luminosite du mod Light : le gamma lu pour calculer la table de lumiere.
 *
 * Releve dans le jar mappe 1.21.11 (build 6) : LightmapTextureManager.update
 * lit trois SimpleOption par getValue() — les eclairs masques, l'effet
 * d'obscurite, puis le gamma. On les intercepte toutes, et on ne remplace que celle dont
 * l'option EST le gamma du jeu : choisir par rang (ordinal) casserait en
 * silence au premier reordonnancement de Mojang.
 *
 * Le SimpleOption du gamma refuse toute valeur au-dela de 1.0 a l'ecriture ;
 * on ne l'ecrit donc pas. Le reglage du joueur reste tel quel, et rien n'en
 * part dans options.txt.
 */
@Mixin(LightmapTextureManager.class)
public class LuminositeMixin {

    @Redirect(method = "update",
              at = @At(value = "INVOKE",
                       target = "Lnet/minecraft/client/option/SimpleOption;getValue()Ljava/lang/Object;"),
              require = 0)
    private Object evergreen$gamma(SimpleOption<?> option) {
        final Object valeur = option.getValue();
        try {
            final MinecraftClient client = MinecraftClient.getInstance();
            if (client != null && client.options != null
                && option == client.options.getGamma()
                && valeur instanceof Double) {
                return Double.valueOf(LightLevelMod.gamma(((Double) valeur).floatValue()));
            }
        } catch (Throwable ignore) {
        }
        return valeur;
    }
}
