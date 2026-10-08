package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

/**
 * Confirme a l'ecran qu'une capture vient d'etre enregistree.
 *
 * ------------------------------------------------------------------------
 * Ce que ce fichier etait, et pourquoi il ne marchait pas
 * ------------------------------------------------------------------------
 *
 * Il portait une methode `takeScreenshot()` qui ne prenait aucune capture :
 * elle notait l'heure et ecrivait une ligne de journal. Et personne ne
 * l'appelait, si bien que la confirmation ne s'affichait jamais — le mod
 * figurait au catalogue, se laissait activer, et ne faisait rien.
 *
 * La VRAIE fonctionnalite, elle, existe et marche : `ScreenshotMixin`
 * intercepte le message du jeu et `CaptureEverGreen` y greffe « copier /
 * ouvrir / supprimer ». C'est ce que l'identifiant « screenshot » commande
 * reellement, et le mixin le verifie avant d'agir.
 *
 * Il manquait donc seulement le fil entre les deux. Le mixin sait QUAND une
 * capture est ecrite ; ce mod sait l'afficher. La methode est desormais
 * nommee pour ce qu'elle fait — elle SIGNALE une capture, elle n'en prend
 * pas — parce qu'un nom qui promet autre chose que son corps est la premiere
 * cause des branchements manquants de ce depot.
 *
 * ------------------------------------------------------------------------
 * Pourquoi une confirmation a l'ecran, puisque le chat le dit deja
 * ------------------------------------------------------------------------
 *
 * Le message du chat est l'essentiel : c'est lui qui porte les actions. Mais
 * le chat peut etre masque, ou noye sur un serveur bavard, et l'on prend
 * souvent une capture justement parce qu'il se passe quelque chose. D'ou une
 * ligne brieve sur le HUD — et un reglage pour l'eteindre, parce que ceux qui
 * gardent leur chat visible n'en ont pas besoin.
 */
public class ScreenshotUploaderMod extends HudMod {

	/** Le mixin de capture a besoin de joindre l'instance vivante. */
	public static ScreenshotUploaderMod instance;

	/** Duree d'affichage par defaut, en millisecondes. */
	private static final int AFFICHAGE_MS = 3000;

	/* 0 vaut « aucune capture depuis le lancement », et se distingue d'une
	   capture tres ancienne : sans ce cas particulier, le calcul partirait de
	   l'epoque et la comparaison serait vraie ou fausse par accident. */
	private long derniereCapture = 0;

	public ScreenshotUploaderMod() {
		instance = this;
		this.x = 10;
		this.y = 385;
		this.color = Draw.EMBER & 0xFFFFFF;   // une action ponctuelle
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		if (derniereCapture == 0) return;
		if (!opt("confirmer", true)) return;

		if (System.currentTimeMillis() - derniereCapture > opt("duree", AFFICHAGE_MS)) {
			return;
		}
		drawString(context, "Capture enregistree");
	}

	@Override
	public void tick() {}

	/**
	 * Appelee par ScreenshotMixin, quand le jeu vient d'ecrire le fichier.
	 *
	 * On ne journalise rien : le jeu ecrit deja sa propre ligne pour chaque
	 * capture, et en ajouter une seconde ne dirait rien de plus.
	 */
	public void signalerCapture() {
		derniereCapture = System.currentTimeMillis();
	}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.bascule("confirmer", "Confirmer a l'ecran",
				"Le chat l'annonce deja, avec les actions", true),
			Reglage.curseur("duree", "Duree de la confirmation",
				"En millisecondes", 1000, 6000, 500, AFFICHAGE_MS));
	}

	@Override
	public String getModId() {
		return "screenshot";
	}
}
