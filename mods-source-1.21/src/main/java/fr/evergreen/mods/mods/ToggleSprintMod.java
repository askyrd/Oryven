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
	private long depuisOn = 0;
	private int largeurVue = 0;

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
		/* Allume : la ligne se detache sur une pilule verte, avec le temps ecoule a droite (maquette iOS). */
		if (actif && depuisOn == 0) depuisOn = System.currentTimeMillis();
		if (!actif) depuisOn = 0;
		if (actif && largeurVue > 0) {
			fr.evergreen.mods.screen.Draw.roundRect(context, this.x + 3, this.y + 1, largeurVue - 6, StyleHud.hauteurLigne() - 2, 6,
				fr.evergreen.mods.screen.Draw.alpha(0xFF34C759, 55));
		}
		/* Le temps ecoule se pose dans une place RESERVEE a droite de « ON » (des espaces dans la valeur) :
		   sans elle, une pastille seule etait trop etroite et le temps s'ecrasait sur « ON ». */
		String tps = "";
		String valeur = actif ? "ON" : "OFF";
		if (actif) {
			final long s = (System.currentTimeMillis() - depuisOn) / 1000;
			tps = (s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60);
			final int reserve = fr.evergreen.mods.screen.Draw.width("00:00") + 14;
			final int espace = Math.max(1, fr.evergreen.mods.screen.Draw.width(" "));
			StringBuilder sb = new StringBuilder(valeur);
			for (int i = 0; i * espace < reserve; i++) sb.append(' ');
			valeur = sb.toString();
		}
		largeurVue = StyleHud.paire(context, this.x, this.y, "Sprint", valeur, actif ? 0xFF34C759 : 0xFFFFFFFF, actif);
		if (actif) {
			StyleHud.texte(context, tps, this.x + largeurVue - StyleHud.espaceH - fr.evergreen.mods.screen.Draw.width(tps),
				this.y + StyleHud.espaceV, 0xFFFFFFFF);
		}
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
