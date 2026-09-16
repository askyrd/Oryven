package fr.evergreen.mods.mods;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;

public class ClockMod extends HudMod {
	private static final DateTimeFormatter formatter = DateTimeFormatter.ofPattern("HH:mm:ss");

	public ClockMod() {
		this.x = 10;
		this.y = 55;
		this.color = 0xFFFFFF;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		String time = LocalTime.now().format(formatter);
		drawString(context, time);
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "clock";
	}
}
