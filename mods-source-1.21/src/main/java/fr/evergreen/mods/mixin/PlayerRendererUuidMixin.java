package fr.evergreen.mods.mixin;

import fr.evergreen.mods.PorteurUuid;
import net.minecraft.client.render.entity.LivingEntityRenderer;
import net.minecraft.client.render.entity.state.LivingEntityRenderState;
import net.minecraft.entity.LivingEntity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Pose l'UUID du joueur dans son instantane de rendu.
 *
 * `PlayerRenderStateMixin` ajoute le champ ; celui-ci le REMPLIT. Les deux
 * sont indispensables et separes, parce qu'ils visent deux classes
 * differentes : l'etat d'un cote, celui qui le construit de l'autre.
 *
 * ------------------------------------------------------------------------
 * Pourquoi la classe MERE et non PlayerEntityRenderer
 * ------------------------------------------------------------------------
 *
 * Le rendu de joueur surcharge `updateRenderState` avec un type
 * `AvatarlikeEntity` qui n'existe pas dans le jar mappe — javap l'affiche
 * dans la signature, mais aucune classe de ce nom n'y figure : un artefact
 * de mappings incomplets. Viser cette surcharge, c'est viser un type qu'on
 * ne peut pas nommer.
 *
 * `LivingEntityRenderer.updateRenderState(LivingEntity, LivingEntityRenderState, float)`
 * existe, elle, sans ambiguite — et TOUT rendu d'entite vivante y passe. Le
 * filtre se fait donc sur le type de l'ETAT plutot que sur celui du
 * renderer : seul un etat de joueur implemente PorteurUuid, les mobs
 * traversent sans que rien ne les touche.
 *
 * Le point d'accroche est RETURN, pas HEAD : a HEAD le jeu n'a pas encore
 * rempli l'etat, et rien ne garantit que nos ecritures survivraient aux
 * siennes.
 *
 * Cette methode tourne pour chaque entite visible, a chaque image. Elle ne
 * fait donc rien d'autre qu'un test de type et une affectation.
 */
@Mixin(LivingEntityRenderer.class)
public class PlayerRendererUuidMixin {

    @Inject(method = "updateRenderState(Lnet/minecraft/entity/LivingEntity;Lnet/minecraft/client/render/entity/state/LivingEntityRenderState;F)V",
            at = @At("RETURN"), require = 0)
    private void evergreen$porterUuid(LivingEntity entite,
                                      LivingEntityRenderState etat,
                                      float delta, CallbackInfo ci) {
        try {
            if (etat instanceof PorteurUuid porteur) {
                porteur.evergreen$uuid(entite.getUuid());
            }
        } catch (Throwable ignore) {
            /* Throwable et non Exception : une API absente leve
               NoClassDefFoundError. Sans UUID, les cosmetiques des autres
               joueurs ne s'affichent pas — c'est tout. Laisser remonter une
               erreur d'ici interromprait le rendu du personnage entier. */
        }
    }
}
