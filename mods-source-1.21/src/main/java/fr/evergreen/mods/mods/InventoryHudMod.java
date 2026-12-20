package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;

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

		/* Les emplacements OCCUPES, pas la taille du sac.
		 *
		 * `getInventory().size()` rend la CAPACITE — quarante et un, toujours,
		 * quoi qu'on ramasse. Le compteur affichait donc le meme nombre du
		 * debut a la fin de la partie, ce qui ressemble assez a une valeur
		 * juste pour qu'on ne s'en apercoive pas. */
		int occupied = 0;
		for (int i = 0; i < 36; i++) {
			if (!client.player.getInventory().getStack(i).isEmpty()) occupied++;
		}

		/* Ce qui RESTE se lit plus vite que ce qui est pris quand on ramasse :
		   c'est le chiffre qui tombe a zero qui compte. */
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
