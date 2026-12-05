package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class ToggleSprintMod extends HudMod {
	private boolean sprintToggled = false;

	public ToggleSprintMod() {
		this.x = 10;
		this.y = 220;
		this.color = Draw.ACCENT_T & 0xFFFFFF;   // la pastille porte sa propre couleur d'etat
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		/* Une pastille : la couleur dit l'etat, le mot dit lequel.
		   « Sprint: OFF » gaspillait la moitie de sa largeur a repeter en
		   texte ce que la couleur porte deja — et affichait quelque chose
		   meme quand il n'y avait rien a signaler. */
		/* Une pastille eteinte en permanence occupe une ligne pour dire
		   « rien ». Qui n'emploie la bascule qu'au long cours prefere
		   qu'elle disparaisse quand elle ne sert pas. */
		final boolean actif = sprintToggled;
		if (!actif && opt("masquer_inactif", false)) return;
		StyleHud.pastille(context, this.x, this.y, "Sprint", actif);
	}

	@Override
	public void tick() {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player != null && sprintToggled && !client.player.isSprinting()) {
			client.player.setSprinting(true);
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
