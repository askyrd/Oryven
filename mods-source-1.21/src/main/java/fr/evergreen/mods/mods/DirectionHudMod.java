package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;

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

		/* Le yaw de Minecraft vaut 0 face au SUD (+Z), 90 a l'ouest, 180 au
		   nord. Pris tel quel, la boussole etait retournee d'un demi-tour :
		   « N » face au sud. On le ramene a un cap ou 0 est le nord. */
		float yaw = (client.player.getYaw() + 180f) % 360;
		if (yaw < 0) yaw += 360;

		/* HUIT points, pas quatre.
		 *
		 * Cet arbre n'en avait que quatre : entre deux, « N » couvrait de 315 a
		 * 45 degres, soit un quart de tour pour une seule lettre. On ne pouvait
		 * pas s'aligner sur une diagonale, qui est pourtant la moitie des cas.
		 * Et l'ouest s'appelait « W » dans une interface francaise. */
		String[] roses = { "N", "NE", "E", "SE", "S", "SO", "O", "NO" };
		String direction = roses[(int) Math.floor(((yaw + 22.5) % 360) / 45)];

		/* La rose suffit pour s'orienter ; l'angle exact sert a aligner une
		   construction ou a decrire un cap a quelqu'un. Les deux ne servent pas
		   au meme moment, et ensemble ils font une ligne deux fois plus large. */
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
