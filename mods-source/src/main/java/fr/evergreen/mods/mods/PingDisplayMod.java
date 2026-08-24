package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.network.ClientPlayNetworkHandler;
import net.minecraft.client.network.PlayerListEntry;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class PingDisplayMod extends HudMod {
	public PingDisplayMod() {
		this.x = 10;
		this.y = 25;
		this.color = 0x00FFFF;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();

		ClientPlayNetworkHandler handler = client.getNetworkHandler();
		if (handler == null || client.player == null) return;

		PlayerListEntry entry = handler.getPlayerListEntry(client.player.getUuid());
		if (entry == null) return;

		int ping = entry.getLatency();
		if (ping <= 0) return;

		drawString(context, "Ping: " + ping + "ms");
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "ping";
	}
}
