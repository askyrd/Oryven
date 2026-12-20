package fr.evergreen.mods.mods;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;

public class PlaytimeMod extends HudMod {
	private long startTime = System.currentTimeMillis();

	public PlaytimeMod() {
		this.x = 10;
		this.y = 70;
		this.color = Draw.TEXT2 & 0xFFFFFF;   // une duree n'est ni bonne ni mauvaise
	}

	/* Cache : le texte ne change qu'une fois par seconde. */
	private String cacheTexte = null;
	private long cacheSec = -1;
	private boolean cacheAvec = false;

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		long elapsed = System.currentTimeMillis() - startTime;
		final boolean avecSecondes = opt("secondes", false);
		final long sec = elapsed / 1000;
		if (cacheTexte != null && sec == cacheSec && avecSecondes == cacheAvec) {
			drawPair(context, "Session", cacheTexte);
			return;
		}
		long seconds = (elapsed / 1000) % 60;
		long minutes = (elapsed / 60000) % 60;
		long hours = elapsed / 3600000;

		/* « 0h 3m 12s » des la premiere minute : le zero occupait de la place
		   pour dire qu'il n'y avait rien a dire. Au-dela d'une heure, ce sont
		   les secondes qui ne servent plus — et qui font bouger la ligne a
		   chaque battement, ce qui attire l'oeil pour rien. */
		String duree = hours > 0
			? (opt("secondes", false)
				? String.format("%dh %02dm %02ds", hours, minutes, seconds)
				: String.format("%dh %02dm", hours, minutes))
			: String.format("%dm %02ds", minutes, seconds);
		cacheTexte = duree;
		cacheSec = sec;
		cacheAvec = avecSecondes;
		drawPair(context, "Session", duree);
	}

	@Override
	public void tick() {}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.bascule("secondes", "Secondes au-dela d'une heure",
				"Sinon, « 2h 14m » s'arrete a la minute", false));
	}

	@Override
	public String getModId() {
		return "playtime";
	}
}
