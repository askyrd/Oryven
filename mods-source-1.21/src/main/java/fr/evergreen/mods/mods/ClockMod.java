package fr.evergreen.mods.mods;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;

public class ClockMod extends HudMod {
	/* Quatre formats, construits une fois. DateTimeFormatter est sur en
	   acces concurrent, contrairement a SimpleDateFormat que la 1.8.9
	   doit employer — mais en construire un par image couterait quand
	   meme une allocation soixante fois par seconde. */
	private static final DateTimeFormatter H24_S = DateTimeFormatter.ofPattern("HH:mm:ss");
	private static final DateTimeFormatter H24   = DateTimeFormatter.ofPattern("HH:mm");
	private static final DateTimeFormatter H12_S = DateTimeFormatter.ofPattern("h:mm:ss a");
	private static final DateTimeFormatter H12   = DateTimeFormatter.ofPattern("h:mm a");

	private String cacheTexte = null;
	private long cacheMaj = 0;
	private Object cacheFormat = null;

	public ClockMod() {
		this.x = 10;
		this.y = 55;
		this.color = 0xFFFFFF;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		final boolean h24 = "24".equals(opt("format", "24"));
		final boolean secondes = opt("secondes", true);
		DateTimeFormatter f = h24 ? (secondes ? H24_S : H24)
							  : (secondes ? H12_S : H12);
		final long maintenant = System.currentTimeMillis();
		if (cacheTexte == null || maintenant - cacheMaj >= 200 || cacheFormat != f) {
			cacheTexte = LocalTime.now().format(f);
			cacheMaj = maintenant;
			cacheFormat = f;
		}
		drawString(context, cacheTexte);
	}

	@Override
	public void tick() {}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.choix("format", "Format",
				"Horloge sur 24 heures ou sur 12",
				new String[] { "24", "12" },
				new String[] { "24 h", "12 h" }, "24"),
			Reglage.bascule("secondes", "Secondes",
				"Les afficher rend l'heure mouvante, ce qui attire l'oeil", true));
	}

	@Override
	public String getModId() {
		return "clock";
	}
}
