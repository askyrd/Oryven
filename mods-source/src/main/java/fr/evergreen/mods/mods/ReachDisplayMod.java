package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.entity.Entity;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class ReachDisplayMod extends HudMod {
	private double lastReach = 0;

	public ReachDisplayMod() {
		this.x = 10;
		this.y = 130;
		this.color = 0x00FFFF;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		String text = String.format("Reach: %.1f blocks", lastReach);
		drawString(context, text);
	}

	@Override
	public void tick() {
		MinecraftClient client = MinecraftClient.getInstance();
		Entity target = client.targetedEntity;
		if (client.player == null || target == null) return;

		// Pas de Vec3d/getEyePos en 1.8.9 : la hauteur des yeux se calcule
		// depuis les champs de position, directement.
		double eyeX = client.player.x;
		double eyeY = client.player.y + client.player.getEyeHeight();
		double eyeZ = client.player.z;

		double dx = eyeX - target.x, dy = eyeY - target.y, dz = eyeZ - target.z;
		lastReach = Math.sqrt(dx * dx + dy * dy + dz * dz);
	}

	@Override
	public String getModId() {
		return "reach";
	}
}
