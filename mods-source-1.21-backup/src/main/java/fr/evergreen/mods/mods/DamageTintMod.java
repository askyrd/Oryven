package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;

public class DamageTintMod extends HudMod {
	private long lastDamageTime = 0;

	public DamageTintMod() {
		this.x = 0;
		this.y = 0;
		this.color = 0xFF0000;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		if (System.currentTimeMillis() - lastDamageTime < 500) {
			context.fill(0, 0, context.getScaledWindowWidth(), context.getScaledWindowHeight(), 0x66FF0000);
		}
	}

	@Override
	public void tick() {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player != null && client.player.getHealth() < client.player.getMaxHealth()) {
			lastDamageTime = System.currentTimeMillis();
		}
	}

	@Override
	public String getModId() {
		return "damagetint";
	}
}
