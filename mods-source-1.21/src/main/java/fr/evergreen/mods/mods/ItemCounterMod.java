package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;

public class ItemCounterMod extends HudMod {
	public ItemCounterMod() {
		this.x = 10;
		this.y = 190;
		this.color = Draw.TEXT2 & 0xFFFFFF;   // un simple decompte
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		net.minecraft.item.ItemStack main = client.player.getMainHandStack();
		int count = main.getCount();

		/* La pile en main repond « combien m'en reste-t-il la tout de suite » ;
		   l'inventaire entier repond « combien en ai-je ». Les deux comptent, et
		   pas au meme moment. */
		if (opt("inventaire", false) && !main.isEmpty()) {
			int total = 0;
			for (int i = 0; i < client.player.getInventory().size(); i++) {
				net.minecraft.item.ItemStack s = client.player.getInventory().getStack(i);
				if (!s.isEmpty() && s.getItem() == main.getItem()) total += s.getCount();
			}
			count = total;
		}
		drawPair(context, "Objets", String.valueOf(count));
	}

	@Override
	public void tick() {}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.bascule("inventaire", "Compter dans tout l'inventaire",
				"Plutot que la seule pile tenue en main", false));
	}

	@Override
	public String getModId() {
		return "itemcounter";
	}
}
