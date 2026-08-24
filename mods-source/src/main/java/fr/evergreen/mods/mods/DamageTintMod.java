package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class DamageTintMod extends HudMod {
	private long lastDamageTime = 0;
	private float lastHealth = -1;

	public DamageTintMod() {
		this.x = 0;
		this.y = 0;
		this.color = 0xFF0000;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		if (System.currentTimeMillis() - lastDamageTime < 500) {
			context.fill(0, 0, context.getScaledWindowWidth(), context.getScaledWindowHeight(), 0x66FF0000);
		}
	}

	@Override
	public void tick() {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		float health = client.player.getHealth();
		// Comparaison a la sante precedente, pas au max : getMaxHealth() ne
		// bouge jamais en survie normale, donc l'original ne detectait les
		// degats qu'une fois — au premier tick sous le maximum — et jamais
		// plus ensuite.
		if (lastHealth >= 0 && health < lastHealth) {
			lastDamageTime = System.currentTimeMillis();
		}
		lastHealth = health;
	}

	@Override
	public String getModId() {
		return "damagetint";
	}
}
