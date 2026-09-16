package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;

public class HitDelayMod extends HudMod {
	public HitDelayMod() {
		this.x = 10;
		this.y = 280;
		this.color = 0xFFAA00;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		int cooldown = client.player.getAttackCooldownProgress(0.0f) == 1.0f ? 0 : (int)(client.player.getAttackCooldownProgress(0.0f) * 100);
		String text = "Hit Cooldown: " + cooldown + "%";
		drawString(context, text);
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "hitdelay";
	}
}
