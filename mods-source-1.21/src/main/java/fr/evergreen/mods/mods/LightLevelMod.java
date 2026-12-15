package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.world.LightType;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.Reglage;

public class LightLevelMod extends HudMod {
	public LightLevelMod() {
		this.x = 10;
		this.y = 205;
		this.color = Draw.AMBRE & 0xFFFFFF;   // ecrase par le seuil des la premiere image
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null || client.world == null) return;
		if (!opt("afficher", true)) return;

		int light = client.world.getLightLevel(LightType.BLOCK, client.player.getBlockPos());
		/* Le seuil depend de la version visee : les creatures
		   apparaissent sous 8 en 1.8, sous 1 dans les versions
		   recentes — dont celle-ci. Un seuil fixe teint donc en rouge
		   des niveaux parfaitement surs, ou l'inverse. */
		final int seuil = opt("seuil", 1);
		this.color = StyleHud.selonSeuil(light, seuil, Math.max(0, seuil - 7));
		drawPair(context, "Light", String.valueOf(light));
	}

	@Override
	public void tick() {}

	/* ------------------------------------------------------------------ */
	/* Luminosite (1.27)                                                   */
	/* ------------------------------------------------------------------ */

	/* Le gamma vise par chaque reglage.
	 *
	 * Le curseur du jeu s'arrete a 1.0 (« Lumineux »). Au-dela, la table de
	 * lumiere extrapole et les zones sombres s'eclaircissent sans que le
	 * plein jour ne change : c'est le principe du « fullbright ». 0 % laisse
	 * le reglage du joueur, 100 % monte a 10 ; Fullbright va a 15, ou plus
	 * aucune ombre ne reste. */
	private static final float GAMMA_MAX_CURSEUR = 10.0f;
	private static final float GAMMA_FULLBRIGHT = 15.0f;

	/**
	 * Le gamma a employer pour la table de lumiere, a la place de celui du
	 * jeu (`vanilla`).
	 *
	 * Appele par LuminositeMixin a CHAQUE recalcul de la table, qui a lieu
	 * a chaque battement : un reglage change s'applique aussitot, et le mod
	 * eteint rend immediatement le gamma du joueur. La valeur du jeu n'est
	 * jamais modifiee, donc jamais ecrite dans options.txt : un arret brutal
	 * en pleine partie ne laisse pas le joueur avec un gamma de 15.
	 */
	public static float gamma(float vanilla) {
		try {
			if (!ModManager.isModEnabled("lightlevel")) return vanilla;
			if ("1".equals(ModManager.option("lightlevel", "fullbright", "0"))) {
				return GAMMA_FULLBRIGHT;
			}
			int pct = Integer.parseInt(ModManager.option("lightlevel", "luminosite", "50"));
			if (pct <= 0) return vanilla;
			if (pct > 100) pct = 100;
			return 1.0f + (GAMMA_MAX_CURSEUR - 1.0f) * pct / 100.0f;
		} catch (RuntimeException e) {
			return vanilla;
		}
	}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.curseur("luminosite", "Luminosite",
				"Au-dela du « Lumineux » du jeu. 0 % = reglage du jeu", 0, 100, 5, 50),
			Reglage.bascule("fullbright", "Fullbright",
				"Tout eclaire, meme les grottes (ignore le curseur)", false),
			Reglage.bascule("afficher", "Afficher le niveau de lumiere",
				"Le chiffre « Light » a l'ecran", true),
			Reglage.curseur("seuil", "Seuil d'apparition",
				"1 pour les versions recentes, 8 pour la 1.8", 0, 15, 1, 1));
	}

	@Override
	public String getModId() {
		return "lightlevel";
	}
}
