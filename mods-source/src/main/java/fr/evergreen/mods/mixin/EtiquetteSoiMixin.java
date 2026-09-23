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
 * Le jumeau 1.8.9. Releve au javap sur le jar mappe de cette version, la
 * regle est la meme mot pour mot : quand l'entite est le joueur du client,
 * `LivingEntityRenderer.hasLabel` exige `entite != dispatcher.cameraEntity`.
 * En vue exterieure, la camera EST ce joueur — le nom n'est donc jamais
 * dessine.
 *
 * Deux differences d'API, et elles ne changent rien au raisonnement :
 *
 *   - la methode ne prend pas la distance en argument ; elle la calcule ;
 *   - la vue se lit dans `options.perspective`, un entier ou zero designe la
 *     vue interieure, la 1.21 ayant depuis une enumeration.
 *
 * On ne touche pas au champ de la camera. Il n'est pas mappe dans cette
 * version — `field_11098` — et viser un nom que les mappings peuvent
 * renumeroter d'une version a l'autre est exactement la sorte de cible qui
 * casse sans prevenir. On reconstruit le verdict a partir des trois autres
 * conditions, toutes nommees.
 *
 * `require = 0` : une cible manquee laisse le jeu se comporter comme avant.
 */
@Mixin(LivingEntityRenderer.class)
public class EtiquetteSoiMixin {

    @Inject(method = "hasLabel(Lnet/minecraft/entity/LivingEntity;)Z",
            at = @At("HEAD"), cancellable = true, require = 0)
    private void evergreen$monPropreNom(LivingEntity entite,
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
               devant la camera. Zero est la vue interieure. */
            if (client.options == null || client.options.perspective == 0) return;

            /* Les trois conditions que le jeu appliquait deja. */
            if (!MinecraftClient.isHudEnabled()) return;
            if (entite.rider != null) return;
            if (entite.isInvisibleTo(client.player)) return;

            cir.setReturnValue(Boolean.TRUE);
        } catch (Throwable ignore) {
            /* Throwable et non Exception : une methode disparue leve
               NoSuchMethodError. Le jeu reprend son verdict. */
        }
    }
}
