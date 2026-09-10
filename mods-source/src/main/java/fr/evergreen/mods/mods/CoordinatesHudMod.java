package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.util.math.BlockPos;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class CoordinatesHudMod extends HudMod {
	public CoordinatesHudMod() {
		this.x = 10;
		this.y = 415;
		this.color = 0x00FF00;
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
		drawPair(context, "Block",
		         pos.getX() + " " + pos.getY() + " " + pos.getZ());
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "coordshud";
	}
}
