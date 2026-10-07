package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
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

		/* Lisse ou brut.
		 *
		 * Le lissage existe parce qu'un nombre qui change soixante fois par
		 * seconde se lit comme un scintillement. Mais qui CHASSE une chute
		 * d'images veut voir la chute, pas sa moyenne — et c'est precisement
		 * le moment ou l'on regarde ce compteur. */
		int affiche = opt("lisser", true) ? lisse.entier() : fps;

		/* Seuils communs a tous les affichages « haut = bon » : le meme etat a
		   la meme teinte partout, sinon il faut apprendre chaque mod. */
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
