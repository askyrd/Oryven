package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class DamageTintMod extends HudMod {
	private long lastDamageTime = 0;
	private float lastHealth = -1;

	public DamageTintMod() {
		this.x = 0;
		this.y = 0;
		this.color = 0xFF0000;
	}

	/** Duree de l'effet. */
	private static final long DUREE_MS = 500;

	/** Profondeur de la vignette, en part de l'ecran. */
	private static final float PROFONDEUR = 0.14f;
	private static final int BANDES = 16;

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		long ecoule = System.currentTimeMillis() - lastDamageTime;
		/* La duree decidait a la place du joueur : un demi-seconde
		   convient en survie, et masque la moitie d'un echange en PvP. */
		final long duree = opt("duree", (int) DUREE_MS);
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

		/* Deux defauts corriges ici, et le second etait le pire.
		 *
		 * 1. L'aplat couvrait TOUT l'ecran. Prendre un coup rendait donc le
		 *    jeu momentanement illisible — au moment precis ou l'on a le
		 *    plus besoin de voir. Une vignette teinte les bords et laisse
		 *    le centre libre : on sait qu'on a ete touche sans etre aveugle.
		 *
		 * 2. La teinte s'arretait NET a 500 ms. Un aplat qui disparait d'un
		 *    coup se lit comme un defaut d'affichage, pas comme un retour.
		 *    Elle s'efface desormais, au carre : vif tout de suite, puis
		 *    rapidement discret.
		 *
		 * La forme est celle de MotionBlurMod, deja en service dans ce
		 * paquet — meme construction en bandes, meme attenuation. Autant
		 * reprendre ce qui marche que reinventer un degrade. */
		float reste = 1f - (float) ecoule / duree;
		float force = reste * reste;

		final int w = largeurVue(context);
		final int h = hauteurVue(context);

		for (int i = 0; i < BANDES; i++) {
			float t = (float) i / BANDES;
			int alpha = (int) (255 * 0.45f * (opt("force", 100) / 100f)
					      * force * (1 - t) * (1 - t));
			if (alpha <= 0) continue;
			int teinte = (alpha << 24) | (base & 0xFFFFFF);

			int bw = Math.max(1, (int) (w * PROFONDEUR / BANDES));
			int bh = Math.max(1, (int) (h * PROFONDEUR / BANDES));

			context.fill(i * bw, 0, (i + 1) * bw, h, teinte);
			context.fill(w - (i + 1) * bw, 0, w - i * bw, h, teinte);
			context.fill(0, i * bh, w, (i + 1) * bh, teinte);
			context.fill(0, h - (i + 1) * bh, w, h - i * bh, teinte);
		}
	}

	@Override
	public void tick() {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) {
			/* Hors partie : on oublie la vie, sans quoi rejoindre un monde avec
			   moins de vie que le precedent declenchait un flash sans coup. */
			lastHealth = -1;
			return;
		}

		float health = client.player.getHealth();
		// Comparaison a la sante precedente, pas au max : getMaxHealth() ne
		// bouge jamais en survie normale, donc l'original ne detectait les
		// degats qu'une fois — au premier tick sous le maximum — et jamais
		// plus ensuite.
		if (lastHealth >= 0 && health < lastHealth) {
			lastDamageTime = System.currentTimeMillis();
		}
		lastHealth = health;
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
