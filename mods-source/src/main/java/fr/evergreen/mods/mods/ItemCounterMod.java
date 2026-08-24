package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.item.ItemStack;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class ItemCounterMod extends HudMod {
	public ItemCounterMod() {
		this.x = 10;
		this.y = 190;
		this.color = 0x00FFFF;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		// Une pile vide est representee par null en 1.8.9 (pas d'ItemStack.EMPTY,
		// introduit plus tard), et count est un champ, pas getCount().
		ItemStack stack = client.player.getMainHandStack();
		int count = stack == null ? 0 : stack.count;
		String text = "Items: " + count;
		drawString(context, text);
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "itemcounter";
	}
}
