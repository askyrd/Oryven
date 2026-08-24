package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.util.math.BlockPos;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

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

		BlockPos pos = client.player.getBlockPos();
		String text = "Block: " + pos.getX() + ", " + pos.getY() + ", " + pos.getZ();
		drawString(context, text);
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "coordshud";
	}
}
