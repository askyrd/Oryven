package fr.evergreen.mods.mixin;

import fr.evergreen.mods.EverGreenPresence;
import net.minecraft.client.gui.hud.PlayerListHud;
import net.minecraft.client.network.PlayerListEntry;
import net.minecraft.text.Text;
import net.minecraft.util.Formatting;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

import java.util.UUID;

/**
 * Le badge « ORYVEN » a cote du pseudo, dans la liste des joueurs (TAB).
 *
 * Ajoute au TEXTE du nom (le jeu garde sa mise en page). Seuls les joueurs qui
 * utilisent Oryven Client le portent. `getPlayerName(PlayerListEntry)` rend un
 * Text en 1.21.11 (releve sur le jar mappe). `require = 0` : une cible manquee
 * rend une liste sans badge, pas un client qui refuse de demarrer.
 */
@Mixin(PlayerListHud.class)
public class PlayerListHudMixin {

    @Inject(method = "getPlayerName", at = @At("RETURN"), cancellable = true, require = 0)
    private void evergreen$badge(PlayerListEntry entry, CallbackInfoReturnable<Text> cir) {
        try {
            if (entry == null || entry.getProfile() == null) return;
            UUID id = entry.getProfile().id();
            if (!EverGreenPresence.isBadged(id)) return;
            Text original = cir.getReturnValue();
            if (original == null) return;
            cir.setReturnValue(original.copy()
                .append(Text.literal(" [").formatted(Formatting.DARK_GRAY))
                .append(Text.literal("ORYVEN").formatted(Formatting.AQUA))
                .append(Text.literal("]").formatted(Formatting.DARK_GRAY)));
        } catch (Throwable t) {
            // Appelee pour chaque joueur a chaque image : jamais d'exception ici.
        }
    }
}
