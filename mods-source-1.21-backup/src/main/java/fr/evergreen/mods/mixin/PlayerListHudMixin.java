package fr.evergreen.mods.mixin;

import fr.evergreen.mods.EverGreenPresence;
import fr.evergreen.mods.ModManager;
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
 * Ajoute le repere EverGreen devant le pseudo, dans la liste des joueurs.
 *
 * Le repere est prefixe au TEXTE du nom, et non dessine par-dessus la liste.
 * Ce choix evite tout calcul de coordonnees : la liste des joueurs change de
 * largeur selon le nombre de connectes, la presence de tetes, de latence ou
 * d'un en-tete de serveur. Une icone positionnee en pixels finirait par
 * chevaucher quelque chose sur au moins une de ces dispositions, alors qu'un
 * caractere prefixe suit la mise en page quoi qu'il arrive.
 *
 * Seuls les joueurs annonces a l'API portent le repere. Les autres voient
 * une liste strictement inchangee — et les joueurs qui n'utilisent pas
 * EverGreen ne voient jamais aucun repere, puisque ce mixin n'existe pas chez
 * eux.
 */
@Mixin(PlayerListHud.class)
public class PlayerListHudMixin {

    /** Losange plein. Present dans la police par defaut de Minecraft. */
    private static final String MARK = "\u2756 ";

    @Inject(method = "getPlayerName", at = @At("RETURN"), cancellable = true)
    private void evergreen$mark(PlayerListEntry entry, CallbackInfoReturnable<Text> cir) {
        if (!ModManager.isModEnabled("tabbadge")) return;

        try {
            if (entry == null || entry.getProfile() == null) return;

            UUID id = entry.getProfile().getId();
            if (!EverGreenPresence.isBadged(id)) return;

            Text original = cir.getReturnValue();
            if (original == null) return;

            cir.setReturnValue(
                Text.literal(MARK).formatted(Formatting.GREEN).append(original));

        } catch (Exception e) {
            // Cette methode est appelee pour chaque joueur, a chaque image.
            // Une exception qui remonterait ici casserait l'affichage de la
            // liste entiere ; on prefere un badge manquant.
        }
    }
}
