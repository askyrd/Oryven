package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.option.KeyBinding;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

public class ToggleSprintMod extends HudMod {
	private boolean sprintToggled = false;

	public ToggleSprintMod() {
		this.x = 10;
		this.y = 220;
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
		final boolean actif = sprintToggled;
		if (!actif && opt("masquer_inactif", false)) return;
		/* Allume : la ligne se detache sur une pilule verte, avec le temps ecoule a droite (maquette iOS). */
		if (actif && depuisOn == 0) depuisOn = System.currentTimeMillis();
		if (!actif) depuisOn = 0;
		if (actif && largeurVue > 0) {
			fr.evergreen.mods.screen.Draw.roundRect(context, this.x + 3, this.y + 1, largeurVue - 6, StyleHud.hauteurLigne() - 2, 6,
				fr.evergreen.mods.screen.Draw.alpha(0xFF34C759, 55));
		}
		/* Le temps ecoule se pose dans une place RESERVEE a droite de « ON » (des espaces dans la valeur) :
		   sans elle, une pastille seule etait trop etroite et le temps s'ecrasait sur « ON ». */
		String tps = "";
		String valeur = actif ? "ON" : "OFF";
		if (actif) {
			final long s = (System.currentTimeMillis() - depuisOn) / 1000;
			tps = (s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60);
			final int reserve = fr.evergreen.mods.screen.Draw.width("00:00") + 14;
			final int espace = Math.max(1, fr.evergreen.mods.screen.Draw.width(" "));
			StringBuilder sb = new StringBuilder(valeur);
			for (int i = 0; i * espace < reserve; i++) sb.append(' ');
			valeur = sb.toString();
		}
		largeurVue = StyleHud.paire(context, this.x, this.y, "Sprint", valeur, actif ? 0xFF34C759 : 0xFFFFFFFF, actif);
		if (actif) {
			StyleHud.texte(context, tps, this.x + largeurVue - StyleHud.espaceH - fr.evergreen.mods.screen.Draw.width(tps),
				this.y + StyleHud.espaceV, 0xFFFFFFFF);
		}
	}

	/* Etat physique de la touche au battement precedent, pour le front
	   montant. */
	private boolean toucheAvant = false;
	private long depuisOn = 0;
	private int largeurVue = 0;

	/* sprintToggled n'etait jamais mis a vrai : la pastille restait eteinte
	   et la bascule ne faisait rien. On lit donc la touche de sprint du jeu
	   elle-meme, PHYSIQUEMENT — la KeyBinding, on la force, elle ne dit
	   plus ce que fait le doigt — et chaque appui inverse la bascule. Tant
	   qu'elle est mise, la touche est tenue enfoncee pour le jeu, qui
	   decide seul du sprint (en avancant, pas affame...). */
	/* Eteint pendant que la bascule est mise : on rend a la touche son
	   etat reel, une seule fois. */
	@Override
	public void tickEteint() {
		if (!sprintToggled) return;
		sprintToggled = false;
		MinecraftClient client = MinecraftClient.getInstance();
		if (client == null || client.options == null || client.options.sprintKey == null) return;
		final int code = client.options.sprintKey.getCode();
		KeyBinding.setKeyPressed(code, ToggleSneakMod.physique(code));
	}

	@Override
	public void tick() {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client == null || client.options == null) return;
		KeyBinding touche = client.options.sprintKey;
		if (touche == null) return;

		final int code = touche.getCode();
		final boolean enfoncee = ToggleSneakMod.physique(code);
		final boolean libre = client.currentScreen == null && client.player != null;

		if (libre && enfoncee && !toucheAvant) {
			sprintToggled = !sprintToggled;
			/* Coupee : on rend a la touche son etat reel. */
			if (!sprintToggled) KeyBinding.setKeyPressed(code, enfoncee);
		}
		toucheAvant = enfoncee;

		if (sprintToggled && libre) KeyBinding.setKeyPressed(code, true);
	}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.bascule("masquer_inactif", "Masquer quand inactif",
				"La pastille ne s'affiche que lorsque la bascule est mise", false));
	}

	@Override
	public String getModId() {
		return "togglesprint";
	}
}
