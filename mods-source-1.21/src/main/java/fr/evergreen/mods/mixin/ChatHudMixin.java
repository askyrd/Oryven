package fr.evergreen.mods.mixin;

import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.mods.ChatMod;
import net.minecraft.client.gui.hud.ChatHud;
import net.minecraft.text.Text;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.ModifyVariable;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Prefixe chaque message du chat par son heure d'arrivee.
 *
 * ModifyVariable remplace l'argument a l'entree de la methode, sans toucher
 * au corps : le message d'origine continue son chemin normal, seul le texte
 * rendu porte l'horodatage.
 *
 * Le test d'activation est fait ici et non a l'enregistrement du mixin : un
 * mixin s'applique au chargement de la classe, bien avant que la
 * configuration ne soit lue. Le laisser en place et le neutraliser au vol
 * est la seule facon de le rendre desactivable.
 */
@Mixin(ChatHud.class)
public class ChatHudMixin {

    /* La surcharge a TROIS arguments, pas celle a un seul.
     *
     * Les messages des joueurs (signes) entrent directement par celle-ci ;
     * celle a un argument n'est qu'un relais qui l'appelle. Viser la petite
     * laissait donc tous les messages de joueurs sans heure — les seuls ou
     * elle sert vraiment. Viser la grande couvre les deux chemins, sans
     * horodater deux fois. */
    @ModifyVariable(method = "addMessage(Lnet/minecraft/text/Text;Lnet/minecraft/network/message/MessageSignatureData;Lnet/minecraft/client/gui/hud/MessageIndicator;)V",
                    at = @At("HEAD"), argsOnly = true)
    private Text evergreen$stamp(Text message) {
        if (!ModManager.isModEnabled("chat")) return message;
        try {
            return ChatMod.decorate(message);
        } catch (Exception e) {
            // Le chat ne doit jamais tomber a cause d'une decoration.
            return message;
        }
    }

    /* Taille du chat (1.27). getChatScale()D est privee en 1.21.11 ; le
       rendu ET la recherche du message sous la souris passent par elle,
       d'ou un seul point a toucher. */
    @Inject(method = "getChatScale()D", at = @At("RETURN"), cancellable = true, require = 0)
    private void evergreen$taille(CallbackInfoReturnable<Double> cir) {
        try {
            final float k = ChatMod.facteurTaille();
            if (k == 1.0f) return;
            cir.setReturnValue(cir.getReturnValue() * (double) k);
        } catch (Throwable ignore) {
        }
    }
}
