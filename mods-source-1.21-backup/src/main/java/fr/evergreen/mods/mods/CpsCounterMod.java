package fr.evergreen.mods.mods;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import java.util.*;

public class CpsCounterMod extends HudMod {
	public static CpsCounterMod instance;
	private final Queue<Long> clickTimes = new LinkedList<>();
	private static final long CPS_WINDOW = 1000; // 1 second

	public CpsCounterMod() {
		instance = this;
		this.x = 10;
		this.y = 115;
		this.color = 0xFFAA00;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		String text = "CPS: " + getAverageCps();
		drawString(context, text);
	}

	public void recordClick(int button, int action) {
		if (button == 0 && action == 1) { // Left click press
			clickTimes.offer(System.currentTimeMillis());
		}
	}

	private double getAverageCps() {
		long now = System.currentTimeMillis();
		while (!clickTimes.isEmpty() && now - clickTimes.peek() > CPS_WINDOW) {
			clickTimes.poll();
		}
		return clickTimes.size();
	}

	public void updateCps() {}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "cps";
	}
}
