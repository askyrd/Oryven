package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.item.ItemStack;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class InventoryHudMod extends HudMod {
	public InventoryHudMod() {
		this.x = 10;
		this.y = 101;
		this.color = Draw.TEXT2 & 0xFFFFFF;   // un simple decompte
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

		/* « 27 / 36 » plutot que « 27 items » : l'information utile est ce
		   qu'il RESTE, et un nombre seul oblige a se rappeler le total. */
		/* Ce qui RESTE se lit plus vite que ce qui est pris quand on
		   ramasse : c'est le chiffre qui tombe a zero qui compte. */
		drawPair(context, "Inventaire", opt("libre", false)
			? ((36 - occupied) + " libres")
			: (occupied + " / 36"));
	}

	@Override
	public void tick() {}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.bascule("libre", "Compter les places LIBRES",
				"Ce qui reste, plutot que ce qui est pris", false));
	}

	@Override
	public String getModId() {
		return "invhud";
	}
}
