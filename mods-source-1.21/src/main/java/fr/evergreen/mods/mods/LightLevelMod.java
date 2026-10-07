package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.world.LightType;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.Reglage;

public class LightLevelMod extends HudMod {
	public LightLevelMod() {
		this.x = 10;
		this.y = 205;
		this.color = Draw.AMBRE & 0xFFFFFF;   // ecrase par le seuil des la premiere image
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null || client.world == null) return;

		int light = client.world.getLightLevel(LightType.BLOCK, client.player.getBlockPos());
		/* Le seuil depend de la version visee : les creatures
		   apparaissent sous 8 en 1.8, sous 1 dans les versions
		   recentes — dont celle-ci. Un seuil fixe teint donc en rouge
		   des niveaux parfaitement surs, ou l'inverse. */
		final int seuil = opt("seuil", 1);
		this.color = StyleHud.selonSeuil(light, seuil, Math.max(0, seuil - 7));
		drawPair(context, "Light", String.valueOf(light));
	}

	@Override
	public void tick() {}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.curseur("seuil", "Seuil d'apparition",
				"1 pour les versions recentes, 8 pour la 1.8", 0, 15, 1, 1));
	}

	@Override
	public String getModId() {
		return "lightlevel";
	}
}
