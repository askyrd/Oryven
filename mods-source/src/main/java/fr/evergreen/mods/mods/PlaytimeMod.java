package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class PlaytimeMod extends HudMod {
	private long startTime = System.currentTimeMillis();

	public PlaytimeMod() {
		this.x = 10;
		this.y = 70;
		this.color = 0xFFFF00;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		long elapsed = System.currentTimeMillis() - startTime;
		long seconds = (elapsed / 1000) % 60;
		long minutes = (elapsed / 60000) % 60;
		long hours = elapsed / 3600000;

		/* Les heures ne s'affichent que si elles existent : « 0h 3m 12s »
		   fait lire trois nombres pour en retenir un. */
		String duree = hours > 0
			? String.format("%dh %02dm", hours, minutes)
			: String.format("%dm %02ds", minutes, seconds);
		drawPair(context, "Session", duree);
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "playtime";
	}
}
