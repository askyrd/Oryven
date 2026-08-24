package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;

public class CoordinatesHudMod extends HudMod {
	public CoordinatesHudMod() {
		this.x = 10;
		this.y = 415;
		this.color = 0x00FF00;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		int bx = client.player.getBlockX();
		int by = client.player.getBlockY();
		int bz = client.player.getBlockZ();

		String text = String.format("Block: %d, %d, %d", bx, by, bz);
		drawString(context, text);
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "coordshud";
	}
}
