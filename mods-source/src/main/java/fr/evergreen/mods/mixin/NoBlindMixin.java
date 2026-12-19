package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.NoBlindMod;
import net.minecraft.client.render.GameRenderer;
import net.minecraft.entity.LivingEntity;
import net.minecraft.entity.effect.StatusEffect;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Redirect;

/**
 * Sans cecite : le brouillard de la potion de Cecite.
 *
 * Releve dans le jar mappe 1.8.9 (build 604) : GameRenderer.updateFog(F)V
 * (couleur) et renderFog(IF)V (distance) testent chacune
 * LivingEntity.hasStatusEffect(StatusEffect.BLINDNESS), puis lisent la duree
 * de l'effet pour resserrer le brouillard. On redirige TOUS les
 * hasStatusEffect de ces deux methodes et on ne repond « non » que pour la
 * Cecite : la vision nocturne, l'eau et le reste passent tels quels, sans
 * dependre d'un numero d'appel (ordinal) qu'une mise a jour deplacerait.
 *
 * require = 0 comme partout ici : une cible manquee ne doit pas empecher le
 * jeu de demarrer. La resolution est verifiee apres compilation dans le jar
 * livre (les noms doivent y devenir des method_NNNNN).
 */
@Mixin(GameRenderer.class)
public class NoBlindMixin {

    @Redirect(method = {"updateFog", "renderFog"},
              at = @At(value = "INVOKE",
                       target = "Lnet/minecraft/entity/LivingEntity;hasStatusEffect(Lnet/minecraft/entity/effect/StatusEffect;)Z"),
              require = 0)
    private boolean evergreen$sansCecite(LivingEntity entite, StatusEffect effet) {
        final boolean present = entite.hasStatusEffect(effet);
        try {
            if (present && effet == StatusEffect.BLINDNESS && NoBlindMod.actif()) return false;
        } catch (Throwable t) {
            // un reglage illisible ne doit jamais changer le rendu
        }
        return present;
    }
}
