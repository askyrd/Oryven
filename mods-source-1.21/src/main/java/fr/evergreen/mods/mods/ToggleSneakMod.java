package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.Reglage;

public class ToggleSneakMod extends HudMod {
	private boolean sneakToggled = false;

	public ToggleSneakMod() {
		this.x = 10;
		this.y = 235;
		this.color = Draw.ACCENT_T & 0xFFFFFF;   // la pastille porte sa propre couleur d'etat
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		/* Une pastille, comme dans l'arbre 1.8.9 : un etat se LIT
		   mieux en couleur qu'en mot, et « ON » / « OFF » obligeait
		   a lire pour savoir. */
		final boolean actif = sneakToggled;
		if (!actif && opt("masquer_inactif", false)) return;
		/* Une ligne de la carte, sous Sprint : meme forme, meme panneau. */
		StyleHud.paire(context, this.x, this.y, "Sneak", actif ? "ON" : "OFF", actif ? 0xFF34C759 : 0xFFFFFFFF, actif);
	}

	/* L'etat PHYSIQUE de la touche au battement precedent (front montant). */
	private boolean enfoncee = false;

	/* Eteint pendant que la bascule est mise : on relache la touche,
	   une seule fois. */
	@Override
	public void tickEteint() {
		if (!sneakToggled) return;
		sneakToggled = false;
		MinecraftClient client = MinecraftClient.getInstance();
		if (client != null && client.options != null) client.options.sneakKey.setPressed(false);
	}

	@Override
	public void tick() {
		/* Rien ne mettait jamais `sneakToggled` a vrai, et setSneaking ne
		   suffit pas en 1.21 : l'entree du joueur le remet a faux au
		   battement suivant. On bascule a l'APPUI sur la touche
		   d'accroupissement du jeu, et on la tient enfoncee tant que la
		   bascule est mise — le jeu s'accroupit alors de lui-meme. */
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null || client.options == null) {
			sneakToggled = false;
			enfoncee = false;
			return;
		}
		final net.minecraft.client.option.KeyBinding touche = client.options.sneakKey;
		final boolean physique = ToggleSprintMod.physiquementEnfoncee(client, touche);

		if (client.currentScreen == null && physique && !enfoncee) {
			sneakToggled = !sneakToggled;
			if (!sneakToggled) touche.setPressed(false);
		}
		enfoncee = physique;

		if (sneakToggled) touche.setPressed(true);
	}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.bascule("masquer_inactif", "Masquer quand inactif",
				"La pastille ne s'affiche que lorsque la bascule est mise", false));
	}

	@Override
	public String getModId() {
		return "togglesneak";
	}
}
