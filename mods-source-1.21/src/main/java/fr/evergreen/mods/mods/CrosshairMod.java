package fr.evergreen.mods.mods;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.ModManager;
import net.fabricmc.fabric.api.client.rendering.v1.hud.HudElementRegistry;
import net.fabricmc.fabric.api.client.rendering.v1.hud.VanillaHudElements;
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

		/* Le centre dans le repere du HUD, qui est reduit par son echelle :
		   la moitie de la largeur NON reduite tombait a 35 % de l'ecran a
		   l'echelle 70 %. */
		final float f = ModManager.facteurEchelle();
		final int cx = Math.round(context.getScaledWindowWidth() / f) / 2;
		final int cy = Math.round(context.getScaledWindowHeight() / f) / 2;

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

	/**
	 * Le viseur du JEU s'efface quand celui-ci est actif.
	 *
	 * Rien ne le retirait : les deux se dessinaient l'un sur l'autre, la
	 * croix vanilla au milieu de nos branches. On remplace l'element
	 * vanilla par un relais qui ne le dessine que mod eteint — eteindre le
	 * mod rend donc le viseur d'origine sans redemarrer.
	 *
	 * Ici et non a la construction : comme les raccourcis, Fabric n'accepte
	 * ces remplacements que pendant l'initialisation du client.
	 */
	@Override
	public void registerKeys() {
		try {
			HudElementRegistry.replaceElement(VanillaHudElements.CROSSHAIR,
				vanilla -> (context, tickCounter) -> {
					if (!isEnabled()) vanilla.render(context, tickCounter);
				});
		} catch (Throwable t) {
			/* API absente : les deux viseurs coexistent, comme avant. */
		}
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
