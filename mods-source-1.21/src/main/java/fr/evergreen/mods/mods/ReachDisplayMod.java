package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.util.hit.EntityHitResult;
import net.minecraft.util.math.Vec3d;
import org.lwjgl.glfw.GLFW;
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

	/**
	 * Mesure la portee d'un COUP, au point d'impact.
	 *
	 * Elle se mesurait a chaque battement, au simple survol, et jusqu'aux
	 * PIEDS de la cible : un joueur vise au torse a 2,9 blocs s'affichait a
	 * 3,4 — la portee etait surestimee, et changeait sans qu'on frappe.
	 * Le point d'impact est celui ou le rayon du viseur touche la boite de
	 * la cible, c'est-a-dire la distance que le serveur juge.
	 */
	public void recordClick(int button, int action) {
		if (button != 0 || action != GLFW.GLFW_PRESS || !isEnabled()) return;
		MinecraftClient client = MinecraftClient.getInstance();
		if (client == null || client.player == null || client.currentScreen != null) return;
		if (!(client.crosshairTarget instanceof EntityHitResult coup)) return;
		Vec3d oeil = client.player.getEyePos();
		lastReach = oeil.distanceTo(coup.getPos());
	}

	@Override
	public void tick() {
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
