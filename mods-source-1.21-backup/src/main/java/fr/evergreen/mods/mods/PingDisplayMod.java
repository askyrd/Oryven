package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.network.ClientPlayNetworkHandler;
import net.minecraft.client.network.PlayerListEntry;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;

/**
 * Affiche la latence vers le serveur.
 *
 * La latence est portee par PlayerListEntry, pas par la connexion :
 * ClientConnection n'expose aucune methode de ping cote client. C'est le
 * serveur qui diffuse la valeur dans le paquet de liste des joueurs, et le
 * client la range dans l'entree correspondante.
 *
 * En solo, l'entree existe mais la valeur reste a zero : rien a afficher,
 * donc on n'affiche rien plutot qu'un « Ping: 0ms » trompeur.
 */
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
