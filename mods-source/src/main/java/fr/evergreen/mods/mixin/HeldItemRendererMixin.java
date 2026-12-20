package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.Animations17Mod;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.render.item.HeldItemRenderer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.ModifyArg;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Block Hit 1.7.
 *
 * renderArmHoldingItem appelle applyEquipAndSwingOffset(equip, 0.0F) dans la
 * pose de blocage a l'epee (troisieme appel de la methode, ordinal 2 : pose
 * neutre 0, manger/boire 1, blocage 2, arc 3) : la progression du coup y est forcee
 * a zero. On lui rend la vraie, lue en tete de methode.
 */
@Mixin(HeldItemRenderer.class)
public class HeldItemRendererMixin {

    @Unique
    private float evergreen$coup = 0.0f;

    @Inject(method = "renderArmHoldingItem", at = @At("HEAD"), require = 0)
    private void evergreen$lireCoup(float partiel, CallbackInfo ci) {
        try {
            final MinecraftClient c = MinecraftClient.getInstance();
            if (c != null && c.player != null
                && (Animations17Mod.blockHit() || Animations17Mod.arc() || Animations17Mod.manger())) {
                this.evergreen$coup = c.player.getHandSwingProgress(partiel);
            }
        } catch (Throwable ignore) {
        }
    }

    @ModifyArg(method = "renderArmHoldingItem",
               at = @At(value = "INVOKE",
                        target = "Lnet/minecraft/client/render/item/HeldItemRenderer;applyEquipAndSwingOffset(FF)V",
                        ordinal = 2),
               index = 1, require = 0)
    private float evergreen$blocEtCoup(float coup) {
        try {
            if (Animations17Mod.blockHit()) return this.evergreen$coup;
        } catch (Throwable ignore) {
        }
        return coup;
    }

    /* Manger / boire : deuxieme appel (ordinal 1). */
    @ModifyArg(method = "renderArmHoldingItem",
               at = @At(value = "INVOKE",
                        target = "Lnet/minecraft/client/render/item/HeldItemRenderer;applyEquipAndSwingOffset(FF)V",
                        ordinal = 1),
               index = 1, require = 0)
    private float evergreen$mangerEtCoup(float coup) {
        try {
            if (Animations17Mod.manger()) return this.evergreen$coup;
        } catch (Throwable ignore) {
        }
        return coup;
    }

    /* Arc : quatrieme appel (ordinal 3). */
    @ModifyArg(method = "renderArmHoldingItem",
               at = @At(value = "INVOKE",
                        target = "Lnet/minecraft/client/render/item/HeldItemRenderer;applyEquipAndSwingOffset(FF)V",
                        ordinal = 3),
               index = 1, require = 0)
    private float evergreen$arcEtCoup(float coup) {
        try {
            if (Animations17Mod.arc()) return this.evergreen$coup;
        } catch (Throwable ignore) {
        }
        return coup;
    }
}
