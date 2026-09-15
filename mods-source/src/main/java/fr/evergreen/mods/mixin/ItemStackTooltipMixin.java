package fr.evergreen.mods.mixin;

import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.mods.ItemTooltipMod;
import net.minecraft.entity.player.PlayerEntity;
import net.minecraft.item.ItemStack;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

import java.util.List;

/**
 * Ajoute les lignes d'ItemTooltipMod a l'infobulle deja construite.
 *
 * ------------------------------------------------------------------------
 * List<String>, et non List<Text>
 * ------------------------------------------------------------------------
 *
 * La signature 1.8.9 est confirmee par les mappings :
 *
 *     ItemStack.getTooltip (Lwn;Z)Ljava/util/List;
 *
 * et cette liste contient des CHAINES — `Screen.renderTooltip` caste chaque
 * element en String.
 *
 * Ce mixin declarait `CallbackInfoReturnable<List<Text>>`. L'effacement des
 * generiques rend ce parametre invisible au compilateur comme a
 * l'injecteur : rien n'a proteste, et des `LiteralText` sont entres dans une
 * liste de chaines. Le jeu plantait au premier survol d'un objet dans un
 * menu ouvert par le serveur.
 *
 * Le `require = 0` reste : il n'a jamais empeche cette erreur — la cible
 * existait bel et bien — mais il garde sa raison d'etre, qui est de ne pas
 * empecher tout le mod de se charger si une cible venait a disparaitre.
 */
@Mixin(ItemStack.class)
public class ItemStackTooltipMixin {

    @Inject(method = "getTooltip", at = @At("RETURN"), require = 0)
    private void evergreen$appendTooltip(PlayerEntity player, boolean advanced,
                                         CallbackInfoReturnable<List<String>> cir) {
        if (!ModManager.isModEnabled("tooltip")) return;
        try {
            List<String> lines = cir.getReturnValue();
            ItemTooltipMod.appendLines((ItemStack) (Object) this, lines);
        } catch (Throwable t) {
            // Une infobulle en echec ne doit jamais empecher d'afficher le
            // reste de l'ecran.
        }
    }
}
