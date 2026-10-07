package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.network.ClientPlayNetworkHandler;
import net.minecraft.client.network.PlayerListEntry;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.Reglage;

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

		/* Teinte INVERSE : ici, petit est bon. Les seuils viennent de StyleHud,
		   comme dans l'arbre 1.8.9 — cet arbre n'en avait aucun, et une latence
		   de huit cents millisecondes s'affichait de la meme couleur que vingt. */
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
