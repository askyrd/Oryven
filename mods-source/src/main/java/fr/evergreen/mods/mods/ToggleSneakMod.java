package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.option.KeyBinding;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class ToggleSneakMod extends HudMod {
	private boolean sneakToggled = false;

	public ToggleSneakMod() {
		this.x = 10;
		this.y = 235;
		this.color = Draw.ACCENT_T & 0xFFFFFF;   // la pastille porte sa propre couleur d'etat
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		/* Une pastille : la couleur dit l'etat, le mot dit lequel.
		   « Sprint: OFF » gaspillait la moitie de sa largeur a repeter en
		   texte ce que la couleur porte deja — et affichait quelque chose
		   meme quand il n'y avait rien a signaler. */
		/* Une pastille eteinte en permanence occupe une ligne pour dire
		   « rien ». Qui n'emploie la bascule qu'au long cours prefere
		   qu'elle disparaisse quand elle ne sert pas. */
		final boolean actif = sneakToggled;
		if (!actif && opt("masquer_inactif", false)) return;
		/* Une ligne de la carte, sous Sprint : meme forme, meme panneau. */
		StyleHud.paire(context, this.x, this.y, "Sneak", actif ? "ON" : "OFF", actif ? 0xFF34C759 : 0xFFFFFFFF, actif);
	}

	/* Etat physique de la touche au battement precedent, pour le front
	   montant. */
	private boolean toucheAvant = false;

	/* sneakToggled n'etait jamais mis a vrai, et setSneaking() etait de
	   toute facon defait au battement suivant par l'entree du jeu. On lit
	   donc la touche d'accroupissement PHYSIQUEMENT, chaque appui inverse
	   la bascule, et tant qu'elle est mise la touche est tenue enfoncee pour
	   le jeu — c'est elle qu'il lit pour accroupir le joueur. */
	/* Eteint pendant que la bascule est mise : on rend a la touche son
	   etat reel, une seule fois. */
	@Override
	public void tickEteint() {
		if (!sneakToggled) return;
		sneakToggled = false;
		MinecraftClient client = MinecraftClient.getInstance();
		if (client == null || client.options == null || client.options.sneakKey == null) return;
		final int code = client.options.sneakKey.getCode();
		KeyBinding.setKeyPressed(code, ToggleSneakMod.physique(code));
	}

	@Override
	public void tick() {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client == null || client.options == null) return;
		KeyBinding touche = client.options.sneakKey;
		if (touche == null) return;

		final int code = touche.getCode();
		final boolean enfoncee = physique(code);
		final boolean libre = client.currentScreen == null && client.player != null;

		if (libre && enfoncee && !toucheAvant) {
			sneakToggled = !sneakToggled;
			/* Coupee : on rend a la touche son etat reel. */
			if (!sneakToggled) KeyBinding.setKeyPressed(code, enfoncee);
		}
		toucheAvant = enfoncee;

		if (sneakToggled && libre) KeyBinding.setKeyPressed(code, true);
	}

	/**
	 * La touche est-elle enfoncee au clavier ou a la souris ?
	 *
	 * Les codes negatifs sont des boutons de souris (code + 100), comme dans
	 * les options du jeu en 1.8.9.
	 */
	public static boolean physique(int code) {
		try {
			if (code == 0) return false;
			if (code < 0) return org.lwjgl.input.Mouse.isButtonDown(code + 100);
			return org.lwjgl.input.Keyboard.isKeyDown(code);
		} catch (Throwable t) {
			/* Entree non creee (jeu en cours de demarrage) : rien d'enfonce. */
			return false;
		}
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
