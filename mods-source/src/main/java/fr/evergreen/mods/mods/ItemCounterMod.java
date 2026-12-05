package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.item.ItemStack;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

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

		// Une pile vide est representee par null en 1.8.9 (pas d'ItemStack.EMPTY,
		// introduit plus tard), et count est un champ, pas getCount().
		ItemStack stack = client.player.getMainHandStack();
		int count = stack == null ? 0 : stack.count;

		/* La pile en main repond « combien m'en reste-t-il la tout de
		   suite » ; l'inventaire entier repond « combien en ai-je ». Les
		   deux comptent, et pas au meme moment. */
		if (opt("inventaire", false) && stack != null) {
			int total = 0;
			for (ItemStack s : client.player.inventory.main) {
				if (s != null && s.getItem() == stack.getItem()) total += s.count;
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
