package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.screen.Draw;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;

/**
 * Les touches de deplacement et les clics, dessines.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il affichait, et pourquoi c'etait insuffisant
 * ------------------------------------------------------------------------
 *
 * Une ligne de texte : « [W A S D] LMB | RMB », ou chaque touche relachee
 * devenait un tiret. Il fallait LIRE pour savoir ce qui etait enfonce, et
 * lire prend plus de temps que le coup d'oeil pour lequel cet affichage
 * existe. L'arbre 1.8.9 dessine depuis une grille de touches qui s'allument ;
 * les deux versions du meme client ne montraient pas la meme chose.
 *
 * ------------------------------------------------------------------------
 * Le fondu
 * ------------------------------------------------------------------------
 *
 * Une touche relachee ne s'eteint pas d'un coup mais en cent trente
 * millisecondes. Sans ce fondu, une frappe rapide — un tapotement de sprint,
 * un enchainement de clics — clignote trop vite pour qu'on voie quoi que ce
 * soit : la touche est deja eteinte a l'image suivante.
 *
 * ------------------------------------------------------------------------
 * Les clics viennent du mixin, pas d'une lecture directe
 * ------------------------------------------------------------------------
 *
 * LWJGL 3 n'expose pas l'etat d'un bouton comme LWJGL 2 le faisait. C'est
 * MouseMixin qui relaie les enfoncements et les relachements — le meme
 * chemin que le compteur de clics, qui fonctionne deja.
 */
public class KeystrokesMod extends HudMod {

	public static KeystrokesMod instance;

	/** Cote d'une touche carree par defaut, et ecart entre deux. */
	private static final int T_DEFAUT = 16;
	private static final int E = 1;

	/** Duree de l'extinction apres relachement. */
	private static final long FONDU_MS = 130;

	/* Derniere fois que chaque touche a ete vue enfoncee. -1 : jamais.
	   Ordre : W, A, S, D, clic gauche, clic droit. */
	private final long[] relache = { -1, -1, -1, -1, -1, -1 };
	private final boolean[] tenue = new boolean[6];

	/* L'etat des deux boutons, tenu par le mixin. LWJGL 3 ne permet pas de
	   l'interroger a la demande comme LWJGL 2 le faisait. */
	private boolean clicGauche = false;
	private boolean clicDroit = false;

	public KeystrokesMod() {
		instance = this;
		this.x = 10;
		this.y = 145;
		this.color = 0xFFFFFF;
	}

	/** Appele par MouseMixin. `action` vaut 1 a l'enfoncement, 0 au relachement. */
	public void boutonSouris(int bouton, int action) {
		if (bouton == 0) clicGauche = action == 1;
		if (bouton == 1) clicDroit = action == 1;
	}

	/* Le cote reel, relu a chaque rendu.

	   Il etait constant : seize pixels, quelle que soit la resolution et
	   quelle que soit la place deja prise. Sur un ecran charge, la grille des
	   touches est le bloc le plus encombrant du HUD, et c'est le premier
	   qu'on voudrait reduire. */
	private int cote() {
		return opt("taille", T_DEFAUT);
	}

	/* Les deux clics, montres ou non. Ils occupent une rangee entiere. */
	private boolean avecSouris() {
		return opt("souris", true);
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
			clicGauche,
			clicDroit,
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
		touche(context, x + T + E, y, T, nom(client.options.forwardKey, "W"), 0, maintenant);

		// Rangee 2 : A S D.
		int y2 = y + T + E;
		touche(context, x,               y2, T, nom(client.options.leftKey, "A"), 1, maintenant);
		touche(context, x + T + E,       y2, T, nom(client.options.backKey, "S"), 2, maintenant);
		touche(context, x + (T + E) * 2, y2, T, nom(client.options.rightKey, "D"), 3, maintenant);

		if (!souris) return;

		// Rangee 3 : les deux clics. LMB plus large — c'est celui qu'on
		// regarde, et la largeur suit l'usage.
		int y3 = y2 + T + E;
		int lLmb = T * 2 + E;
		toucheLarge(context, x, y3, lLmb, T, "LMB", 4, maintenant);
		toucheLarge(context, x + lLmb + E, y3, T, T, "RMB", 5, maintenant);
	}

	/* Le nom de la touche REELLEMENT liee, pas « W » en dur : sur un clavier
	   AZERTY on avance avec Z, et un joueur qui a remappe ses touches voyait
	   s'allumer une lettre qu'il n'utilise pas. GLFW connait la disposition
	   du clavier ; la 1.8.9, elle, nomme les touches par leur position. */
	private static String nom(net.minecraft.client.option.KeyBinding k, String defaut) {
		try {
			String n = k.getBoundKeyLocalizedText().getString();
			if (n == null || n.isEmpty()) return defaut;
			return n.length() <= 2 ? n.toUpperCase(java.util.Locale.ROOT) : n;
		} catch (RuntimeException e) {
			return defaut;
		}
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
	public void tick() {}

	@Override
	public String getModId() {
		return "keystrokes";
	}
}
