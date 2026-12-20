package fr.evergreen.mods.mixin;

import fr.evergreen.mods.BadgeOryven;
import fr.evergreen.mods.EverGreenPresence;
import net.minecraft.client.gui.hud.PlayerListHud;
import net.minecraft.client.network.PlayerListEntry;
import net.minecraft.text.Text;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

import java.util.UUID;

/**
 * L'icone Oryven a GAUCHE du grade et du pseudo, dans la liste des joueurs (TAB).
 *
 * Ajoutee au TEXTE du nom (le jeu garde sa mise en page ; le grade du serveur
 * reste intact, l'icone vient devant). Seuls les joueurs qui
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
            Text original = cir.getReturnValue();
            if (original == null) return;
            /* Nick Hider : le faux pseudo aussi dans la liste TAB. */
            original = fr.evergreen.mods.mods.NickHiderMod.remplacer(original);
            if (EverGreenPresence.isBadged(id)) original = BadgeOryven.devant(original);
            cir.setReturnValue(original);
        } catch (Throwable t) {
            // Appelee pour chaque joueur a chaque image : jamais d'exception ici.
        }
    }
}
