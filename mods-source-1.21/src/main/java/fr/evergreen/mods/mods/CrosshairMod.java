package fr.evergreen.mods.mods;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import net.minecraft.client.MinecraftClient;

/**
 * Viseur de confort.
 *
 * Il repond a la CIBLE : ses branches s'ecartent d'un pixel et virent au
 * rouge quand une creature est visee. C'est le retour qui dit qu'on
 * touchera, et c'est tout l'interet d'un viseur personnalise — celui-ci
 * etait fige, et n'apportait donc rien au viseur du jeu.
 *
 * Porte depuis l'arbre 1.8.9, ou cette version vit depuis le 03/10.
 */
public class CrosshairMod extends HudMod {

	/** La teinte quand une creature est dans la ligne de mire. */
	private static final int CIBLE = 0xFFE27C72;

	private static final int ECART_DEFAUT = 4;
	private static final int LONGUEUR_DEFAUT = 4;
	private static final int EPAISSEUR = 1;

	public CrosshairMod() {
		this.x = 0;
		this.y = 0;
		this.color = 0xFFFFFF;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client == null) return;
		/* Pas de viseur par-dessus un ecran ouvert, ni quand le joueur a
		   masque son interface : les deux cas disent explicitement
		   « ne dessine pas sur le jeu ». */
		if (client.currentScreen != null) return;
		if (client.options != null && client.options.hudHidden) return;

		final int cx = context.getScaledWindowWidth() / 2;
		final int cy = context.getScaledWindowHeight() / 2;

		/* Il repond a la cible, comme dans l'arbre 1.8.9 : les branches
		   s'ecartent d'un pixel et virent au rouge quand une creature est
		   visee. C'est le retour qui dit qu'on touchera — un viseur figé
		   ne l'a jamais dit. */
		final boolean vise = client.targetedEntity != null;
		final int teinte = vise ? CIBLE : (0xFF000000 | (color & 0xFFFFFF));

		final int ECART = opt("ecart", ECART_DEFAUT);
		final int LONGUEUR = opt("longueur", LONGUEUR_DEFAUT);
		final int e = vise ? ECART + 1 : ECART;

		if (opt("point", false)) {
			/* Un point central, pour qui prefere un repere unique a quatre
			   branches. Il remplace les branches, il ne s'y ajoute pas. */
			context.fill(cx - EPAISSEUR, cy - EPAISSEUR,
						 cx + EPAISSEUR, cy + EPAISSEUR, teinte);
			return;
		}

		context.fill(cx - e - LONGUEUR, cy - EPAISSEUR, cx - e, cy + EPAISSEUR, teinte);
		context.fill(cx + e, cy - EPAISSEUR, cx + e + LONGUEUR, cy + EPAISSEUR, teinte);
		context.fill(cx - EPAISSEUR, cy - e - LONGUEUR, cx + EPAISSEUR, cy - e, teinte);
		context.fill(cx - EPAISSEUR, cy + e, cx + EPAISSEUR, cy + e + LONGUEUR, teinte);
	}

	@Override
	public void tick() {}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.curseur("ecart", "Ecart au centre",
				"Plus il est grand, plus le centre reste degage", 1, 10, 1, ECART_DEFAUT),
			Reglage.curseur("longueur", "Longueur des branches",
				"", 1, 10, 1, LONGUEUR_DEFAUT),
			Reglage.bascule("point", "Un point au lieu des branches",
				"Le repere le plus discret possible", false));
	}

	@Override
	public String getModId() {
		return "crosshair";
	}
}
