package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;

public class FpsCounterMod extends HudMod {
	public static FpsCounterMod instance;

	public FpsCounterMod() {
		instance = this;
		this.x = 10;
		this.y = 10;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		int fps = client.getCurrentFps();
		String text = "FPS: " + fps;
		
		if (fps >= 60) color = 0x00FF00;
		else if (fps >= 30) color = 0xFFAA00;
		else color = 0xFF0000;

		drawString(context, text);
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "fps";
	}
}
