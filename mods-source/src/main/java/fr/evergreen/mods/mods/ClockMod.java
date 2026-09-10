package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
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
	private static final SimpleDateFormat formatter = new SimpleDateFormat("HH:mm:ss");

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
		String time = formatter.format(new Date());
		drawString(context, time);
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "clock";
	}
}
