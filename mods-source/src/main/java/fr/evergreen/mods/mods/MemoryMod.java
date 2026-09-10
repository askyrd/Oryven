package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class MemoryMod extends HudMod {
	public MemoryMod() {
		this.x = 10;
		this.y = 85;
		this.color = 0xFF6666;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		Runtime runtime = Runtime.getRuntime();
		long max = runtime.maxMemory() / 1024 / 1024;
		long used = (runtime.totalMemory() - runtime.freeMemory()) / 1024 / 1024;

		/* La couleur suit la part LIBRE, pas la part utilisee : c'est le
		   manque de memoire qui gene, et un pourcentage utilise eleve n'est
		   inquietant que rapporte au total. */
		double libre = max <= 0 ? 100 : 100.0 * (max - used) / max;
		this.color = StyleHud.selonSeuil(libre, 40, 20);
		drawPair(context, "RAM", used + "/" + max + " Mo");
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "memory";
	}
}
