package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.Reglage;

public class FpsCounterMod extends HudMod {
	public static FpsCounterMod instance;

	public FpsCounterMod() {
		instance = this;
		this.x = 10;
		this.y = 10;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		int fps = client.getCurrentFps();
		/* Les seuils viennent de StyleHud, comme dans l'arbre 1.8.9 :
		   ce fichier avait les siens, et la meme cadence d'images
		   n'avait donc pas la meme couleur d'une version a l'autre. */
		if (opt("teinte_seuil", true)) {
			this.color = StyleHud.selonSeuil(fps, 60, 30);
		}
		if (opt("libelle", true)) {
			drawPair(context, "FPS", String.valueOf(fps));
		} else {
			drawString(context, String.valueOf(fps));
		}
	}

	@Override
	public void tick() {}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.bascule("teinte_seuil", "Teinte selon le seuil",
				"Vert au-dessus de 60, rouge sous 30", true),
			Reglage.bascule("libelle", "Afficher « FPS »",
				"Sans le mot, il ne reste que le nombre", true));
	}

	@Override
	public String getModId() {
		return "fps";
	}
}
