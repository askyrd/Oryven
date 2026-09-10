package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class ToggleSprintMod extends HudMod {
	private boolean sprintToggled = false;

	public ToggleSprintMod() {
		this.x = 10;
		this.y = 220;
		this.color = 0x00FF00;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		/* Une pastille : la couleur dit l'etat, le mot dit lequel.
		   « Sprint: OFF » gaspillait la moitie de sa largeur a repeter en
		   texte ce que la couleur porte deja — et affichait quelque chose
		   meme quand il n'y avait rien a signaler. */
		StyleHud.pastille(context, this.x, this.y, "Sprint", sprintToggled);
	}

	@Override
	public void tick() {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player != null && sprintToggled && !client.player.isSprinting()) {
			client.player.setSprinting(true);
		}
	}

	@Override
	public String getModId() {
		return "togglesprint";
	}
}
