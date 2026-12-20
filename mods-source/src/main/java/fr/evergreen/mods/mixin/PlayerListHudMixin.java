package fr.evergreen.mods.mixin;

import fr.evergreen.mods.BadgeOryven;
import fr.evergreen.mods.EverGreenPresence;
import net.minecraft.client.font.TextRenderer;
import net.minecraft.client.gui.hud.PlayerListHud;
import net.minecraft.client.network.PlayerListEntry;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.Redirect;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Le badge Oryven dans la liste TAB, a gauche du pseudo, pour les joueurs qui
 * utilisent Oryven Client.
 *
 * Deux temps : getPlayerName fait preceder le nom de MARQUE et de deux
 * espaces (la place de l'icone, comptee dans la largeur de la colonne) ;
 * le dessin du nom est redirige : s'il reconnait MARQUE, il pose l'icone sur
 * les deux espaces puis ecrit le reste.
 */
@Mixin(PlayerListHud.class)
public class PlayerListHudMixin {

    @Inject(method = "getPlayerName", at = @At("RETURN"), cancellable = true, require = 0)
    private void evergreen$badge(PlayerListEntry entry, CallbackInfoReturnable<String> cir) {
        try {
            if (entry == null || entry.getProfile() == null) return;
            if (!EverGreenPresence.isBadged(entry.getProfile().getId())) return;
            String original = cir.getReturnValue();
            if (original == null) return;
            cir.setReturnValue(BadgeOryven.MARQUE + "  " + original);
        } catch (Throwable t) {
            // Appelee pour chaque joueur a chaque image : jamais d'exception ici.
        }
    }

    @Redirect(method = "render(ILnet/minecraft/scoreboard/Scoreboard;Lnet/minecraft/scoreboard/ScoreboardObjective;)V",
              at = @At(value = "INVOKE",
                       target = "Lnet/minecraft/client/font/TextRenderer;drawWithShadow(Ljava/lang/String;FFI)I"),
              require = 0)
    private int evergreen$dessinerNom(TextRenderer rendu, String texte, float x, float y, int couleur) {
        try {
            if (texte != null) {
                final int i = texte.indexOf(BadgeOryven.MARQUE);
                /* Soit en tete, soit apres un « §o » (nom en italique des spectateurs). */
                if (i == 0 || i == 2) {
                    final String avant = texte.substring(0, i);
                    final int dx = rendu.getStringWidth(avant);
                    BadgeOryven.dessiner((int) x + dx, (int) y, 8);
                    return rendu.drawWithShadow(avant + texte.substring(i + BadgeOryven.MARQUE.length()), x, y, couleur);
                }
            }
        } catch (Throwable ignore) {
        }
        return rendu.drawWithShadow(texte, x, y, couleur);
    }
}
