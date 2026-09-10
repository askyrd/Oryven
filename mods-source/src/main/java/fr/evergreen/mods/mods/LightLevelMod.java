package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class LightLevelMod extends HudMod {
	public LightLevelMod() {
		this.x = 10;
		this.y = 205;
		this.color = 0xFFDD00;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null || client.world == null) return;

		// Pas de LightType (introduit plus tard, pour distinguer ciel et
		// blocs) : getLightLevel(pos) renvoie directement le niveau combine.
		int light = client.world.getLightLevel(client.player.getBlockPos());
		/* 8 n'est pas un seuil esthetique : en dessous, les monstres
		   apparaissent. C'est LA information que ce mod existe pour donner,
		   donc elle doit se lire a la couleur sans avoir a comparer le
		   nombre. */
		this.color = StyleHud.selonSeuil(light, 8, 1);
		drawPair(context, "Light", String.valueOf(light));
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "lightlevel";
	}
}
