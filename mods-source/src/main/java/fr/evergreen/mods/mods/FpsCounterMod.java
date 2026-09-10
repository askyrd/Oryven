package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Lissage;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

/**
 * Images par seconde.
 *
 * currentFps existe bien en 1.8.9 (voir MinecraftClient) mais son acces est
 * prive — contrairement a la 1.21, ou le champ est visible depuis le mod.
 * Plutot que d'ajouter un fichier d'elargissement d'acces pour un seul
 * champ, le mod compte lui-meme ses propres appels a render() : chacun
 * correspond a une image, puisque HudRenderMixin s'execute une fois par
 * appel a InGameHud.render(F).
 */
public class FpsCounterMod extends HudMod {
	public static FpsCounterMod instance;

	/* Le compteur brut saute : 143, 138, 151, 141. Sur un chiffre redessine
	   soixante fois par seconde, l'oeil voit un scintillement, pas un
	   nombre. Voir Lissage pour le raisonnement complet. */
	private final Lissage lisse = new Lissage();

	private int framesThisSecond = 0;
	private int fps = 0;
	private long windowStart = System.currentTimeMillis();

	public FpsCounterMod() {
		instance = this;
		this.x = 10;
		this.y = 10;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		framesThisSecond++;
		long now = System.currentTimeMillis();
		if (now - windowStart >= 1000) {
			fps = framesThisSecond;
			framesThisSecond = 0;
			windowStart = now;
			/* La mesure ne se lisse qu'une fois par seconde, quand elle est
			   PRISE — pas a chaque image. Lisser au rendu ferait converger
			   l'affichage vers la derniere mesure en soixante pas, ce qui
			   revient a ne pas lisser du tout. */
			lisse.mesurer(fps);
		}

		int affiche = lisse.entier();

		/* Seuils communs a tous les affichages « haut = bon » : le meme etat a
		   la meme teinte partout, sinon il faut apprendre chaque mod. */
		this.color = StyleHud.selonSeuil(affiche, 60, 30);
		drawPair(context, "FPS", String.valueOf(affiche));
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "fps";
	}
}
