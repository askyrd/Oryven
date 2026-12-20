package fr.evergreen.mods.mixin;

import fr.evergreen.mods.BadgeOryven;
import net.minecraft.client.font.TextRenderer;
import net.minecraft.client.render.entity.EntityRenderer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Redirect;

/**
 * Le badge Oryven au-dessus de la tete, a gauche du pseudo.
 *
 * EtiquetteRenderer.decorer fait preceder le nom de MARQUE et de deux
 * espaces (la place de l'icone, comptee dans la largeur du cadre). Les deux
 * appels qui ecrivent le nom (derriere les murs, puis devant) sont
 * rediriges : s'ils reconnaissent MARQUE, ils posent l'icone sur les deux
 * espaces puis ecrivent le reste.
 */
@Mixin(EntityRenderer.class)
public class EtiquetteBadgeMixin {

    @Redirect(method = "renderLabelIfPresent",
              at = @At(value = "INVOKE",
                       target = "Lnet/minecraft/client/font/TextRenderer;draw(Ljava/lang/String;III)I"),
              require = 0)
    private int evergreen$nomAvecBadge(TextRenderer rendu, String texte, int x, int y, int couleur) {
        try {
            if (texte != null && texte.startsWith(BadgeOryven.MARQUE)) {
                BadgeOryven.dessiner(x, y, 8);
                return rendu.draw(texte.substring(BadgeOryven.MARQUE.length()), x, y, couleur);
            }
        } catch (Throwable ignore) {
            /* Appele pour chaque nom a chaque image : jamais d'exception. */
        }
        return rendu.draw(texte, x, y, couleur);
    }
}
