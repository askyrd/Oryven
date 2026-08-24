package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class HitColorMod extends HudMod {
	public HitColorMod() {
		this.x = 0;
		this.y = 0;
		this.color = 0xFF0000;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "hitcolor";
	}
}
