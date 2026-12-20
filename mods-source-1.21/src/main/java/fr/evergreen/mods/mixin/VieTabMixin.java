package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.VieJoueursMod;
import net.minecraft.client.gui.hud.PlayerListHud;
import net.minecraft.scoreboard.ScoreboardObjective;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.ModifyVariable;

/**
 * Retire la colonne de coeurs (ou de score) de la liste TAB : sans objectif,
 * le jeu ne dessine aucune colonne. On remplace l'objectif recu par null
 * plutot que d'annuler renderScoreboardObjective, dont l'un des parametres
 * (PlayerListHud.ScoreDisplayEntry) n'est pas accessible.
 */
@Mixin(PlayerListHud.class)
public class VieTabMixin {

    @ModifyVariable(method = "render(Lnet/minecraft/client/gui/DrawContext;ILnet/minecraft/scoreboard/Scoreboard;Lnet/minecraft/scoreboard/ScoreboardObjective;)V",
                    at = @At("HEAD"), argsOnly = true, require = 0)
    private ScoreboardObjective evergreen$sansVie(ScoreboardObjective objectif) {
        try {
            if (VieJoueursMod.masquerTab()) return null;
        } catch (Throwable ignore) {
        }
        return objectif;
    }
}
