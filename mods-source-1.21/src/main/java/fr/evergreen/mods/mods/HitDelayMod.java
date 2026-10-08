package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.screen.Draw;

/**
 * Charge de l'attaque, en pourcentage.
 *
 * ------------------------------------------------------------------------
 * Trois choses qui n'allaient pas
 * ------------------------------------------------------------------------
 *
 * 1. Le NOMBRE disait l'inverse de son intitule. `getAttackCooldownProgress`
 *    rend 1.0 quand le coup est pret, et le code affichait alors « Hit
 *    Cooldown: 0% », puis « 40% » a mi-charge. Le nombre montait donc pendant
 *    la recharge sous une etiquette qui annoncait un delai restant — on
 *    lisait « 40% de delai » la ou il fallait lire « charge a 40% ». La
 *    valeur est desormais la CHARGE, et son nom le dit : cent pour cent veut
 *    dire pret.
 *
 * 2. La COULEUR etait 0xFFAA00, un orange qui n'appartient a aucune palette
 *    du projet. Les teintes viennent de StyleHud, pour que le meme etat ait
 *    la meme couleur partout — ici le seuil « haut = bon », comme la cadence
 *    d'images.
 *
 * 3. Le TEXTE etait en anglais, seul de son espece parmi les mods.
 */
public class HitDelayMod extends HudMod {
	public HitDelayMod() {
		this.x = 10;
		this.y = 280;
		this.color = Draw.AMBRE & 0xFFFFFF;   // ecrase par le seuil des la premiere image
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		/* 0.0f et non le temps partiel de l'image : on veut la valeur du
		   battement, pas une interpolation qui ferait trembler le dernier
		   chiffre a chaque image. */
		final int charge = (int) (client.player.getAttackCooldownProgress(0.0f) * 100);

		if (opt("teinte_seuil", true)) {
			/* Haut = bon : vert a pleine charge, rouge quand le coup ne
			   porterait presque rien. Les memes seuils que partout ailleurs. */
			this.color = StyleHud.selonSeuil(charge, 100, 50);
		}
		if (opt("libelle", true)) {
			drawPair(context, "Charge", charge + " %");
		} else {
			drawString(context, charge + " %");
		}
	}

	@Override
	public void tick() {}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.bascule("teinte_seuil", "Teinte selon le seuil",
				"Vert a pleine charge, rouge sous la moitie", true),
			Reglage.bascule("libelle", "Afficher « Charge »",
				"Sans le mot, il ne reste que le pourcentage", true));
	}

	@Override
	public String getModId() {
		return "hitdelay";
	}
}
