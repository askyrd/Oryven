package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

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

		int effectCount = client.player.getStatusEffectInstances().size();
		drawPair(context, "Effets", String.valueOf(effectCount));
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "potionhud";
	}
}
