package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class DirectionHudMod extends HudMod {
	public DirectionHudMod() {
		this.x = 400;
		this.y = 70;
		this.color = 0xFF0000;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		// yaw est un champ direct en 1.8.9 (pas de getYaw()).
		float yaw = client.player.yaw % 360;
		if (yaw < 0) yaw += 360;

		/* Index sur huit secteurs de 45 degres, decale d'un demi-secteur
		   pour que chaque nom soit CENTRE sur sa direction plutot que de
		   commencer dessus. */
		String[] roses = { "N", "NE", "E", "SE", "S", "SO", "O", "NO" };
		String direction = roses[(int) Math.floor(((yaw + 22.5) % 360) / 45)];

		/* Huit directions, pas quatre. Les quatre cardinales seules font
		   sauter l'affichage de « N » a « E » sans rien entre les deux :
		   sur un trajet en diagonale — le cas le plus courant — la lettre
		   ne bougeait pas pendant quatre-vingt-dix degres de rotation.

		   La lettre est la valeur, les degres la precision : c'est la
		   lettre qu'on lit en marchant, le nombre qu'on lit en alignant
		   un chemin. */
		drawPair(context, "Face", direction + "  " + String.format("%.0f", yaw) + "\u00B0");
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "directionhud";
	}
}
