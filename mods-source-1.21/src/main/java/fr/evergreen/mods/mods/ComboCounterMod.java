package fr.evergreen.mods.mods;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;

public class ComboCounterMod extends HudMod {
	public static ComboCounterMod instance;
	private int combo = 0;
	private long lastHitTime = 0;
	private static final long COMBO_RESET_TIME = 1000; // defaut, reglable

	public ComboCounterMod() {
		instance = this;
		this.x = 10;
		this.y = 100;
		this.color = Draw.EMBER & 0xFFFFFF;   // un enchainement est une action, pas une alerte
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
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

	public void recordClick(int button) {
		if (button == 0) { // Left click
			combo++;
			lastHitTime = System.currentTimeMillis();
		}
	}

	/**
	 * La remise a zero, qui ne se faisait jamais.
	 *
	 * `MouseMixin` appelait bien `recordClick`, mais rien n'appelait
	 * `updateCombo` : le compteur montait et ne redescendait pas. Le reglage
	 * « Delai de remise a zero » existait donc sans effet aucun — un reglage
	 * qui ment, ce qui est pire qu'un reglage absent. L'arbre 1.8.9, lui,
	 * l'appelait depuis son render().
	 *
	 * Ici c'est `tick()` et non `render()` : c'est une mise a jour d'ETAT, et
	 * l'etat ne se change pas dans le dessin — regle que hud-style verifie.
	 * Vingt battements par seconde suffisent amplement pour un delai qui se
	 * compte en centaines de millisecondes.
	 */
	@Override
	public void tick() {
		updateCombo();
	}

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
