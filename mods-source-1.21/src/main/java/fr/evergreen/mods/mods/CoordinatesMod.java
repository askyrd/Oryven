package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;

public class CoordinatesMod extends HudMod {
	public CoordinatesMod() {
		this.x = 10;
		this.y = 40;
		this.color = Draw.ACCENT_T & 0xFFFFFF;   // une position est une information neutre
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		double x = client.player.getX();
		double y = client.player.getY();
		double z = client.player.getZ();

		/* Le dixieme de bloc ne sert a rien : on note des coordonnees
		   pour revenir a un endroit, pas pour mesurer. Et dans
		   « 128 -63 512 » l'ordre suffit — les X: Y: Z: doublaient la
		   largeur pour ne rien ajouter. Les deux restent reglables. */
		final int d = opt("decimales", 0);
		final String n = "%." + d + "f";
		final String fmt = opt("axes", false)
			? "X " + n + "  Y " + n + "  Z " + n
			: n + " " + n + " " + n;
		drawPair(context, "Pos", String.format(fmt, x, y, z));
	}

	@Override
	public void tick() {}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.curseur("decimales", "Decimales",
				"Zero suffit pour revenir a un endroit", 0, 2, 1, 0),
			Reglage.bascule("axes", "Nommer les axes",
				"« X 128  Y -63  Z 512 » au lieu de « 128 -63 512 »", false));
	}

	@Override
	public String getModId() {
		return "coords";
	}
}
