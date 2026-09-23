package fr.evergreen.mods.mixin;

import fr.evergreen.mods.ModManager;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.render.entity.LivingEntityRenderer;
import net.minecraft.entity.LivingEntity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Son propre pseudo au-dessus de sa tete, en vue exterieure.
 *
 * ------------------------------------------------------------------------
 * Pourquoi le jeu ne le montre pas
 * ------------------------------------------------------------------------
 *
 * Releve au javap sur le jar mappe, dans
 * `LivingEntityRenderer.hasLabel(LivingEntity, double)`. Lorsque l'entite
 * EST le joueur du client, la methode se reduit a :
 *
 *     return MinecraftClient.isHudEnabled()
 *         && entite != client.getCameraEntity()
 *         && !entite.isInvisibleTo(joueur)
 *         && !entite.hasPassengers();
 *
 * Le terme decisif est le deuxieme. En vue exterieure, la camera EST ton
 * joueur : la condition est donc toujours fausse, et ton nom n'est jamais
 * dessine. Ce n'est pas un oubli du jeu — en vue interieure il n'y aurait
 * rien a montrer, et la regle a simplement ete ecrite une fois pour les
 * deux vues.
 *
 * ------------------------------------------------------------------------
 * Ce qu'on change, et ce qu'on ne change pas
 * ------------------------------------------------------------------------
 *
 * On releve UNIQUEMENT ce terme-la, et seulement pour son propre joueur.
 * Les trois autres conditions sont reprises telles quelles : HUD masque par
 * F1, invisibilite, monture. Les relacher ferait apparaitre une etiquette la
 * ou le jeu la cache pour de bonnes raisons.
 *
 * On s'arrete au VERDICT. Le texte, le cadre sombre, l'orientation face a la
 * camera, la distance d'estompage restent ceux du jeu — et la couleur reste
 * celle qu'EtiquetteMixin pose, puisqu'elle s'applique a l'etat un cran plus
 * loin. Le cosmetique « nametag » se voit donc enfin sur soi.
 *
 * ------------------------------------------------------------------------
 * Pourquoi cette cible plutot que PlayerEntityRenderer
 * ------------------------------------------------------------------------
 *
 * `PlayerEntityRenderer.hasLabel` appelle celle-ci puis ajoute
 * « && (shouldRenderName() || ...) ». Or `PlayerEntity.shouldRenderName()`
 * est `iconst_1; ireturn` — vrai sans condition, verifie au javap. Le verdict
 * rendu ici traverse donc intact, et la cible generique vaut aussi pour les
 * autres rendus de joueur qu'un serveur peut employer.
 *
 * `require = 0` : une cible manquee laisse le jeu se comporter comme avant.
 * Aucune etiquette sur soi n'est un defaut d'agrement ; un client qui refuse
 * de demarrer en est un vrai.
 */
@Mixin(LivingEntityRenderer.class)
public class EtiquetteSoiMixin {

    @Inject(method = "hasLabel(Lnet/minecraft/entity/LivingEntity;D)Z",
            at = @At("HEAD"), cancellable = true, require = 0)
    private void evergreen$monPropreNom(LivingEntity entite, double distanceCarree,
                                        CallbackInfoReturnable<Boolean> cir) {
        try {
            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.player == null) return;

            /* Uniquement soi. Les autres joueurs sont deja traites par le
               jeu, et forcer leur etiquette reviendrait a la montrer a
               travers les murs — ce que la regle d'equipe interdit. */
            if (entite != client.player) return;

            if (!ModManager.isModEnabled("selfnametag")) return;

            /* En vue interieure on ne se voit pas : l'etiquette flotterait
               devant la camera. */
            if (client.options == null) return;
            if (client.options.getPerspective().isFirstPerson()) return;

            /* Les trois conditions que le jeu appliquait deja. */
            if (!MinecraftClient.isHudEnabled()) return;
            if (entite.hasPassengers()) return;
            if (entite.isInvisibleTo(client.player)) return;

            cir.setReturnValue(true);
        } catch (Throwable ignore) {
            /* Throwable et non Exception : une methode disparue leve
               NoSuchMethodError. Le jeu reprend son verdict. */
        }
    }
}
