package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;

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

		int count = client.player.getMainHandStack().getCount();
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
