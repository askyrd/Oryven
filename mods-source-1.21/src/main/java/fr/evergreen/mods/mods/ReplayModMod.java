package fr.evergreen.mods.mods;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;

public class ReplayModMod extends HudMod {
	private boolean recording = false;
	private long recordingStart = 0;

	public ReplayModMod() {
		this.x = 10;
		this.y = 400;
		this.color = Draw.MUTED & 0xFFFFFF;   // marque sans effet : rien a signaler en rouge
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		if (recording) {
			long elapsed = System.currentTimeMillis() - recordingStart;
			long seconds = (elapsed / 1000) % 60;
			long minutes = (elapsed / 60000) % 60;
			String text = String.format("Recording: %dm %ds", minutes, seconds);
			drawString(context, text);
		}
	}

	public void toggleRecording() {
		recording = !recording;
		if (recording) {
			recordingStart = System.currentTimeMillis();
		}
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "replay";
	}
}
