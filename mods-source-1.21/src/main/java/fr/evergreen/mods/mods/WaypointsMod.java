package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.util.math.Vec3d;
import fr.evergreen.mods.HudMod;
import java.util.*;

public class WaypointsMod extends HudMod {
	private List<Waypoint> waypoints = new ArrayList<>();

	public WaypointsMod() {
		this.x = 200;
		this.y = 10;
		this.color = 0xFFAA00;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null || waypoints.isEmpty()) return;

		Vec3d playerPos = client.player.getEntityPos();
		int y = this.y;
		this.lignesDessinees = waypoints.size();
		for (Waypoint wp : waypoints) {
			double dist = playerPos.distanceTo(wp.pos);
			String text = String.format("%s (%.0fm)", wp.name, dist);
			drawText(context, text, x, y, color);
			y += 15;
		}
	}

	@Override
	public void tick() {}

	public void addWaypoint(String name, Vec3d pos) {
		waypoints.add(new Waypoint(name, pos));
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
