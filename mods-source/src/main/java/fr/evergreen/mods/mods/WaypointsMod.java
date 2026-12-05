package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

import java.util.ArrayList;
import java.util.List;

public class WaypointsMod extends HudMod {

	/* Le nombre d'emplacements proposes.
	 *
	 * Huit, comme les macros d'AutoText : assez pour une base, un portail, un
	 * village et quelques mines, et pas au point que la liste des reglages
	 * deborde de l'ecran. Le reglage « Reperes affiches » est borne au meme
	 * nombre — en proposer seize a l'affichage quand huit seulement peuvent
	 * exister serait annoncer une capacite qui n'existe pas. */
	private static final int SLOTS = 8;

	/**
	 * Les reperes, tels qu'ils sont regles.
	 *
	 * ------------------------------------------------------------------
	 * Pourquoi ils viennent des reglages
	 * ------------------------------------------------------------------
	 *
	 * La liste etait un champ, rempli par un seul `addWaypoint()` que PERSONNE
	 * n'appelait. Elle restait donc vide pour toute la partie : le mod se
	 * laissait activer, declarait deux reglages, et n'affichait jamais une
	 * ligne. Rien ne le signalait — un mod qui ne dessine rien ressemble a un
	 * mod qu'on n'a rien a montrer.
	 *
	 * Les reperes sont desormais huit reglages de texte, de la forme
	 * « nom, x, y, z ». Cela donne d'un coup ce qui manquait : les poser, les
	 * modifier, les effacer, et les retrouver au lancement suivant — le tout
	 * par le chemin de reglages qui existait deja, sans nouveau mecanisme.
	 *
	 * Une ligne illisible est IGNOREE, en silence. Elle est forcement en cours
	 * de frappe — on tape « Base, 120 » avant d'avoir fini — et clignoter une
	 * erreur a chaque caractere serait pire que de ne rien montrer.
	 */
	private List<Waypoint> lire() {
		final List<Waypoint> out = new ArrayList<Waypoint>();
		for (int i = 0; i < SLOTS; i++) {
			final Waypoint w = analyser(opt("repere_" + (i + 1), ""));
			if (w != null) out.add(w);
		}
		return out;
	}

	/** « nom, x, y, z » ou null si la ligne ne dit pas cela. */
	private static Waypoint analyser(String ligne) {
		if (ligne == null) return null;
		final String[] p = ligne.split(",");
		if (p.length < 4) return null;
		try {
			final String nom = p[0].trim();
			/* Un repere sans nom serait une ligne de distance sans sujet. */
			if (nom.length() == 0) return null;
			return new Waypoint(nom,
				Double.parseDouble(p[1].trim()),
				Double.parseDouble(p[2].trim()),
				Double.parseDouble(p[3].trim()));
		} catch (NumberFormatException e) {
			return null;
		}
	}

	public WaypointsMod() {
		this.x = 200;
		this.y = 10;
		this.color = Draw.ACCENT_T & 0xFFFFFF;   // ecrase par le seuil des la premiere image
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		double px = client.player.x;
		double py = client.player.y;
		double pz = client.player.z;

		/* Ce que tick() a classe, rien de plus.
		
		   La liste affichait TOUS les reperes, dans l'ordre ou ils avaient
		   ete poses : avec vingt bases marquees, vingt lignes de HUD, dont
		   dix-neuf a des milliers de blocs. Ce qu'on cherche d'un coup
		   d'oeil, c'est ce qui est pres. */
				final List<Waypoint> liste = prets;
		if (liste.isEmpty()) return;

		int line = this.y;
		this.lignesDessinees = liste.size();
		for (int i = 0; i < liste.size(); i++) {
			Waypoint wp = liste.get(i);
			double dx = px - wp.x, dy = py - wp.y, dz = pz - wp.z;
			double dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

			/* La distance se colore : vert quand on y est presque, sourd
			   quand c'est loin. Seuil inverse — ici, bas veut dire proche.
			   Toutes les lignes de la meme couleur obligeaient a comparer
			   des nombres pour savoir laquelle viser. */
			StyleHud.paire(context, this.x, line, wp.name,
			               String.format("%.0f m", dist),
			               StyleHud.selonSeuilInverse(dist, 32, 128));

			/* L'interligne vient du style commun : ce fichier avait 15, la
			   liste d'armure 13, le tableau des scores autre chose encore. */
			line += StyleHud.hauteurLigne() + 1;
		}
	}

