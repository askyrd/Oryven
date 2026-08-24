package fr.evergreen.mods.mods;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;

public class CrosshairMod extends HudMod {
	public CrosshairMod() {
		this.x = 0;
		this.y = 0;
		this.color = 0xFFFFFF;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		// Render custom crosshair at screen center
		int centerX = context.getScaledWindowWidth() / 2;
		int centerY = context.getScaledWindowHeight() / 2;

		// Draw crosshair lines
		context.fill(centerX - 8, centerY - 1, centerX - 4, centerY + 1, color);
		context.fill(centerX + 4, centerY - 1, centerX + 8, centerY + 1, color);
		context.fill(centerX - 1, centerY - 8, centerX + 1, centerY - 4, color);
		context.fill(centerX - 1, centerY + 4, centerX + 1, centerY + 8, color);
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "crosshair";
	}
}
