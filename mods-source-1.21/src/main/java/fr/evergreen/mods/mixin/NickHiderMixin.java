package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.NickHiderMod;
import net.minecraft.client.gui.hud.ChatHud;
import net.minecraft.client.render.entity.LivingEntityRenderer;
import net.minecraft.client.render.entity.state.LivingEntityRenderState;
import net.minecraft.entity.LivingEntity;
import net.minecraft.text.Text;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Nick Hider (1.21) : l'etiquette au-dessus de la tete. Le chat et la liste
 * TAB sont traites par NickChatMixin et PlayerListHudMixin.
 */
@Mixin(LivingEntityRenderer.class)
public class NickHiderMixin {

    @Inject(method = "updateRenderState(Lnet/minecraft/entity/LivingEntity;Lnet/minecraft/client/render/entity/state/LivingEntityRenderState;F)V",
            at = @At("RETURN"), require = 0)
    private void evergreen$etiquette(LivingEntity entite, LivingEntityRenderState etat,
                                     float delta, CallbackInfo ci) {
        try {
            if (etat.displayName != null) etat.displayName = NickHiderMod.remplacer(etat.displayName);
        } catch (Throwable ignore) {
            /* Appele pour chaque entite a chaque image : jamais d'exception. */
        }
    }
}
