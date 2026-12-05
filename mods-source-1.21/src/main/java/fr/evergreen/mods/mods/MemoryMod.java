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
