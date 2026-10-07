package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

/**
 * Viseur personnalise.
 *
 * ------------------------------------------------------------------------
 * Ce qui manquait
 * ------------------------------------------------------------------------
 *
 * Quatre traits fixes, de la meme couleur en toutes circonstances. Un viseur
 * qui ne reagit a rien n'apporte rien sur celui du jeu : il change la forme,
 * pas l'information.
 *
 * Or l'information qu'un viseur peut donner, et que le viseur vanilla ne
 * donne pas, c'est « ce que je vise est atteignable ». En combat, c'est la
 * seule chose qu'on lui demande.
 *
 * ------------------------------------------------------------------------
 * L'ecart au centre
 * ------------------------------------------------------------------------
 *
 * Les quatre traits laissent un vide au milieu. Ce vide n'est pas
 * decoratif : un viseur plein masque exactement le point qu'on essaie de
 * regarder. C'est pour cela qu'aucun viseur de tir n'est plein.
 */
public class CrosshairMod extends HudMod {

	/** Ecart au centre, longueur et epaisseur de chaque trait. */
	private static final int ECART_DEFAUT = 4;
	private static final int LONGUEUR_DEFAUT = 4;
	private static final int EPAISSEUR = 1;

	/** Teinte quand une cible est visee. */
	private static final int CIBLE = 0xFFE27C72;

	public CrosshairMod() {
		this.x = 0;
		this.y = 0;
		this.color = 0xFFFFFF;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client == null) return;

		/* Rien pendant qu'un ecran est ouvert : le viseur se dessinerait
		   par-dessus l'inventaire, ou le menu, ou une enclume. */
		if (client.currentScreen != null) return;
		if (client.options != null && client.options.hudHidden) return;

		final int cx = context.getScaledWindowWidth() / 2;
		final int cy = context.getScaledWindowHeight() / 2;

		/* targetedEntity est ce que le jeu a lui-meme resolu sous le viseur.
		   Le recalculer ici donnerait un resultat qui pourrait differer de
		   celui qui decidera reellement du coup — donc un viseur qui ment
		   au moment ou il compte. */
		final boolean vise = client.targetedEntity != null;
		final int teinte = vise ? CIBLE : (0xFF000000 | (color & 0xFFFFFF));

		/* Un ecart plus large quand une cible est visee : le changement de
		   couleur seul est invisible pour qui distingue mal le rouge, et la
		   forme se lit par la peripherie. Deux signaux, une seule cause. */
		/* L'ecart et la longueur se reglent : un viseur dense gene la visee
		   de pres, un viseur large se perd sur un decor charge. Ils
		   s'ecartent d'un pixel de plus quand une creature est visee —
		   c'est le retour qui dit qu'on touchera. */
		final int ECART = opt("ecart", ECART_DEFAUT);
		final int LONGUEUR = opt("longueur", LONGUEUR_DEFAUT);
		final int e = vise ? ECART + 1 : ECART;

		if (opt("point", false)) {
			/* Un point central, pour qui prefere un repere unique a quatre
			   branches. Il remplace les branches, il ne s'y ajoute pas. */
			DrawContext.fill(cx - EPAISSEUR, cy - EPAISSEUR,
								 cx + EPAISSEUR, cy + EPAISSEUR, teinte);
			return;
		}

		// Horizontaux.
		DrawContext.fill(cx - e - LONGUEUR, cy - EPAISSEUR, cx - e, cy + EPAISSEUR, teinte);
		DrawContext.fill(cx + e, cy - EPAISSEUR, cx + e + LONGUEUR, cy + EPAISSEUR, teinte);
		// Verticaux.
		DrawContext.fill(cx - EPAISSEUR, cy - e - LONGUEUR, cx + EPAISSEUR, cy - e, teinte);
		DrawContext.fill(cx - EPAISSEUR, cy + e, cx + EPAISSEUR, cy + e + LONGUEUR, teinte);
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
