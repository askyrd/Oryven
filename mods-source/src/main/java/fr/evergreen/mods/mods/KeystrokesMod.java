package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import fr.evergreen.mods.screen.Draw;
import net.minecraft.client.MinecraftClient;
import org.lwjgl.input.Mouse;

/**
 * Les touches de deplacement et les clics, dessines comme un clavier.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il affichait avant
 * ------------------------------------------------------------------------
 *
 *     [W A S D] lmb | rmb
 *
 * Une ligne de texte ou l'etat se lisait a la casse des lettres. Pour savoir
 * si l'on tient S enfonce, il fallait comparer « s » et « S » du coin de
 * l'oeil, pendant un combat. C'est illisible, et c'est le contraire de ce
 * pour quoi ce mod existe : montrer d'un regard ce que fait l'adversaire —
 * ou soi-meme, en relisant un enregistrement.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il affiche maintenant
 * ------------------------------------------------------------------------
 *
 *              ┌───┐
 *              │ W │
 *          ┌───┼───┼───┐
 *          │ A │ S │ D │
 *          ├───┴───┼───┤
 *          │  LMB  │RMB│
 *          └───────┴───┘
 *
 * De vraies touches, disposees comme sur un clavier, qui s'allument. La
 * position dans l'espace porte l'information — on reconnait « il recule »
 * sans lire une seule lettre. C'est la forme qu'emploient tous les clients
 * de reference, et elle est meilleure pour une raison precise : elle se lit
 * par la peripherie, pas par la lecture.
 *
 * ------------------------------------------------------------------------
 * L'extinction progressive
 * ------------------------------------------------------------------------
 *
 * Une touche relachee ne s'eteint pas d'un coup : elle retombe en un peu
 * plus d'un dixieme de seconde. Sans cela, un appui bref — un tap de recul,
 * un demi-pas — n'apparait que sur une ou deux images et passe inapercu.
 * Ce n'est donc pas une decoration : c'est ce qui rend les appuis courts
 * VISIBLES, et les appuis courts sont precisement ceux qui comptent.
 */
public class KeystrokesMod extends HudMod {

	public static KeystrokesMod instance;

	/** Cote d'une touche carree, et ecart entre deux. */
	private static final int T = 16;
	private static final int E = 1;

	/** Duree de l'extinction apres relachement. */
	private static final long FONDU_MS = 130;

	/* Derniere fois que chaque touche a ete vue enfoncee. -1 : jamais.
	   Ordre : W, A, S, D, clic gauche, clic droit. */
	private final long[] relache = { -1, -1, -1, -1, -1, -1 };
	private final boolean[] tenue = new boolean[6];

	public KeystrokesMod() {
		instance = this;
		this.x = 10;
		this.y = 145;
		this.color = 0xFFFFFF;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client == null || client.options == null) return;

		final long maintenant = System.currentTimeMillis();

		boolean[] etat = {
			client.options.forwardKey.isPressed(),
			client.options.leftKey.isPressed(),
			client.options.backKey.isPressed(),
			client.options.rightKey.isPressed(),
			Mouse.isButtonDown(0),
			Mouse.isButtonDown(1),
		};

		for (int i = 0; i < 6; i++) {
			if (etat[i]) relache[i] = maintenant;
			tenue[i] = etat[i];
		}

		final int largeur = T * 3 + E * 2;

		/* Un seul fond pour l'ensemble, pas un par touche : six fonds
		   superposes donneraient six teintes differentes la ou ils se
		   chevauchent. */
		if (StyleHud.fond) {
			int hauteur = T * 3 + E * 2 + StyleHud.espaceV * 2;
			Draw.roundRect(context, x - StyleHud.espaceH, y - StyleHud.espaceV,
			               largeur + StyleHud.espaceH * 2, hauteur,
			               StyleHud.rayon, StyleHud.couleurFond);
		}

		// Rangee 1 : W, centre.
		touche(context, x + T + E, y, T, "W", 0, maintenant);

		// Rangee 2 : A S D.
		int y2 = y + T + E;
		touche(context, x,                 y2, T, "A", 1, maintenant);
		touche(context, x + T + E,         y2, T, "S", 2, maintenant);
		touche(context, x + (T + E) * 2,   y2, T, "D", 3, maintenant);

		// Rangee 3 : les deux clics. LMB plus large — c'est celui qu'on
		// regarde, et la largeur suit l'usage.
		int y3 = y2 + T + E;
		int lLmb = T * 2 + E;
		toucheLarge(context, x, y3, lLmb, T, "LMB", 4, maintenant);
		toucheLarge(context, x + lLmb + E, y3, T, T, "RMB", 5, maintenant);
	}

	private void touche(DrawContext ctx, int tx, int ty, int cote,
	                    String etiquette, int index, long maintenant) {
		toucheLarge(ctx, tx, ty, cote, cote, etiquette, index, maintenant);
	}

	/**
	 * Une touche, avec son etat.
	 *
	 * L'intensite descend de 1 a 0 pendant le fondu ; le fond et le texte
	 * l'interpolent tous les deux, sinon une touche a demi eteinte
	 * afficherait un texte encore pleinement vif sur un fond deja sombre.
	 */
	private void toucheLarge(DrawContext ctx, int tx, int ty, int l, int h,
	                         String etiquette, int index, long maintenant) {
		float force;
		if (tenue[index]) {
			force = 1f;
		} else if (relache[index] < 0) {
			force = 0f;
		} else {
			long ecoule = maintenant - relache[index];
			force = ecoule >= FONDU_MS ? 0f : 1f - (float) ecoule / FONDU_MS;
		}

		int fond   = Draw.lerp(Draw.alpha(Draw.NEEDLE, 150), Draw.alpha(Draw.LICHEN, 210), force);
		int bord   = Draw.lerp(Draw.alpha(Draw.RULE, 190),   Draw.LICHEN,                  force);
		int texteC = Draw.lerp(Draw.alpha(Draw.HAZE, 220),   0xFF0E1512,                   force);

		Draw.roundRect(ctx, tx, ty, l, h, 1, fond);
		Draw.outline(ctx, tx, ty, l, h, bord);

		/* Etiquette tronquee a la largeur utile : « LMB » ne tient pas dans
		   une touche carree, et le laisser deborder salirait la grille. */
		String e = Draw.truncate(etiquette, l - 2);
		int ex = tx + (l - Draw.width(e)) / 2;
		int ey = ty + (h - 8) / 2;
		StyleHud.texte(ctx, e, ex, ey, texteC);
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "keystrokes";
	}
}
