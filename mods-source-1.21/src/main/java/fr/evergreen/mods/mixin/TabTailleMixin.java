package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.TabEditorMod;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.hud.PlayerListHud;
import net.minecraft.scoreboard.Scoreboard;
import net.minecraft.scoreboard.ScoreboardObjective;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Liste des joueurs (Tab) reduite autour de son centre haut : en 1.21 elle debordait de l'ecran
 * (colonnes coupees, texte qui se chevauche) avec une grande echelle d'interface.
 */
@Mixin(PlayerListHud.class)
public class TabTailleMixin {

    private boolean evergreen$empilee;

    @Inject(method = "render(Lnet/minecraft/client/gui/DrawContext;ILnet/minecraft/scoreboard/Scoreboard;Lnet/minecraft/scoreboard/ScoreboardObjective;)V",
            at = @At("HEAD"), require = 0)
    private void evergreen$avant(DrawContext context, int largeur, Scoreboard tableau,
                                 ScoreboardObjective objectif, CallbackInfo ci) {
        if (this.evergreen$empilee) {
            this.evergreen$empilee = false;
            try { context.getMatrices().popMatrix(); } catch (Throwable ignore) { }
        }
        try {
            final float k = TabEditorMod.facteurTaille();
            if (k >= 0.999f) return;
            final float cx = largeur / 2.0f;
            context.getMatrices().pushMatrix();
            this.evergreen$empilee = true;
            context.getMatrices().translate(cx, 0.0f);
            context.getMatrices().scale(k, k);
            context.getMatrices().translate(-cx, 0.0f);
        } catch (Throwable ignore) {
            this.evergreen$empilee = false;
        }
    }

    @Inject(method = "render(Lnet/minecraft/client/gui/DrawContext;ILnet/minecraft/scoreboard/Scoreboard;Lnet/minecraft/scoreboard/ScoreboardObjective;)V",
            at = @At("RETURN"), require = 0)
    private void evergreen$apres(DrawContext context, int largeur, Scoreboard tableau,
                                 ScoreboardObjective objectif, CallbackInfo ci) {
        if (!this.evergreen$empilee) return;
        this.evergreen$empilee = false;
        try { context.getMatrices().popMatrix(); } catch (Throwable ignore) { }
    }
}
