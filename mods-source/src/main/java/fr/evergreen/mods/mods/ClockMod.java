package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import java.text.SimpleDateFormat;
import java.util.Date;

public class ClockMod extends HudMod {
	// SimpleDateFormat plutot que java.time.DateTimeFormatter : identique en
	// pratique ici, et evite toute question de disponibilite de java.time
	// sur un bytecode cible Java 8 (present depuis 8, donc en fait sans
	// risque — mais SimpleDateFormat est ce que ce code aurait employe a
	// l'epoque de la 1.8.9, et reste plus court a l'usage).
	/* Quatre formats, construits une fois : SimpleDateFormat n'est pas sur
	   en acces concurrent, mais le rendu est monofil et c'est le seul
	   appelant. En reconstruire un par image couterait une allocation
	   soixante fois par seconde pour afficher l'heure. */
	private static final SimpleDateFormat H24_S = new SimpleDateFormat("HH:mm:ss");
	private static final SimpleDateFormat H24   = new SimpleDateFormat("HH:mm");
	private static final SimpleDateFormat H12_S = new SimpleDateFormat("h:mm:ss a");
	private static final SimpleDateFormat H12   = new SimpleDateFormat("h:mm a");

	private String cacheTexte = null;
	private long cacheMaj = 0;
	private SimpleDateFormat cacheFormat = null;

	public ClockMod() {
		this.x = 10;
		this.y = 55;
		this.color = 0xFFFFFF;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		/* Pas de libelle : une heure se reconnait a sa forme, « Heure 21:04 »
		   n'apprend rien de plus. Le fond commun suffit a la detacher du
		   decor, ce qui etait le seul probleme. */
		final boolean h24 = "24".equals(opt("format", "24"));
		final boolean secondes = opt("secondes", true);
		SimpleDateFormat f = h24 ? (secondes ? H24_S : H24) : (secondes ? H12_S : H12);
		final long maintenant = System.currentTimeMillis();
		if (cacheTexte == null || maintenant - cacheMaj >= 200 || cacheFormat != f) {
			cacheTexte = f.format(new Date(maintenant));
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
			Reglage.choix("format", "Format", "Horloge sur 24 heures ou sur 12",
				new String[] { "24", "12" }, new String[] { "24 h", "12 h" }, "24"),
			Reglage.bascule("secondes", "Secondes",
				"Les afficher rend l'heure mouvante, ce qui attire l'oeil", true));
	}

	@Override
	public String getModId() {
		return "clock";
	}
}
