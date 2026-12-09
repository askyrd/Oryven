package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class DirectionHudMod extends HudMod {
	public DirectionHudMod() {
		this.x = 400;
		this.y = 70;
		this.color = Draw.ACCENT_T & 0xFFFFFF;   // un cap n'a rien d'alarmant
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		/* yaw est un champ direct en 1.8.9 (pas de getYaw()). Il vaut 0 face
		   au SUD (+Z) et 180 au nord : pris tel quel, la boussole affichait
		   « N » face au sud. On le ramene a un cap ou 0 est le nord, comme
		   la 1.21 le fait deja. */
		float yaw = (client.player.yaw + 180f) % 360;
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
		/* La rose suffit pour s'orienter ; l'angle exact sert a aligner
		   une construction ou a decrire un cap a quelqu'un. Les deux ne
		   servent pas au meme moment, et ensemble ils font une ligne deux
		   fois plus large. */
		drawPair(context, "Face", opt("degres", true)
			? (direction + "  " + String.format(java.util.Locale.ROOT, "%.0f", yaw) + "\u00B0")
			: direction);
	}

	@Override
	public void tick() {}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.bascule("degres", "Afficher l'angle",
				"Le cap exact en degres, a cote de la rose", true));
	}

	@Override
	public String getModId() {
		return "directionhud";
	}
}
