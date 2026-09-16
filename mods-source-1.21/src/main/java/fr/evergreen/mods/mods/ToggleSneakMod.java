package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;

public class ToggleSneakMod extends HudMod {
	private boolean sneakToggled = false;

	public ToggleSneakMod() {
		this.x = 10;
		this.y = 235;
		this.color = 0x00AA00;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		String status = sneakToggled ? "Sneak: ON" : "Sneak: OFF";
		drawString(context, status);
	}

	@Override
	public void tick() {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player != null && sneakToggled && !client.player.isSneaking()) {
			client.player.setSneaking(true);
		}
	}

	@Override
	public String getModId() {
		return "togglesneak";
	}
}
