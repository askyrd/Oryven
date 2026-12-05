package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;

public class CoordinatesHudMod extends HudMod {
	public CoordinatesHudMod() {
		this.x = 10;
		this.y = 415;
		this.color = Draw.ACCENT_T & 0xFFFFFF;   // une position est une information neutre
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		int bx = client.player.getBlockX();
		int by = client.player.getBlockY();
		int bz = client.player.getBlockZ();

		/* Les lettres sont facultatives : dans « 128 -63 512 » l'ordre suffit,
		   c'est celui que tout le monde emploie, et les X: Y: Z: doublaient la
		   largeur pour ne rien ajouter. Mais qui DICTE des coordonnees a voix
		   haute les veut. */
		drawPair(context, "Block", opt("axes", false)
			? ("X " + bx + "  Y " + by + "  Z " + bz)
			: (bx + " " + by + " " + bz));
	}

	@Override
	public void tick() {}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.bascule("axes", "Nommer les axes",
				"« X 128  Y -63  Z 512 » au lieu de « 128 -63 512 »", false));
	}

	@Override
	public String getModId() {
		return "coordshud";
	}
}
