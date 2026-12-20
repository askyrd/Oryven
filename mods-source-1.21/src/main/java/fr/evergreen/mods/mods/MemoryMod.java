package fr.evergreen.mods.mods;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.Reglage;

public class MemoryMod extends HudMod {
	public MemoryMod() {
		this.x = 10;
		this.y = 85;
		this.color = Draw.TEXT2 & 0xFFFFFF;   // ecrase par le seuil des la premiere image
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		Runtime runtime = Runtime.getRuntime();
		long max = runtime.maxMemory() / 1024 / 1024;
		long used = (runtime.totalMemory() - runtime.freeMemory()) / 1024 / 1024;

		/* La teinte suit la part LIBRE, pas l'utilisee : c'est elle qui
		   dit s'il reste de la marge. Meme regle que l'arbre 1.8.9. */
		double libre = max <= 0 ? 100 : 100.0 * (max - used) / max;
		this.color = StyleHud.selonSeuil(libre, 40, 20);
		drawPair(context, "RAM", opt("pourcent", false)
			? (max <= 0 ? "?" : Math.round(100.0 * used / max) + " %")
			: String.format(java.util.Locale.ROOT, "%.2f Go / %.2f Go", used / 1024.0, max / 1024.0));
		/* La barre verte sous la ligne, comme les cartes iOS. */
		final int bx = this.x + StyleHud.espaceH, by = this.y + StyleHud.hauteurLigne() - 1;
		final int bl = 110;
		StyleHud.reserver(this.x, by - 1, bl + StyleHud.espaceH * 2, 9);
		Draw.roundRect(context, bx, by, bl, 5, 2, Draw.alpha(0xFFFFFFFF, 60));
		final int rempli = max <= 0 ? 0 : (int) Math.round(bl * Math.min(1.0, (double) used / max));
		if (rempli > 0) Draw.roundRect(context, bx, by, rempli, 5, 2, 0xFF34C759);
	}

	@Override
	public int hauteur() {
		return StyleHud.hauteurLigne() + 8;
	}

	@Override
	public void tick() {}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.bascule("pourcent", "En pourcents",
				"Plus court que « 1624/10923 Mo »", false));
	}

	@Override
	public String getModId() {
		return "memory";
	}
}
