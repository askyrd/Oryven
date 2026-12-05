package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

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

		// x/y/z sont des champs directs en 1.8.9, pas des accesseurs getX/Y/Z
		// (introduits bien plus tard, avec le passage a une Position immuable).
		double x = client.player.x;
		double y = client.player.y;
		double z = client.player.z;

		/* Entiers, pas un chiffre apres la virgule. Une position au
		   dixieme de bloc ne sert a rien — on note des coordonnees pour
		   revenir a un endroit, pas pour mesurer — et « 128.4 -63.0 512.7 »
		   est deux fois plus long a lire que « 128 -63 512 » pour la meme
		   information utile.

		   Les trois axes sans leurs lettres : dans « 128 -63 512 » l'ordre
		   suffit, c'est celui que tout le monde emploie. Les X: Y: Z:
		   doublaient la largeur pour ne rien ajouter. */
		final int d = opt("decimales", 0);
		final String n = "%." + d + "f";
		/* Les lettres restent facultatives : dans « 128 -63 512 » l'ordre
		   suffit, c'est celui que tout le monde emploie, et les X: Y: Z:
		   doublaient la largeur pour ne rien ajouter. Mais qui DICTE des
		   coordonnees a voix haute les veut. */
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
