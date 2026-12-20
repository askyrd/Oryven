package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.VieJoueursMod;
import net.minecraft.client.render.entity.PlayerEntityRenderer;
import net.minecraft.scoreboard.Scoreboard;
import net.minecraft.scoreboard.ScoreboardObjective;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Redirect;

/**
 * Retire la ligne « sous le nom » d'un joueur. Le rendu de l'etiquette lit
 * l'objectif du slot 2 ; sans objectif, il ne dessine que le pseudo.
 */
@Mixin(PlayerEntityRenderer.class)
public class VieJoueursMixin {

    @Redirect(method = "method_5185",
              at = @At(value = "INVOKE",
                       target = "Lnet/minecraft/scoreboard/Scoreboard;getObjectiveForSlot(I)Lnet/minecraft/scoreboard/ScoreboardObjective;"),
              require = 0)
    private ScoreboardObjective evergreen$sansVie(Scoreboard tableau, int slot) {
        try {
            if (VieJoueursMod.masquerSousPseudo()) return null;
        } catch (Throwable ignore) {
        }
        return tableau.getObjectiveForSlot(slot);
    }
}
