package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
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

	/** Cote d'une touche carree par defaut, et ecart entre deux. */
	private static final int T_DEFAUT = 16;
	private static final int E = 1;

	/* Le cote reel, relu a chaque rendu.
	   Il etait constant : seize pixels, quelle que soit la resolution et
	   quelle que soit la place deja prise. Sur un ecran charge, la grille
	   des touches est le bloc le plus encombrant du HUD, et c'est le
	   premier qu'on voudrait reduire. */
	private int cote() {
		return opt("taille", T_DEFAUT);
	}

	/* Les deux clics, montres ou non.
	   Ils occupent une rangee entiere. Qui suit ses touches de deplacement
	   sans s'interesser a sa souris gagne un tiers de la hauteur. */
	private boolean avecSouris() {
		return opt("souris", true);
	}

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

		final int T = cote();
		final boolean souris = avecSouris();
		final int largeur = T * 3 + E * 2;
		final int rangees = souris ? 3 : 2;

		/* Un seul fond pour l'ensemble, pas un par touche : six fonds
		   superposes donneraient six teintes differentes la ou ils se
		   chevauchent. */
		if (StyleHud.fond) {
			int hauteur = T * rangees + E * (rangees - 1) + StyleHud.espaceV * 2;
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
		if (!souris) return;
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

		int fond   = Draw.lerp(Draw.alpha(Draw.BG2, 150), Draw.alpha(Draw.ACCENT_T, 210), force);
		int bord   = Draw.lerp(Draw.alpha(Draw.LINE, 190),   Draw.ACCENT_T,                  force);
		int texteC = Draw.lerp(Draw.alpha(Draw.TEXT2, 220),   0xFF0E1512,                   force);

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

	/* La boite declaree suit les reglages, sinon l'editeur de disposition
	   dessinerait un cadre de la taille d'avant autour d'une grille qui a
	   change — et le rangement automatique empilerait dessus. */
	@Override
	public int hauteur() {
		int r = avecSouris() ? 3 : 2;
		return cote() * r + E * (r - 1);
	}

	@Override
	public int largeur() {
		return cote() * 3 + E * 2;
	}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.curseur("taille", "Cote d'une touche",
				"En pixels de HUD, avant l'echelle", 8, 28, 2, T_DEFAUT),
			Reglage.bascule("souris", "Montrer les clics",
				"La rangee LMB / RMB sous les touches de deplacement", true));
	}

	@Override
	public String getModId() {
		return "keystrokes";
	}
}
