package fr.evergreen.mods.mods;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;

public class ComboCounterMod extends HudMod {
	public static ComboCounterMod instance;
	private int combo = 0;
	private long lastHitTime = 0;
	private static final long COMBO_RESET_TIME = 1000; // 1 second

	public ComboCounterMod() {
		instance = this;
		this.x = 10;
		this.y = 100;
		this.color = 0xFF0000;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		if (combo > 0) {
			String text = "Combo: " + combo;
			drawString(context, text);
		}
	}

	public void updateCombo() {
		if (System.currentTimeMillis() - lastHitTime > COMBO_RESET_TIME) {
			combo = 0;
		}
	}

	public void recordClick(int button) {
		if (button == 0) { // Left click
			combo++;
			lastHitTime = System.currentTimeMillis();
		}
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "combo";
	}
}
