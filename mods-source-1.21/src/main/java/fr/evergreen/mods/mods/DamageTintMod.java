package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;

public class DamageTintMod extends HudMod {

	/* La part de l'ecran que la vignette mord depuis chaque bord, et le
	   nombre de bandes qui composent son degrade. Memes valeurs que
	   l'arbre 1.8.9 : la teinte doit etre la meme d'une version a
	   l'autre, sinon ce n'est pas le meme client. */
	private static final float PROFONDEUR = 0.14f;
	private static final int BANDES = 16;

	private long lastDamageTime = 0;

	public DamageTintMod() {
		this.x = 0;
		this.y = 0;
		this.color = 0xFF0000;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		/* Une VIGNETTE, pas un voile.
		 *
		 * Cet arbre remplissait l'ecran ENTIER d'un rouge a quarante pour
		 * cent pendant une demi-seconde. Pris trois fois de suite, on ne
		 * voit plus rien de ce qui se passe — c'est-a-dire exactement au
		 * moment ou il faudrait voir. L'arbre 1.8.9 assombrit les BORDS et
		 * laisse le centre libre : on sait qu'on a pris, et on continue de
		 * regarder.
		 *
		 * Seize bandes degradees depuis chaque bord : le degrade evite la
		 * marche franche qu'un seul rectangle laisserait. */
		long ecoule = System.currentTimeMillis() - lastDamageTime;
		final long duree = opt("duree", 500);
		if (ecoule >= duree) return;

		/* La teinte vient de « Hit Color » s'il est actif.
		 *
		 * UNE seule autorite : ce mod-ci peint le voile, l'autre choisit sa
		 * couleur. Sans ce passage, « Couleur des degats » figurait au
		 * catalogue sans rien commander — et la couleur du voile n'etait
		 * reglable que par l'editeur de disposition, ou personne ne la
		 * cherche.
		 *
		 * Lu APRES le retour anticipe : hors voile, il n'y a rien a teinter,
		 * et render() tourne soixante fois par seconde. */
		final int choisie = HitColorMod.teinte();
		final int base = choisie >= 0 ? choisie : color;

		float reste = 1f - (float) ecoule / duree;
		float force = reste * reste;          // extinction douce

		/* L'ecran ENTIER dans le repere du HUD, reduit par son echelle :
		   sans la division, la vignette s'arretait a 70 % de l'ecran. */
		final float f = fr.evergreen.mods.ModManager.facteurEchelle();
		final int w = Math.round(context.getScaledWindowWidth() / f);
		final int h = Math.round(context.getScaledWindowHeight() / f);
		final float part = opt("force", 100) / 100f;

		for (int i = 0; i < BANDES; i++) {
			float t = (float) i / BANDES;
			int alpha = (int) (255 * 0.45f * part * force * (1 - t) * (1 - t));
			if (alpha <= 0) continue;
			int teinte = (alpha << 24) | (base & 0xFFFFFF);

			int bw = Math.max(1, (int) (w * PROFONDEUR / BANDES));
			int bh = Math.max(1, (int) (h * PROFONDEUR / BANDES));
			int dx = i * bw;
			int dy = i * bh;

			context.fill(dx, 0, dx + bw, h, teinte);              // gauche
			context.fill(w - dx - bw, 0, w - dx, h, teinte);      // droite
			context.fill(0, dy, w, dy + bh, teinte);              // haut
			context.fill(0, h - dy - bh, w, h - dy, teinte);      // bas
		}
	}

	/* La vie au battement precedent, -1 tant qu'on n'en sait rien. */
	private float derniereVie = -1f;

	@Override
	public void tick() {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) {
			derniereVie = -1f;
			return;
		}
		/* Un COUP, c'est de la vie qui BAISSE. Le test etait « vie sous le
		   maximum » : le voile restait allume tant que le joueur n'etait pas
		   soigne, donc des minutes entieres. */
		final float vie = client.player.getHealth();
		if (derniereVie >= 0f && vie < derniereVie) {
			lastDamageTime = System.currentTimeMillis();
		}
		derniereVie = vie;
	}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.curseur("duree", "Duree du flash",
				"En millisecondes. Court, il se remarque sans gener", 150, 1200, 50, 500),
			Reglage.curseur("force", "Intensite",
				"En pourcents de l'opacite maximale", 10, 100, 10, 100));
	}

	@Override
	public String getModId() {
		return "damagetint";
	}
}
