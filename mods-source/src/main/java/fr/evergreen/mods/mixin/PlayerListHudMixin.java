package fr.evergreen.mods.mixin;

import fr.evergreen.mods.EverGreenPresence;
import net.minecraft.client.gui.hud.PlayerListHud;
import net.minecraft.client.network.PlayerListEntry;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

import java.util.UUID;

/**
 * Le badge « ORYVEN » a cote du pseudo, dans la liste des joueurs (TAB).
 *
 * Il est ajoute au TEXTE du nom, et non dessine par-dessus : la liste change de
 * largeur selon le nombre de joueurs, les tetes, la latence ; un caractere dans
 * le texte suit la mise en page quoi qu'il arrive. Seuls les joueurs qui
 * utilisent Oryven Client le portent ; les autres voient une liste inchangee.
 *
 * `getPlayerName(PlayerListEntry)` rend une String en 1.8.9 (relevee sur le jar
 * mappe). `require = 0` : une cible manquee rend une liste sans badge, pas un
 * client qui refuse de demarrer.
 */
@Mixin(PlayerListHud.class)
public class PlayerListHudMixin {

    private static final String BADGE = " \u00a78[\u00a7bORYVEN\u00a78]\u00a7r";

    @Inject(method = "getPlayerName", at = @At("RETURN"), cancellable = true, require = 0)
    private void evergreen$badge(PlayerListEntry entry, CallbackInfoReturnable<String> cir) {
        try {
            if (entry == null || entry.getProfile() == null) return;
            UUID id = entry.getProfile().getId();
            if (!EverGreenPresence.isBadged(id)) return;
            String original = cir.getReturnValue();
            if (original == null) return;
            cir.setReturnValue(original + BADGE);
        } catch (Throwable t) {
            // Appelee pour chaque joueur a chaque image : jamais d'exception ici.
        }
    }
}
