package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;

public class InventoryHudMod extends HudMod {
	public InventoryHudMod() {
		this.x = 10;
		this.y = 310;
		this.color = 0xFFFF00;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		drawString(context, "Inventory: " + client.player.getInventory().size() + " items");
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "invhud";
	}
}
