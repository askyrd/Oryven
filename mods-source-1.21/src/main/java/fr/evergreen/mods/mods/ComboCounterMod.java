package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.entity.LivingEntity;
import net.minecraft.util.hit.EntityHitResult;
import org.lwjgl.glfw.GLFW;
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
		this.color = Draw.WARN & 0xFFFFFF;   // un enchainement est une action, pas une alerte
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

	/**
	 * Un clic gauche ENFONCE — compte seulement s'il touche un etre vivant.
	 *
	 * Chaque clic comptait, enfoncement ET relachement, dans le vide comme
	 * sur un bloc : le « combo » mesurait la nervosite du doigt, pas
	 * l'enchainement de coups. On ne compte plus qu'un coup porte a une
	 * LivingEntity sous le viseur — la cible que le jeu frappera.
	 */
	public void recordClick(int button, int action) {
		if (button != 0 || action != GLFW.GLFW_PRESS) return;
		MinecraftClient client = MinecraftClient.getInstance();
		if (client == null || client.player == null || client.currentScreen != null) return;
		if (!(client.crosshairTarget instanceof EntityHitResult coup)) return;
		if (!(coup.getEntity() instanceof LivingEntity)) return;
		combo++;
		lastHitTime = System.currentTimeMillis();
	}

	/* Le hurtTime du joueur au battement precedent : un enchainement
	   s'arrete quand on est touche soi-meme, et c'est la montee de ce
	   compteur qui le dit. */
	private int dernierHurt = 0;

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
		MinecraftClient client = MinecraftClient.getInstance();
		if (client == null || client.player == null) {
			dernierHurt = 0;
			return;
		}
		final int hurt = client.player.hurtTime;
		if (hurt > dernierHurt) combo = 0;   // touche : l'enchainement est rompu
		dernierHurt = hurt;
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
