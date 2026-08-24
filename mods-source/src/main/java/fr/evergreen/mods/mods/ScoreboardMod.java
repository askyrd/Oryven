package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class ScoreboardMod extends HudMod {
	public ScoreboardMod() {
		this.x = 400;
		this.y = 10;
		this.color = 0x00FFFF;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		drawString(context, "Scoreboard");
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "scoreboard";
	}
}
