package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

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

		/* La couleur suit la part LIBRE, pas la part utilisee : c'est le
		   manque de memoire qui gene, et un pourcentage utilise eleve n'est
		   inquietant que rapporte au total. */
		double libre = max <= 0 ? 100 : 100.0 * (max - used) / max;
		this.color = StyleHud.selonSeuil(libre, 40, 20);
		/* En pourcents, « 14 % » tient en quatre caracteres la ou
		   « 1624/10923 Mo » en prend quinze. Sur un HUD ou chaque ligne
		   dispute sa place aux autres, c'est la difference entre une
		   colonne lisible et une colonne qui deborde. */
		drawPair(context, "RAM", opt("pourcent", false)
			? (max <= 0 ? "?" : Math.round(100.0 * used / max) + " %")
			: used + "/" + max + " Mo");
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
