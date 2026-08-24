package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class CrosshairMod extends HudMod {
	public CrosshairMod() {
		this.x = 0;
		this.y = 0;
		this.color = 0xFFFFFF;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		int centerX = context.getScaledWindowWidth() / 2;
		int centerY = context.getScaledWindowHeight() / 2;

		DrawContext.fill(centerX - 8, centerY - 1, centerX - 4, centerY + 1, color);
		DrawContext.fill(centerX + 4, centerY - 1, centerX + 8, centerY + 1, color);
		DrawContext.fill(centerX - 1, centerY - 8, centerX + 1, centerY - 4, color);
		DrawContext.fill(centerX - 1, centerY + 4, centerX + 1, centerY + 8, color);
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "crosshair";
	}
}
