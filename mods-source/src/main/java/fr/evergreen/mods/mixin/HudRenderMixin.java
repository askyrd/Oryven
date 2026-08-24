package fr.evergreen.mods.mixin;

import fr.evergreen.mods.HudRenderer;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.hud.InGameHud;
import net.minecraft.client.util.Window;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Point d'entree du rendu HUD et du battement des mods, en remplacement de
 * HudRenderCallback.EVENT et de ClientTickEvents.
 *
 * Aucun des deux n'a d'equivalent exploitable en 1.8.9 : le module HUD
 * (fabric-rendering-hud-api-v1) n'existe pas pour cette version, et les
 * modules qui portent normalement l'evenement de battement referencent un
 * intermediary perime (voir la note dans build.gradle). Un mixin dans la
 * queue de InGameHud.render(F) sert donc pour les deux : le rendu, comme
 * prevu, et le battement des mods au passage — a soixante appels par
 * seconde plutot que vingt, ce qui ne change rien pour des mods qui ne font
 * que lire un etat courant (sprint, sante, orientation...).
 */
@Mixin(InGameHud.class)
public class HudRenderMixin {

    @Shadow
    private MinecraftClient client;

    @Inject(method = "render(F)V", at = @At("TAIL"))
    private void evergreen$renderHud(float tickDelta, CallbackInfo ci) {
        HudRenderer.tickHud();
        DrawContext context = new DrawContext(new Window(this.client));
        HudRenderer.renderHud(context, new RenderTickCounter(tickDelta));
    }
}
