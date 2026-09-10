package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class CoordinatesMod extends HudMod {
	public CoordinatesMod() {
		this.x = 10;
		this.y = 40;
		this.color = 0x00FF00;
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
		drawPair(context, "Pos", String.format("%.0f %.0f %.0f", x, y, z));
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "coords";
	}
}
