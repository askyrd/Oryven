package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

/**
 * Images par seconde.
 *
 * currentFps existe bien en 1.8.9 (voir MinecraftClient) mais son acces est
 * prive — contrairement a la 1.21, ou le champ est visible depuis le mod.
 * Plutot que d'ajouter un fichier d'elargissement d'acces pour un seul
 * champ, le mod compte lui-meme ses propres appels a render() : chacun
 * correspond a une image, puisque HudRenderMixin s'execute une fois par
 * appel a InGameHud.render(F).
 */
public class FpsCounterMod extends HudMod {
	public static FpsCounterMod instance;

	private int framesThisSecond = 0;
	private int fps = 0;
	private long windowStart = System.currentTimeMillis();

	public FpsCounterMod() {
		instance = this;
		this.x = 10;
		this.y = 10;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		framesThisSecond++;
		long now = System.currentTimeMillis();
		if (now - windowStart >= 1000) {
			fps = framesThisSecond;
			framesThisSecond = 0;
			windowStart = now;
		}

		String text = "FPS: " + fps;

		if (fps >= 60) color = 0x00FF00;
		else if (fps >= 30) color = 0xFFAA00;
		else color = 0xFF0000;

		drawString(context, text);
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "fps";
	}
}
