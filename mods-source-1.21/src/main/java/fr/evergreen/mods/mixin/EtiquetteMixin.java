package fr.evergreen.mods.mixin;

import fr.evergreen.mods.EtiquetteEverGreen;
import net.minecraft.client.render.entity.LivingEntityRenderer;
import net.minecraft.client.render.entity.state.LivingEntityRenderState;
import net.minecraft.entity.LivingEntity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Colore le nom affiche au-dessus d'un joueur.
 *
 * ------------------------------------------------------------------------
 * Pourquoi l'etat, et non l'appel qui dessine
 * ------------------------------------------------------------------------
 *
 * En 1.8.9, `renderLabelIfPresent` recevait le texte EN ARGUMENT : il
 * suffisait de le remplacer a l'entree. En 1.21.11 la signature est
 *
 *     renderLabelIfPresent(S etat, MatrixStack, OrderedRenderCommandQueue,
 *                          CameraRenderState)
 *
 * — releve au javap sur le jar mappe. Le texte n'y est plus : il vit dans
 * l'ETAT, champ public `displayName`, rempli une fois par image par
 * `updateRenderState`. Il n'y a donc plus d'argument a modifier.
 *
 * On ecrit dans l'etat, juste apres que le jeu l'a rempli. Tout le dessin —
 * le cadre sombre, la distance d'affichage, l'orientation face a la camera —
 * reste celui du jeu.
 *
 * ------------------------------------------------------------------------
 * La meme cible que l'UUID, et c'est voulu
 * ------------------------------------------------------------------------
 *
 * `LivingEntityRenderer.updateRenderState(LivingEntity, LivingEntityRenderState, float)`
 * est deja visee par PlayerRendererUuidMixin, et resolue a chaque
 * construction depuis. Reutiliser une cible eprouvee plutot qu'en introduire
 * une nouvelle divise par deux le risque qu'un mixin manque son point
 * d'accroche — ce qu'aucune compilation ne detecte, les cibles etant des
 * CHAINES resolues au chargement.
 *
 * Deux mixins et non un seul, malgre la cible commune : porter l'UUID et
 * colorer un nom n'ont aucun rapport, et les melanger ferait qu'une panne de
 * l'un se lirait comme une panne de l'autre.
 *
 * `require = 0` : une cible manquee ne doit jamais empecher Minecraft de
 * demarrer. Les etiquettes restent blanches, le jeu se lance.
 */
@Mixin(LivingEntityRenderer.class)
public class EtiquetteMixin {

    @Inject(method = "updateRenderState(Lnet/minecraft/entity/LivingEntity;Lnet/minecraft/client/render/entity/state/LivingEntityRenderState;F)V",
            at = @At("RETURN"), require = 0)
    private void evergreen$colorerEtiquette(LivingEntity entite,
                                            LivingEntityRenderState etat,
                                            float delta, CallbackInfo ci) {
        try {
            /* Un mob n'a pas d'etiquette EverGreen. Le test evite d'appeler
               le decorateur soixante fois par seconde pour chaque vache
               visible, alors qu'il rendrait le nom inchange. */
            if (etat.displayName == null) return;
            etat.displayName = EtiquetteEverGreen.decorer(entite, etat.displayName);
        } catch (Throwable ignore) {
            /* Throwable et non Exception : un champ disparu leve
               NoSuchFieldError. Le nom reste celui du jeu. */
        }
    }
}
