package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.NickHiderMod;
import net.minecraft.client.font.TextRenderer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.ModifyVariable;

/**
 * Nick Hider : le pseudo du joueur est remplace a l'entree du dessin et de
 * la mesure du texte. Tout ce que le jeu ecrit passe par ici (chat, TAB,
 * etiquettes, scores), et la largeur mesuree est celle du faux pseudo.
 */
@Mixin(TextRenderer.class)
public class NickHiderMixin {

    @ModifyVariable(method = "draw(Ljava/lang/String;FFIZ)I", at = @At("HEAD"), argsOnly = true, ordinal = 0, require = 0)
    private String evergreen$dessin(String s) {
        return NickHiderMod.remplacer(s);
    }

    @ModifyVariable(method = "getStringWidth(Ljava/lang/String;)I", at = @At("HEAD"), argsOnly = true, ordinal = 0, require = 0)
    private String evergreen$mesure(String s) {
        return NickHiderMod.remplacer(s);
    }

    @ModifyVariable(method = "wrapLines(Ljava/lang/String;I)Ljava/util/List;", at = @At("HEAD"), argsOnly = true, ordinal = 0, require = 0)
    private String evergreen$coupe(String s) {
        return NickHiderMod.remplacer(s);
    }

    @ModifyVariable(method = "trimToWidth(Ljava/lang/String;I)Ljava/lang/String;", at = @At("HEAD"), argsOnly = true, ordinal = 0, require = 0)
    private String evergreen$rogne(String s) {
        return NickHiderMod.remplacer(s);
    }

    @ModifyVariable(method = "trimToWidth(Ljava/lang/String;IZ)Ljava/lang/String;", at = @At("HEAD"), argsOnly = true, ordinal = 0, require = 0)
    private String evergreen$rogne2(String s) {
        return NickHiderMod.remplacer(s);
    }
}
