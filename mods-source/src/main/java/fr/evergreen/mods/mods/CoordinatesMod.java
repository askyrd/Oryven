package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class CoordinatesMod extends HudMod {
	public CoordinatesMod() {
		this.x = 10;
		this.y = 40;
		this.color = 0x00FF00;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		// x/y/z sont des champs directs en 1.8.9, pas des accesseurs getX/Y/Z
		// (introduits bien plus tard, avec le passage a une Position immuable).
		double x = client.player.x;
		double y = client.player.y;
		double z = client.player.z;

		String text = String.format("X: %.1f Y: %.1f Z: %.1f", x, y, z);
		drawString(context, text);
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "coords";
	}
}
