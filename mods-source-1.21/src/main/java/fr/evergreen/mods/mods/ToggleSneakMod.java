package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.Reglage;

public class ToggleSneakMod extends HudMod {
	private boolean sneakToggled = false;

	public ToggleSneakMod() {
		this.x = 10;
		this.y = 235;
		this.color = Draw.ACCENT_T & 0xFFFFFF;   // la pastille porte sa propre couleur d'etat
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		/* Une pastille, comme dans l'arbre 1.8.9 : un etat se LIT
		   mieux en couleur qu'en mot, et « ON » / « OFF » obligeait
		   a lire pour savoir. */
		final boolean actif = sneakToggled;
		if (!actif && opt("masquer_inactif", false)) return;
		StyleHud.pastille(context, this.x, this.y, "Sneak", actif);
	}

	@Override
	public void tick() {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player != null && sneakToggled && !client.player.isSneaking()) {
			client.player.setSneaking(true);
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
		return "togglesneak";
	}
}