	/* Le classement se fait au BATTEMENT, pas a l'image.
	 *
	 * Il etait dans render() : vingt reperes tries soixante fois par
	 * seconde, pour un ordre qui ne change qu'en se deplacant. C'est la
	 * regle du depot — render dessine, tick calcule — et un test la tient
	 * (voir hud-style.test.js), parce que c'est le genre de cout qui ne
	 * se voit jamais a la relecture.
	 *
	 * Le resultat est publie d'un coup dans un champ que render lit : le
	 * rendu ne voit donc jamais une liste a moitie triee. */
	@Override
	public void tick() {
		MinecraftClient client = MinecraftClient.getInstance();
		final List<Waypoint> waypoints = lire();
		if (client == null || client.player == null || waypoints.isEmpty()) {
			prets = java.util.Collections.emptyList();
			return;
		}

		final double px = client.player.x;
		final double py = client.player.y;
		final double pz = client.player.z;

		List<Waypoint> liste = new ArrayList<Waypoint>(waypoints);
		if (opt("tri", true)) {
			java.util.Collections.sort(liste, new java.util.Comparator<Waypoint>() {
				public int compare(Waypoint a, Waypoint b) {
					return Double.compare(carre(a, px, py, pz), carre(b, px, py, pz));
				}
			});
		}

		/* La limite du reglage s'applique ICI.
		 *
		 * Elle ne s'appliquait pas : ce fichier publiait toute la liste, et
		 * « Reperes affiches » ne faisait donc rien — alors que l'arbre 1.21,
		 * lui, en tenait compte. Un reglage sans effet est pire qu'un reglage
		 * absent : on le change, rien ne bouge, et l'on cherche la cause
		 * ailleurs. */
		final int max = Math.min(liste.size(), opt("lignes", SLOTS));
		prets = java.util.Collections.unmodifiableList(
			new ArrayList<Waypoint>(liste.subList(0, max)));
	}

	/* Ce que render lit. Une liste IMMUABLE publiee d'un coup : le fil de
	   rendu et le fil de jeu ne sont pas le meme, et une liste modifiee
	   en place pendant un parcours leve. */
	private List<Waypoint> prets = java.util.Collections.emptyList();

	@Override
	public java.util.List<Reglage> reglages() {
		final java.util.List<Reglage> out = new ArrayList<Reglage>();

		out.add(Reglage.curseur("lignes", "Reperes affiches",
			"Les plus proches d'abord", 1, SLOTS, 1, SLOTS));
		out.add(Reglage.bascule("tri", "Trier par distance",
			"Sinon, dans l'ordre des emplacements", true));

		for (int i = 0; i < SLOTS; i++) {
			out.add(Reglage.texte("repere_" + (i + 1),
				"Repere " + (i + 1),
				"nom, x, y, z  —  vide pour l'effacer",
				"", Reglage.TEXTE_MAX));
		}
		return out;
	}

	@Override
	public String getModId() {
		return "waypoints";
	}

	/** Distance au carre d'un repere a un point. */
	private static double carre(Waypoint w, double x, double y, double z) {
		double dx = x - w.x, dy = y - w.y, dz = z - w.z;
		/* Au CARRE : on ne compare que des distances entre elles, et la
		   racine carree ne change pas l'ordre — elle coute seulement une
		   operation par comparaison, a chaque image. */
		return dx * dx + dy * dy + dz * dz;
	}

	static class Waypoint {
		String name;
		double x, y, z;

		Waypoint(String name, double x, double y, double z) {
			this.name = name;
			this.x = x;
			this.y = y;
			this.z = z;
		}
	}

	/* Combien de reperes la derniere image a dessines.
	   Mesure, pas devinee : le joueur en pose et en retire en cours de
	   partie, et la hauteur du bloc suit. */
	private int lignesDessinees = 1;

	@Override
	public int hauteur() {
		return Math.max(1, lignesDessinees) * (StyleHud.hauteurLigne() + 1);
	}
}
