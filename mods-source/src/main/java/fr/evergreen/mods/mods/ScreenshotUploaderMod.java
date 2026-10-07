package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class ScreenshotUploaderMod extends HudMod {
	private long lastScreenshot = 0;

	public ScreenshotUploaderMod() {
		this.x = 10;
		this.y = 385;
		this.color = Draw.EMBER & 0xFFFFFF;   // une action ponctuelle
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		if (System.currentTimeMillis() - lastScreenshot < 3000) {
			drawString(context, "Screenshot taken!");
		}
	}

	@Override
	public void tick() {}

	public void takeScreenshot() {
		lastScreenshot = System.currentTimeMillis();
		EverGreenModsEntrypoint.LOGGER.info("Screenshot saved");
	}

	@Override
	public String getModId() {
		return "screenshot";
	}
}
