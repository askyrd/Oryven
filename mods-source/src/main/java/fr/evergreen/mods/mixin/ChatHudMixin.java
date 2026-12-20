package fr.evergreen.mods.mixin;

import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.mods.ChatMod;
import net.minecraft.client.gui.hud.ChatHud;
import net.minecraft.text.Text;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.Constant;
import org.spongepowered.asm.mixin.injection.ModifyConstant;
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
 *
 * ------------------------------------------------------------------------
 * require = 0 : cible non confirmee
 * ------------------------------------------------------------------------
 *
 * ChatHud.addMessage(Text) — nom de methode seul, sans descripteur complet,
 * pour ne pas figer une hypothese sur le chemin de paquet exact du
 * parametre. Ni le nom ni la forme reelle ne sont confirmes en 1.8.9 depuis
 * cet environnement ; require = 0 desactive silencieusement ce mixin si la
 * cible ne correspond pas, plutot que d'empecher tout le mod de se charger.
 */
@Mixin(ChatHud.class)
public class ChatHudMixin {

    /* UNE surcharge, nommee par sa signature. ChatHud en a trois du meme nom
       (Text), (Text, int) et la privee (Text, int, int, boolean), qui
       s'appellent en chaine : « addMessage » tout court les visait toutes, et
       chaque message recevait son horodatage trois fois. (Text, int) voit
       passer chaque nouveau message une fois ; la privee sert aussi a
       re-empiler le chat apres un redimensionnement, ou un horodatage de
       plus serait faux. Releve dans le jar mappe de la 1.8.9. */
    @ModifyVariable(method = "addMessage(Lnet/minecraft/text/Text;I)V", at = @At("HEAD"), argsOnly = true, require = 0)
    private Text evergreen$stamp(Text message) {
        if (!ModManager.isModEnabled("chat")) return message;
        try {
            return ChatMod.decorate(message);
        } catch (Throwable t) {
            // Le chat ne doit jamais tomber a cause d'une decoration.
            return message;
        }
    }

    /* Historique : le jeu coupe l'historique ET les lignes affichees a 100 (deux « bipush 100 » dans
       la methode privee, relevees dans le jar mappe). On les remplace par le reglage. */
    @ModifyConstant(method = "addMessage(Lnet/minecraft/text/Text;IIZ)V",
                    constant = @Constant(intValue = 100), require = 0)
    private int evergreen$historique(int d) {
        try {
            return ChatMod.limiteHistorique();
        } catch (Throwable t) {
            return d;
        }
    }

    /* Taille du chat (1.27). getChatScale()F est publique en 1.8.9 ; le
       rendu ET la recherche du message sous la souris passent par elle,
       d'ou un seul point a toucher. */
    @Inject(method = "getChatScale()F", at = @At("RETURN"), cancellable = true, require = 0)
    private void evergreen$taille(CallbackInfoReturnable<Float> cir) {
        try {
            final float k = ChatMod.facteurTaille();
            if (k == 1.0f) return;
            cir.setReturnValue(cir.getReturnValue() * k);
        } catch (Throwable ignore) {
        }
    }
}
