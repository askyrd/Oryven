package fr.evergreen.mods.mixin;

import com.mojang.blaze3d.platform.GlStateManager;
import fr.evergreen.mods.mods.TabEditorMod;
import net.minecraft.client.gui.hud.PlayerListHud;
import net.minecraft.scoreboard.Scoreboard;
import net.minecraft.scoreboard.ScoreboardObjective;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Liste des joueurs (Tab) reduite autour de son centre haut, reglable. */
@Mixin(PlayerListHud.class)
public class TabTailleMixin {

    private boolean evergreen$empilee;

    @Inject(method = "render(ILnet/minecraft/scoreboard/Scoreboard;Lnet/minecraft/scoreboard/ScoreboardObjective;)V",
            at = @At("HEAD"), require = 0)
    private void evergreen$avant(int largeur, Scoreboard tableau, ScoreboardObjective objectif, CallbackInfo ci) {
        if (this.evergreen$empilee) {
            this.evergreen$empilee = false;
            try { GlStateManager.popMatrix(); } catch (Throwable ignore) { }
        }
        try {
            final float k = TabEditorMod.facteurTaille();
            if (k >= 0.999f) return;
            final float cx = largeur / 2.0f;
            GlStateManager.pushMatrix();
            this.evergreen$empilee = true;
            GlStateManager.translate(cx, 0.0f, 0.0f);
            GlStateManager.scale(k, k, 1.0f);
            GlStateManager.translate(-cx, 0.0f, 0.0f);
        } catch (Throwable ignore) {
            this.evergreen$empilee = false;
        }
    }

    @Inject(method = "render(ILnet/minecraft/scoreboard/Scoreboard;Lnet/minecraft/scoreboard/ScoreboardObjective;)V",
            at = @At("RETURN"), require = 0)
    private void evergreen$apres(int largeur, Scoreboard tableau, ScoreboardObjective objectif, CallbackInfo ci) {
        if (!this.evergreen$empilee) return;
        this.evergreen$empilee = false;
        try { GlStateManager.popMatrix(); } catch (Throwable ignore) { }
    }
}
