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
	private List<Waypoint> waypoints = new ArrayList<Waypoint>();

	public WaypointsMod() {
		this.x = 200;
		this.y = 10;
		this.color = Draw.LICHEN & 0xFFFFFF;   // ecrase par le seuil des la premiere image
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null || waypoints.isEmpty()) return;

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

		final int max = liste.size();
		prets = liste.subList(0, max);
	}

	/* Ce que render lit. Une liste IMMUABLE publiee d'un coup : le fil de
	   rendu et le fil de jeu ne sont pas le meme, et une liste modifiee
	   en place pendant un parcours leve. */
	private List<Waypoint> prets = java.util.Collections.emptyList();

	public void addWaypoint(String name, double x, double y, double z) {
		waypoints.add(new Waypoint(name, x, y, z));
	}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.curseur("lignes", "Reperes affiches",
				"Les plus proches d'abord", 1, 16, 1, 8),
			Reglage.bascule("tri", "Trier par distance",
				"Sinon, dans l'ordre ou ils ont ete poses", true));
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
