package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.util.hit.BlockHitResult;
import org.lwjgl.input.Mouse;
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

	private boolean wasDown = false;

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		/* Sondage par image, comme ComboCounterMod : un clic bref tombe
		   entre deux battements, pas entre deux images. */
		boolean down = Mouse.isButtonDown(0);
		if (down && !wasDown) mesurerCoup();
		wasDown = down;

		/* Le dixieme de bloc suffit a comparer deux portees ; le centieme
		   sert a qui verifie une limite de serveur au plus pres. */
		drawPair(context, "Reach",
			String.format("%." + opt("decimales", 1) + "f", lastReach));
	}

	/**
	 * La portee d'un COUP : des yeux au point d'impact sur l'entite visee.
	 *
	 * La version precedente mesurait a chaque battement, des yeux aux PIEDS
	 * de l'entite simplement visee : la valeur changeait sans qu'on frappe,
	 * et depassait la portee reelle d'un bloc et demi a bout portant — la
	 * distance aux pieds n'est pas celle de la boite qu'on touche.
	 */
	private void mesurerCoup() {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client == null || client.player == null || client.currentScreen != null) return;
		BlockHitResult r = client.result;
		if (r == null || r.type != BlockHitResult.Type.ENTITY || r.pos == null) return;

		// Pas de getEyePos en 1.8.9 : la hauteur des yeux se calcule
		// depuis les champs de position, directement.
		double eyeX = client.player.x;
		double eyeY = client.player.y + client.player.getEyeHeight();
		double eyeZ = client.player.z;

		double dx = eyeX - r.pos.x, dy = eyeY - r.pos.y, dz = eyeZ - r.pos.z;
		lastReach = Math.sqrt(dx * dx + dy * dy + dz * dz);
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
