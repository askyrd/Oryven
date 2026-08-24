package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.item.ItemStack;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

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

		// Pas d'API "inventaire" unifiee en 1.8.9 : on compte les cases
		// occupees du tableau principal directement (main[], 36 cases).
		int occupied = 0;
		for (ItemStack stack : client.player.inventory.main) {
			if (stack != null) occupied++;
		}

		drawString(context, "Inventory: " + occupied + " items");
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "invhud";
	}
}
