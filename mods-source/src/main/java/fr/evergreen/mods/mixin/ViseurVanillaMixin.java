package fr.evergreen.mods.mixin;

import fr.evergreen.mods.HudRenderer;
import fr.evergreen.mods.HudMod;
import net.minecraft.client.gui.hud.InGameHud;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Le viseur du jeu s'efface quand celui d'Oryven est allume.
 *
 * La 1.21 remplace l'element CROSSHAIR du HUD (voir CrosshairMod.registerKeys
 * de cet arbre-la). Cet arbre n'avait rien d'equivalent : le viseur du mod se
 * dessinait PAR-DESSUS celui du jeu, et le joueur voyait deux croix
 * superposees, d'epaisseurs differentes.
 *
 * InGameHud.showCrosshair() est la question que le jeu se pose avant de
 * dessiner le sien ; on y repond non tant que le mod est actif.
 *
 * `require = 0` : une cible manquee laisse les deux viseurs, le defaut
 * d'origine, plutot que d'empecher le jeu de demarrer.
 */
@Mixin(InGameHud.class)
public class ViseurVanillaMixin {

    @Inject(method = "showCrosshair", at = @At("HEAD"), cancellable = true, require = 0)
    private void evergreen$viseurOryven(CallbackInfoReturnable<Boolean> cir) {
        try {
            HudMod viseur = HudRenderer.parId("crosshair");
            if (viseur != null && viseur.isEnabled()) cir.setReturnValue(Boolean.FALSE);
        } catch (Throwable ignore) {
            /* Le viseur du jeu reste, simplement. */
        }
    }
}
