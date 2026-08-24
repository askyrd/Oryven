package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class DirectionHudMod extends HudMod {
	public DirectionHudMod() {
		this.x = 400;
		this.y = 70;
		this.color = 0xFF0000;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		// yaw est un champ direct en 1.8.9 (pas de getYaw()).
		float yaw = client.player.yaw % 360;
		if (yaw < 0) yaw += 360;

		String direction;
		if (yaw < 45 || yaw > 315) direction = "N";
		else if (yaw < 135) direction = "E";
		else if (yaw < 225) direction = "S";
		else direction = "W";

		String text = String.format("Direction: %s (%.0f°)", direction, yaw);
		drawString(context, text);
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "directionhud";
	}
}
