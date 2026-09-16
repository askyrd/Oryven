package fr.evergreen.mods.mixin;

import fr.evergreen.mods.EtiquetteRenderer;
import net.minecraft.client.render.entity.EntityRenderer;
import net.minecraft.entity.Entity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.ModifyVariable;

/**
 * Colore le nom affiche au-dessus d'un joueur.
 *
 * ------------------------------------------------------------------------
 * Modifier un argument, plutot que reecrire la methode
 * ------------------------------------------------------------------------
 *
 * `EntityRenderer.renderLabelIfPresent(T, String, double, double, double,
 * int)` recoit le texte a dessiner en argument — releve sur le jar mappe.
 * Il suffit donc de le remplacer a l'entree : tout le dessin, le cadre
 * sombre, la distance d'affichage et l'orientation face a la camera restent
 * ceux du jeu.
 *
 * L'alternative — annuler l'appel et redessiner soi-meme — demanderait de
 * refaire tout cela, avec autant d'occasions de se tromper, pour un resultat
 * au mieux identique.
 *
 * `argsOnly = true` limite la portee aux ARGUMENTS : sans lui, une variable
 * locale de meme type pourrait etre visee a la place, et le nom serait
 * intact pendant qu'autre chose changerait.
 *
 * `require = 0` : une cible manquee ne doit jamais empecher Minecraft de
 * demarrer. Les etiquettes restent grises, le jeu se lance.
 */
@Mixin(EntityRenderer.class)
public class EtiquetteMixin {

    @ModifyVariable(method = "renderLabelIfPresent", at = @At("HEAD"),
                    ordinal = 0, argsOnly = true, require = 0)
    private String evergreen$etiquette(String texte, Entity entity) {
        return EtiquetteRenderer.decorer(entity, texte);
    }
}
