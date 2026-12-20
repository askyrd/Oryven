package fr.evergreen.mods.mods;

import net.fabricmc.fabric.api.client.keybinding.v1.KeyBindingHelper;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.option.KeyBinding;
import net.minecraft.client.util.InputUtil;
import org.lwjgl.glfw.GLFW;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.Reglage;

public class ToggleSprintMod extends HudMod {
	private boolean sprintToggled = false;

	public ToggleSprintMod() {
		this.x = 10;
		this.y = 220;
		this.color = Draw.ACCENT_T & 0xFFFFFF;   // la pastille porte sa propre couleur d'etat
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		/* Une pastille, comme dans l'arbre 1.8.9 : un etat se LIT
		   mieux en couleur qu'en mot, et « ON » / « OFF » obligeait
		   a lire pour savoir. */
		final boolean actif = sprintToggled;
		if (!actif && opt("masquer_inactif", false)) return;
		StyleHud.paire(context, this.x, this.y, "Sprint", actif ? "ON" : "OFF", actif ? 0xFF34C759 : 0xFF9A9AA4);
	}

	/* L'etat PHYSIQUE de la touche au battement precedent, pour le front
	   montant : tenir la touche ne doit basculer qu'une fois. */
	private boolean enfoncee = false;

	/* Eteint pendant que la bascule est mise : on relache la touche,
	   une seule fois. */
	@Override
	public void tickEteint() {
		if (!sprintToggled) return;
		sprintToggled = false;
		MinecraftClient client = MinecraftClient.getInstance();
		if (client != null && client.options != null) client.options.sprintKey.setPressed(false);
	}

	@Override
	public void tick() {
		/* Rien ne mettait jamais `sprintToggled` a vrai : la pastille restait
		   eteinte et le mod ne faisait rien. On bascule desormais a l'APPUI
		   sur la touche de sprint du jeu, et tant que la bascule est mise on
		   tient cette touche enfoncee pour lui — c'est le jeu qui decide
		   ensuite s'il peut sprinter (faim, en avant...). */
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null || client.options == null) {
			sprintToggled = false;
			enfoncee = false;
			return;
		}
		final KeyBinding touche = client.options.sprintKey;
		final boolean physique = physiquementEnfoncee(client, touche);

		/* Pas de bascule pendant une saisie : taper dans le chat ne doit
		   rien changer a la course. */
		if (client.currentScreen == null && physique && !enfoncee) {
			sprintToggled = !sprintToggled;
			if (!sprintToggled) touche.setPressed(false);
		}
		enfoncee = physique;

		if (sprintToggled) touche.setPressed(true);
	}

	/**
	 * La touche est-elle REELLEMENT enfoncee, au clavier ou a la souris ?
	 *
	 * On ne peut pas demander isPressed() a la touche : c'est nous qui la
	 * tenons enfoncee tant que la bascule est mise.
	 */
	static boolean physiquementEnfoncee(MinecraftClient client, KeyBinding touche) {
		try {
			InputUtil.Key cle = KeyBindingHelper.getBoundKeyOf(touche);
			if (cle == null || cle.getCode() < 0) return false;
			if (cle.getCategory() == InputUtil.Type.MOUSE) {
				return GLFW.glfwGetMouseButton(client.getWindow().getHandle(), cle.getCode())
					== GLFW.GLFW_PRESS;
			}
			if (cle.getCategory() == InputUtil.Type.SCANCODE) return false;
			return InputUtil.isKeyPressed(client.getWindow(), cle.getCode());
		} catch (Throwable t) {
			return false;
		}
	}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.bascule("masquer_inactif", "Masquer quand inactif",
				"La pastille ne s'affiche que lorsque la bascule est mise", false));
	}

	@Override
	public String getModId() {
		return "togglesprint";
	}
}
