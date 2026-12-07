package fr.evergreen.mods.mixin;

import net.minecraft.client.Mouse;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import fr.evergreen.mods.mods.*;

@Mixin(Mouse.class)
public class MouseMixin {
	/* Annulable : pendant le zoom, la molette regle le grossissement, et
	   ne doit pas AUSSI faire defiler la barre d'objets. */
	@Inject(method = "onMouseScroll", at = @At("HEAD"), cancellable = true)
	private void onScroll(long window, double horizontal, double vertical, CallbackInfo ci) {
		if (ZoomMod.instance != null && ZoomMod.instance.handleScroll(vertical)) ci.cancel();
	}

	/* La signature a change en 1.21.11, et c'est ce qui faisait planter le
	 * jeu au demarrage.
	 *
	 * Elle etait (long, int bouton, int action, int modificateurs) ; elle est
	 * maintenant (long, MouseInput, int action) — les trois entiers separes
	 * sont devenus un objet qui porte le bouton et les modificateurs.
	 *
	 * Rien ne l'a signale avant l'execution. La cible d'un @Inject se resout
	 * au CHARGEMENT, et la compilation ne compare aucun type : le jar se
	 * construisait sans un avertissement, puis Mixin refusait l'injection
	 * avec « Expected (JLnet/minecraft/class_11910;I...) but found (JIII...) »
	 * et le jeu s'arretait. Le nom de la methode etait bon — seuls les types
	 * ne l'etaient plus, ce qu'un controle par nom ne peut pas voir.
	 */
	@Inject(method = "onMouseButton", at = @At("HEAD"), cancellable = true)
	private void onMouseButton(long window,
	                           net.minecraft.client.input.MouseInput input,
	                           int action, CallbackInfo ci) {
		final int button = input.button();
		if (CpsCounterMod.instance != null) CpsCounterMod.instance.recordClick(button, action);
		if (ComboCounterMod.instance != null) ComboCounterMod.instance.recordClick(button, action);
		/* La portee se mesure au COUP, pas au survol. ReachDisplayMod n'a pas
		   de champ `instance` : on le retrouve par son identifiant. */
		if (fr.evergreen.mods.HudRenderer.parId("reach") instanceof ReachDisplayMod reach) {
			reach.recordClick(button, action);
		}
		/* Keystrokes a besoin de l'etat TENU, pas seulement des
		   enfoncements : LWJGL 3 n'expose pas l'etat d'un bouton comme
		   LWJGL 2 le faisait, et sans ce relais la rangee des clics
		   resterait eteinte en permanence. */
		if (KeystrokesMod.instance != null) KeystrokesMod.instance.boutonSouris(button, action);
	}
}
