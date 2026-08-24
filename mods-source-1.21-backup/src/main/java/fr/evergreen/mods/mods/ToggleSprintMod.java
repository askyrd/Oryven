package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;

public class ToggleSprintMod extends HudMod {
	private boolean sprintToggled = false;

	public ToggleSprintMod() {
		this.x = 10;
		this.y = 220;
		this.color = 0x00FF00;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		String status = sprintToggled ? "Sprint: ON" : "Sprint: OFF";
		drawString(context, status);
	}

	@Override
	public void tick() {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player != null && sprintToggled && !client.player.isSprinting()) {
			client.player.setSprinting(true);
		}
	}

	@Override
	public String getModId() {
		return "togglesprint";
	}
}
