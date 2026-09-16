package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;

public class PotionHudMod extends HudMod {
	public PotionHudMod() {
		this.x = 10;
		this.y = 325;
		this.color = 0xFF00FF;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		int effectCount = client.player.getStatusEffects().size();
		drawString(context, "Active Effects: " + effectCount);
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "potionhud";
	}
}
