package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.entity.Entity;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class ReachDisplayMod extends HudMod {
	private double lastReach = 0;

	public ReachDisplayMod() {
		this.x = 10;
		this.y = 130;
		this.color = Draw.CIEL & 0xFFFFFF;   // une mesure neutre
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		/* Le dixieme de bloc suffit a comparer deux portees ; le centieme
		   sert a qui verifie une limite de serveur au plus pres. */
		drawPair(context, "Reach",
			String.format("%." + opt("decimales", 1) + "f", lastReach));
	}

	@Override
	public void tick() {
		MinecraftClient client = MinecraftClient.getInstance();
		Entity target = client.targetedEntity;
		if (client.player == null || target == null) return;

		// Pas de Vec3d/getEyePos en 1.8.9 : la hauteur des yeux se calcule
		// depuis les champs de position, directement.
		double eyeX = client.player.x;
		double eyeY = client.player.y + client.player.getEyeHeight();
		double eyeZ = client.player.z;

		double dx = eyeX - target.x, dy = eyeY - target.y, dz = eyeZ - target.z;
		lastReach = Math.sqrt(dx * dx + dy * dy + dz * dz);
	}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.curseur("decimales", "Decimales",
				"Au centieme pour verifier une limite au plus pres", 0, 2, 1, 1));
	}

	@Override
	public String getModId() {
		return "reach";
	}
}
