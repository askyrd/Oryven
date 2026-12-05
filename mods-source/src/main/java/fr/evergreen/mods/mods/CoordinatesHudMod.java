package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.util.math.BlockPos;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class CoordinatesHudMod extends HudMod {
	public CoordinatesHudMod() {
		this.x = 10;
		this.y = 415;
		this.color = Draw.ACCENT_T & 0xFFFFFF;   // une position est une information neutre
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		BlockPos pos = client.player.getBlockPos();
		/* Espaces plutot que virgules : trois nombres separes par des
		   virgules se lisent comme une liste, alors qu'on cherche une
		   position. Et le libelle passe en gris — c'est aux coordonnees
		   qu'on jette un oeil, pas au mot « Block ». */
		/* Les lettres sont facultatives : dans « 128 -63 512 » l'ordre
		   suffit, c'est celui que tout le monde emploie. Mais qui DICTE
		   des coordonnees a voix haute les veut. */
		drawPair(context, "Block", opt("axes", false)
			? ("X " + pos.getX() + "  Y " + pos.getY() + "  Z " + pos.getZ())
			: (pos.getX() + " " + pos.getY() + " " + pos.getZ()));
	}

	@Override
	public void tick() {}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.bascule("axes", "Nommer les axes",
				"« X 128  Y -63  Z 512 » au lieu de « 128 -63 512 »", false));
	}

	@Override
	public String getModId() {
		return "coordshud";
	}
}
