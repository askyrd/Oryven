package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Lissage;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.Reglage;

public class FpsCounterMod extends HudMod {
	public static FpsCounterMod instance;

	/* Le compteur brut saute : 143, 138, 151, 141. Sur un chiffre redessine
	   soixante fois par seconde, l'oeil voit un scintillement, pas un
	   nombre. Voir Lissage pour le raisonnement complet.

	   Cet arbre affichait la valeur brute, et `Lissage` y dormait sans un
	   seul appel : la meme cadence d'images ne se lisait donc pas de la meme
	   facon d'une version a l'autre, et le reglage « Lisser la mesure »
	   n'existait que d'un cote. */
	private final Lissage lisse = new Lissage();

	/* -1 vaut « aucune mesure encore vue », et se distingue de 0 — une
	   cadence nulle est une valeur possible au tout premier appel. */
	private int dernierBrut = -1;

	public FpsCounterMod() {
		instance = this;
		this.x = 10;
		this.y = 10;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		final int fps = client.getCurrentFps();

		/* La mesure ne se lisse que quand elle CHANGE.
		 *
		 * `getCurrentFps()` ne bouge qu'environ une fois par seconde, mais
		 * render() est appele a chaque image. Lisser a chaque appel ferait
		 * converger l'affichage vers la derniere mesure en soixante pas, ce
		 * qui revient a ne pas lisser du tout — c'est le piege que l'arbre
		 * 1.8.9 documente deja a cet endroit. */
		if (fps != dernierBrut) {
			dernierBrut = fps;
			lisse.mesurer(fps);
		}

		/* Lisse ou brut.
		 *
		 * Le lissage existe parce qu'un nombre qui change vite se lit comme
		 * un scintillement. Mais qui CHASSE une chute d'images veut voir la
		 * chute, pas sa moyenne — et c'est precisement le moment ou l'on
		 * regarde ce compteur. */
		final int affiche = opt("lisser", true) ? lisse.entier() : fps;

		/* Les seuils viennent de StyleHud, comme dans l'arbre 1.8.9 :
		   ce fichier avait les siens, et la meme cadence d'images
		   n'avait donc pas la meme couleur d'une version a l'autre. */
		if (opt("teinte_seuil", true)) {
			this.color = StyleHud.selonSeuil(affiche, 60, 30);
		}
		if (opt("libelle", true)) {
			drawPair(context, "FPS", String.valueOf(affiche));
		} else {
			drawString(context, String.valueOf(affiche));
		}
	}

	@Override
	public void tick() {}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.bascule("lisser", "Lisser la mesure",
				"Sans lissage, le nombre saute a chaque image", true),
			Reglage.bascule("teinte_seuil", "Teinte selon le seuil",
				"Vert au-dessus de 60, rouge sous 30", true),
			Reglage.bascule("libelle", "Afficher « FPS »",
				"Sans le mot, il ne reste que le nombre", true));
	}

	@Override
	public String getModId() {
		return "fps";
	}
}
