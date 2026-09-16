package fr.evergreen.mods.mods;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;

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

		String text = String.format("Playtime: %dh %dm %ds", hours, minutes, seconds);
		drawString(context, text);
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "playtime";
	}
}
