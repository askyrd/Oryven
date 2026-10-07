package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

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

		// Pas de LightType (introduit plus tard, pour distinguer ciel et
		// blocs) : getLightLevel(pos) renvoie directement le niveau combine.
		int light = client.world.getLightLevel(client.player.getBlockPos());
		/* 8 n'est pas un seuil esthetique : en dessous, les monstres
		   apparaissent. C'est LA information que ce mod existe pour donner,
		   donc elle doit se lire a la couleur sans avoir a comparer le
		   nombre. */
		/* Le seuil depend de la version visee : les creatures apparaissent
		   sous 8 en 1.8, sous 1 dans les versions recentes. Un seuil fixe
		   teint donc en rouge des niveaux parfaitement surs, ou l'inverse. */
		final int seuil = opt("seuil", 8);
		this.color = StyleHud.selonSeuil(light, seuil, Math.max(0, seuil - 7));
		drawPair(context, "Light", String.valueOf(light));
	}

	@Override
	public void tick() {}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.curseur("seuil", "Seuil d'apparition",
				"8 pour la 1.8, 1 pour les versions recentes", 0, 15, 1, 8));
	}

	@Override
	public String getModId() {
		return "lightlevel";
	}
}
