package fr.evergreen.mods.mods;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;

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
