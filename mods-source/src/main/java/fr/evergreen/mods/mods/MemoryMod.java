package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class MemoryMod extends HudMod {
	public MemoryMod() {
		this.x = 10;
		this.y = 85;
		this.color = 0xFF6666;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		Runtime runtime = Runtime.getRuntime();
		long max = runtime.maxMemory() / 1024 / 1024;
		long used = (runtime.totalMemory() - runtime.freeMemory()) / 1024 / 1024;

		String text = String.format("RAM: %d/%d MB", used, max);
		drawString(context, text);
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "memory";
	}
}
