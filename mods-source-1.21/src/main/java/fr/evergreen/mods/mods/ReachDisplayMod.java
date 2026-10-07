package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.util.math.Vec3d;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;

public class ReachDisplayMod extends HudMod {
	private double lastReach = 0;

	public ReachDisplayMod() {
		this.x = 10;
		this.y = 130;
		this.color = Draw.CIEL & 0xFFFFFF;   // une mesure neutre
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		/* Le dixieme de bloc suffit a comparer deux portees ; le
		   centieme sert a qui verifie une limite de serveur. */
		drawPair(context, "Reach",
			String.format("%." + opt("decimales", 1) + "f", lastReach));
	}

	@Override
	public void tick() {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player != null && client.targetedEntity != null) {
			Vec3d playerPos = client.player.getEyePos();
			Vec3d entityPos = client.targetedEntity.getEntityPos();
			lastReach = playerPos.distanceTo(entityPos);
		}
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
