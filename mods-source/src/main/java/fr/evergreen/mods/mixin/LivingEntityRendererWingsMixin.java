package fr.evergreen.mods.mixin;

import fr.evergreen.mods.CompagnonRenderer;
import fr.evergreen.mods.HatRenderer;
import fr.evergreen.mods.WingsRenderer;
import net.minecraft.client.render.entity.LivingEntityRenderer;
import net.minecraft.entity.LivingEntity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Greffe les ailes EverGreen sur le rendu du joueur.
 *
 * ------------------------------------------------------------------------
 * Pourquoi renderFeatures, et pas render
 * ------------------------------------------------------------------------
 *
 * `LivingEntityRenderer.renderFeatures` est l'endroit ou le jeu dessine ses
 * propres couches — armure, objet tenu, elytre. Il est appele apres le corps
 * et avant que la matrice ne soit depilee : la position, la rotation et
 * l'eclairage du joueur y sont donc deja etablis.
 *
 * S'accrocher a la fin de `render` aurait demande de reconstruire tout cela
 * a la main, avec autant d'occasions de se tromper d'un signe ou d'un axe.
 * Ici, les ailes suivent le joueur parce qu'elles sont dessinees dans son
 * repere.
 *
 * La cible vise la classe de base plutot que PlayerEntityRenderer : c'est la
 * qu'est declaree la methode, et le releve fait sur le jar mappe l'a
 * confirmee — `protected void renderFeatures(T, float, float, float, float,
 * float, float, float)`, T efface en LivingEntity. Le filtrage sur le joueur
 * local se fait dans WingsRenderer.
 *
 * ------------------------------------------------------------------------
 * require = 0
 * ------------------------------------------------------------------------
 *
 * Meme regle que PlayerCapeMixin : une cible manquee ne doit jamais empecher
 * Minecraft de demarrer. Les ailes disparaissent, le jeu se lance.
 * tests/mods-jar.test.js verifie par ailleurs que la cible s'est bien
 * resolue dans le refmap — une aile absente en silence serait autrement
 * indiscernable d'une aile non equipee.
 */
@Mixin(LivingEntityRenderer.class)
public abstract class LivingEntityRendererWingsMixin {

    @Inject(method = "renderFeatures", at = @At("TAIL"), require = 0)
    private void evergreen$renderWings(LivingEntity entity, float limbAngle, float limbDistance,
                                       float tickDelta, float animationProgress, float headYaw,
                                       float headPitch, float scale, CallbackInfo ci) {
        WingsRenderer.render(entity, animationProgress);

        /* Le chapeau partage ce point d'accroche : c'est le meme repere, et
           la tete y est atteignable par les deux angles que le jeu passe
           deja. Un second mixin sur la meme methode couterait une cible de
           plus a resoudre pour exactement rien. */
        HatRenderer.render(entity, headYaw, headPitch);

        /* Le compagnon aussi : il orbite AUTOUR du joueur, donc il a besoin
           du repere du joueur — c'est precisement ce que ce point d'accroche
           fournit deja etabli. */
        CompagnonRenderer.render(entity, animationProgress);
    }
}
