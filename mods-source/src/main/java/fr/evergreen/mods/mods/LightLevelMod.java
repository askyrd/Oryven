package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class LightLevelMod extends HudMod {
	public LightLevelMod() {
		this.x = 10;
		this.y = 205;
		this.color = 0xFFDD00;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null || client.world == null) return;

		// Pas de LightType (introduit plus tard, pour distinguer ciel et
		// blocs) : getLightLevel(pos) renvoie directement le niveau combine.
		int light = client.world.getLightLevel(client.player.getBlockPos());
		String text = "Light: " + light;
		drawString(context, text);
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "lightlevel";
	}
}
