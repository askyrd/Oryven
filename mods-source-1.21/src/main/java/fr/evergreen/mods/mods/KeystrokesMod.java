package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.client.option.KeyBinding;
import fr.evergreen.mods.HudMod;

public class KeystrokesMod extends HudMod {
	public static KeystrokesMod instance;
	private boolean[] keyState = new boolean[4]; // W, A, S, D

	public KeystrokesMod() {
		instance = this;
		this.x = 10;
		this.y = 145;
		this.color = 0xFFFFFF;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		String w = client.options.forwardKey.isPressed() ? "W" : "-";
		String a = client.options.leftKey.isPressed() ? "A" : "-";
		String s = client.options.backKey.isPressed() ? "S" : "-";
		String d = client.options.rightKey.isPressed() ? "D" : "-";
		String lmb = "LMB";
		String rmb = "RMB";

		String text = String.format("[%s %s %s %s] %s | %s", w, a, s, d, lmb, rmb);
		drawString(context, text);
	}

	public void updateKeyStates() {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.options != null) {
			keyState[0] = client.options.forwardKey.isPressed();
			keyState[1] = client.options.leftKey.isPressed();
			keyState[2] = client.options.backKey.isPressed();
			keyState[3] = client.options.rightKey.isPressed();
		}
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "keystrokes";
	}
}
