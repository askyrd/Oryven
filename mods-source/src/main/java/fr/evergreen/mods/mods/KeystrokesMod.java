package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import org.lwjgl.input.Mouse;

public class KeystrokesMod extends HudMod {
	public static KeystrokesMod instance;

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
		String lmb = Mouse.isButtonDown(0) ? "LMB" : "lmb";
		String rmb = Mouse.isButtonDown(1) ? "RMB" : "rmb";

		String text = "[" + w + " " + a + " " + s + " " + d + "] " + lmb + " | " + rmb;
		drawString(context, text);
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "keystrokes";
	}
}
