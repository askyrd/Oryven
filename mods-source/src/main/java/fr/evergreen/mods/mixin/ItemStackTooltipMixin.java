package fr.evergreen.mods.mixin;

import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.mods.ItemTooltipMod;
import net.minecraft.entity.player.PlayerEntity;
import net.minecraft.item.ItemStack;
import net.minecraft.text.Text;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

import java.util.List;

/**
 * Ajoute les lignes d'ItemTooltipMod a l'infobulle deja construite.
 *
 * ------------------------------------------------------------------------
 * require = 0 : cible non confirmee
 * ------------------------------------------------------------------------
 *
 * ItemStack.getTooltip(PlayerEntity, boolean) est la forme la plus ancienne
 * connue de cette methode (avant TooltipContext/TooltipType, introduits en
 * 1.20.5). Rien ne confirme que c'est la vraie signature 1.8.9 depuis cet
 * environnement — ni Minecraft ni acces a maven.legacyfabric.net ici. Si
 * elle differe, require = 0 desactive silencieusement CE mixin plutot que
 * d'empecher tout le mod de se charger : le meme principe de securite que
 * partout ailleurs dans ce projet, applique ici a une cible incertaine
 * plutot qu'a une API absente.
 */
@Mixin(ItemStack.class)
public class ItemStackTooltipMixin {

    @Inject(method = "getTooltip", at = @At("RETURN"), require = 0)
    private void evergreen$appendTooltip(PlayerEntity player, boolean advanced,
                                         CallbackInfoReturnable<List<Text>> cir) {
        if (!ModManager.isModEnabled("tooltip")) return;
        try {
            List<Text> lines = cir.getReturnValue();
            ItemTooltipMod.appendLines((ItemStack) (Object) this, lines);
        } catch (Throwable t) {
            // Une infobulle en echec ne doit jamais empecher d'afficher le
            // reste de l'ecran.
        }
    }
}
