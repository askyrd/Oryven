package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class PotionHudMod extends HudMod {
	public PotionHudMod() {
		this.x = 10;
		this.y = 325;
		this.color = Draw.VIOLET & 0xFFFFFF;   // la teinte des effets, comme PotionEffectsMod
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		int effectCount = client.player.getStatusEffectInstances().size();
		/* « Effets 0 » occupe une ligne de HUD pour dire qu'il n'y a
		   rien a dire. C'est le defaut le plus courant de ce genre de
		   compteur, et il se corrige en une ligne. */
		if (effectCount == 0 && opt("masquer_vide", true)) return;
		drawPair(context, "Effets", String.valueOf(effectCount));
	}

	@Override
	public void tick() {}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.bascule("masquer_vide", "Masquer quand aucun effet",
				"« Effets 0 » occupe une ligne pour dire qu'il n'y a rien", true));
	}

	@Override
	public String getModId() {
		return "potionhud";
	}
}
