package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.HudMod;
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
		for (Waypoint wp : waypoints) {
			double dx = px - wp.x, dy = py - wp.y, dz = pz - wp.z;
			double dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
			String text = String.format("%s (%.0fm)", wp.name, dist);
			drawText(context, text, x, line, color);
			line += 15;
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
}
