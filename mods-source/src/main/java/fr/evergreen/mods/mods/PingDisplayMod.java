package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.network.ClientPlayNetworkHandler;
import net.minecraft.client.network.PlayerListEntry;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class PingDisplayMod extends HudMod {
	public PingDisplayMod() {
		this.x = 10;
		this.y = 25;
		this.color = Draw.CIEL & 0xFFFFFF;   // une mesure neutre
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

		/* Seuil inverse : ici, bas veut dire bon. Reutiliser selonSeuil()
		   aurait colore une latence de 300 ms en vert. */
		if (opt("teinte_seuil", true)) {
			this.color = StyleHud.selonSeuilInverse(ping, 60, 150);
		}
		drawPair(context, "Ping", ping + " ms");
	}

	@Override
	public void tick() {}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.bascule("teinte_seuil", "Teinte selon le seuil",
				"Vert sous 60 ms, rouge au-dela de 150", true));
	}

	@Override
	public String getModId() {
		return "ping";
	}
}
