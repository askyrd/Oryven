package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import org.lwjgl.input.Mouse;

/** Voir CpsCounterMod pour le choix du sondage par image plutot que par callback. */
public class ComboCounterMod extends HudMod {
	public static ComboCounterMod instance;
	private int combo = 0;
	private long lastHitTime = 0;
	private static final long COMBO_RESET_TIME = 1000; // defaut, reglable
	private boolean wasDown = false;

	public ComboCounterMod() {
		instance = this;
		this.x = 10;
		this.y = 100;
		this.color = Draw.EMBER & 0xFFFFFF;   // un enchainement est une action, pas une alerte
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		boolean down = Mouse.isButtonDown(0);
		if (down && !wasDown) recordClick();
		wasDown = down;

		updateCombo();
		if (combo > 0) {
			drawPair(context, "Combo", String.valueOf(combo));
		}
	}

	public void updateCombo() {
		/* Le delai avant remise a zero depend du rythme du serveur : une
		   seconde convient a un combo d'epee, et coupe un enchainement a
		   l'arc ou deux tirs sont espaces de davantage. */
		if (System.currentTimeMillis() - lastHitTime > opt("delai", (int) COMBO_RESET_TIME)) {
			combo = 0;
		}
	}

	public void recordClick() {
		combo++;
		lastHitTime = System.currentTimeMillis();
	}

	@Override
	public void tick() {}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.curseur("delai", "Delai de remise a zero",
				"En millisecondes, depuis le dernier coup", 400, 4000, 100, 1000));
	}

	@Override
	public String getModId() {
		return "combo";
	}
}
