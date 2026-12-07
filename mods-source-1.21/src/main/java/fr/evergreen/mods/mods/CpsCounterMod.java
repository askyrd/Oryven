package fr.evergreen.mods.mods;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;
import java.util.*;

public class CpsCounterMod extends HudMod {
	public static CpsCounterMod instance;
	private final Queue<Long> clickTimes = new LinkedList<>();
	private static final long CPS_WINDOW = 1000; // 1 second

	public CpsCounterMod() {
		instance = this;
		this.x = 10;
		this.y = 115;
		this.color = Draw.AMBRE & 0xFFFFFF;   // une cadence se surveille
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		drawPair(context, "CPS", String.valueOf(getAverageCps()));
	}

	public void recordClick(int button, int action) {
		if (action != 1) return;           // enfoncement seulement

		/* Quel bouton on compte.
		 *
		 * Le mod comptait le gauche, et seulement lui. C'est le bon defaut —
		 * c'est avec lui qu'on frappe — mais pas le seul usage : qui mesure
		 * sa cadence de clic droit, pour poser des blocs ou bloquer a
		 * l'epee, n'avait aucun moyen de la voir. */
		final String quel = opt("bouton", "g");
		boolean compte = "gd".equals(quel) ? (button == 0 || button == 1)
						: "d".equals(quel) ? button == 1
						: button == 0;
		/* Eteint, le mod ne compte rien : le mixin l'appelle quand meme, et
		   la file n'etait purgee qu'au DESSIN — qui n'a pas lieu mod eteint
		   ou HUD masque. Elle grossissait alors sans fin. */
		if (!isEnabled()) return;
		if (compte) clickTimes.offer(System.currentTimeMillis());
		purger();
	}

	/* Un ENTIER : un nombre de clics dans la derniere seconde n'a pas de
	   decimale, et l'ancien double s'affichait « 5.0 ». */
	private int getAverageCps() {
		purger();
		return clickTimes.size();
	}

	private void purger() {
		long now = System.currentTimeMillis();
		while (!clickTimes.isEmpty() && now - clickTimes.peek() > CPS_WINDOW) {
			clickTimes.poll();
		}
	}

	@Override
	public void tick() {
		purger();
	}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.choix("bouton", "Bouton compte",
				"Celui dont on mesure la cadence",
				new String[] { "g", "d", "gd" },
				new String[] { "Gauche", "Droit", "Les deux" }, "g"));
	}

	@Override
	public String getModId() {
		return "cps";
	}
}
