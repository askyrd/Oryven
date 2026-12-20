package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.NickHiderMod;
import net.minecraft.client.gui.hud.ChatHud;
import net.minecraft.text.Text;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.ModifyVariable;

/** Nick Hider (1.21) : le chat. Meme surcharge que l'horodatage (ChatHudMixin). */
@Mixin(ChatHud.class)
public class NickChatMixin {

    @ModifyVariable(method = "addMessage(Lnet/minecraft/text/Text;Lnet/minecraft/network/message/MessageSignatureData;Lnet/minecraft/client/gui/hud/MessageIndicator;)V",
                    at = @At("HEAD"), argsOnly = true, require = 0)
    private Text evergreen$pseudo(Text message) {
        try {
            return NickHiderMod.remplacer(message);
        } catch (Throwable e) {
            return message;
        }
    }
}
