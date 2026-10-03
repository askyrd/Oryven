package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.HudMod;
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
		this.color = 0xFFAA00;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null || waypoints.isEmpty()) return;

		double px = client.player.x;
		double py = client.player.y;
		double pz = client.player.z;

		int line = this.y;
		this.lignesDessinees = waypoints.size();
		for (Waypoint wp : waypoints) {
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

	@Override
	public void tick() {}

	public void addWaypoint(String name, double x, double y, double z) {
		waypoints.add(new Waypoint(name, x, y, z));
	}

	@Override
	public String getModId() {
		return "waypoints";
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
