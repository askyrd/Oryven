package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.util.math.Vec3d;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.Reglage;
import java.util.*;

public class WaypointsMod extends HudMod {
	private List<Waypoint> waypoints = new ArrayList<>();

	public WaypointsMod() {
		this.x = 200;
		this.y = 10;
		this.color = Draw.LICHEN & 0xFFFFFF;   // ecrase par le seuil des la premiere image
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null || waypoints.isEmpty()) return;

		Vec3d playerPos = client.player.getEntityPos();
		int y = this.y;
		/* Le plus proche d'abord, et pas tous.
		
		   La liste affichait TOUS les reperes, dans l'ordre ou ils
		   avaient ete poses : avec vingt bases marquees, vingt lignes
		   de HUD, dont dix-neuf a des milliers de blocs. */
		/* Ce que tick() a classe, rien de plus. */
		final java.util.List<Waypoint> liste = prets;
		if (liste.isEmpty()) return;
		this.lignesDessinees = liste.size();

		for (int i = 0; i < liste.size(); i++) {
			Waypoint wp = liste.get(i);
			double dist = playerPos.distanceTo(wp.pos);
			/* Paire libelle/valeur et teinte selon la distance, comme dans
			   l'arbre 1.8.9 : le nom sert a reconnaitre, le nombre a decider. */
			StyleHud.paire(context, this.x, y, wp.name,
							   String.format("%.0f m", dist),
							   StyleHud.selonSeuilInverse(dist, 32, 128));
			y += StyleHud.hauteurLigne() + 1;
		}
	}

	/* Le classement se fait au BATTEMENT, pas a l'image.
	 *
	 * Vingt reperes tries soixante fois par seconde, pour un ordre qui ne
	 * change qu'en se deplacant. C'est la regle du depot — render dessine,
	 * tick calcule — et un test la tient dans l'autre arbre. */
	@Override
	public void tick() {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client == null || client.player == null || waypoints.isEmpty()) {
			prets = java.util.List.of();
			return;
		}

		final Vec3d pos = client.player.getEntityPos();
		java.util.List<Waypoint> liste = new java.util.ArrayList<>(waypoints);
		if (opt("tri", true)) {
			/* Au CARRE : on ne compare que des distances entre elles, et la
			   racine ne change pas l'ordre. */
			liste.sort(java.util.Comparator.comparingDouble(
				w -> pos.squaredDistanceTo(w.pos)));
		}
		final int max = Math.min(liste.size(), opt("lignes", 8));
		prets = java.util.List.copyOf(liste.subList(0, max));
	}

	/* Ce que render lit. Publiee d'un coup et IMMUABLE : le fil de rendu
	   et le fil de jeu ne sont pas le meme. */
	private java.util.List<Waypoint> prets = java.util.List.of();

	public void addWaypoint(String name, Vec3d pos) {
		waypoints.add(new Waypoint(name, pos));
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

	static class Waypoint {
		String name;
		Vec3d pos;

		Waypoint(String name, Vec3d pos) {
			this.name = name;
			this.pos = pos;
		}
	}

	/* Combien de reperes la derniere image a dessines.
	   Mesure, pas devinee : le joueur en pose et en retire en cours de
	   partie, et la hauteur du bloc suit. */
	private int lignesDessinees = 1;

	@Override
	public int hauteur() {
		return Math.max(1, lignesDessinees) * (15);
	}
}
