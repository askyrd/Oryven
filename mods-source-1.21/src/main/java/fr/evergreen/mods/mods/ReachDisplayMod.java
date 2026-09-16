package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.util.math.Vec3d;
import fr.evergreen.mods.HudMod;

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
		if (client.player != null && client.targetedEntity != null) {
			Vec3d playerPos = client.player.getEyePos();
			Vec3d entityPos = client.targetedEntity.getEntityPos();
			lastReach = playerPos.distanceTo(entityPos);
		}
	}

	@Override
	public String getModId() {
		return "reach";
	}
}
