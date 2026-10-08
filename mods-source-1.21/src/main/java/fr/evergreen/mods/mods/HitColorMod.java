package fr.evergreen.mods.mods;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.Reglage;

/**
 * Couleur du voile de degats.
 *
 * ------------------------------------------------------------------------
 * Ce que ce mod etait
 * ------------------------------------------------------------------------
 *
 * Un render() et un tick() vides, et son identifiant dans INDISPONIBLES :
 * l'ecran des mods l'affichait « SANS EFFET ». C'etait honnete et ca restait
 * une case vide, alors que son entree au catalogue promet « Couleur des
 * degats ».
 *
 * ------------------------------------------------------------------------
 * Pourquoi il ne dessine toujours rien
 * ------------------------------------------------------------------------
 *
 * Le voile, c'est `DamageTintMod` qui le peint — depuis longtemps, avec sa
 * duree et sa force reglables. Ce mod-ci ne redessine donc pas par-dessus :
 * il DECIDE DE LA TEINTE, et l'autre la lit. Un second voile aurait fait deux
 * dessins pour un meme evenement, et c'est exactement le defaut qu'on passe
 * son temps a retirer ailleurs.
 *
 * Une seule autorite, donc, et une regle unique : si ce mod est actif, sa
 * teinte gagne ; sinon `DamageTintMod` garde la couleur que l'editeur de
 * disposition lui donne. Ainsi le reglage du HUD ne cesse pas de marcher pour
 * ceux qui n'activent pas celui-ci.
 *
 * ------------------------------------------------------------------------
 * Ce qu'on ne fait PAS, et pourquoi
 * ------------------------------------------------------------------------
 *
 * Sur d'autres clients, « Hit Color » teinte le flash de l'ENTITE qu'on
 * frappe. Cela demande d'intervenir dans la couleur d'environnement de
 * texture pendant le rendu de l'entite : en 1.8.9 la methode qui la pose
 * s'appelle `method_10252` dans le jar mappe, sans nom lisible, et rien ne
 * permet d'en verifier la semantique sans decompiler. Une cible mal choisie
 * ne planterait pas — elle teinterait l'entiere, en permanence, et il faut
 * une partie pour s'en apercevoir.
 *
 * On s'en tient donc a ce qui se verifie. La teinte de l'entite reste a
 * faire, et elle est nommee ici pour qu'on sache qu'elle manque.
 */
public class HitColorMod extends HudMod {
	/* Les teintes viennent de la palette du client, pas de valeurs libres.
	 *
	 * Un choix ferme plutot qu'un champ de couleur : six teintes lisibles
	 * valent mieux qu'un nombre hexadecimal ou l'on se trompe d'un chiffre,
	 * et elles restent coherentes avec le reste de l'interface. « Rouge » est
	 * le rouge vif d'origine, pour que rien ne change sans qu'on le demande. */
	private static final String[] VALEURS =
		{ "rouge", "ambre", "violet", "ciel", "vert", "blanc" };
	private static final String[] ETIQUETTES =
		{ "Rouge", "Ambre", "Violet", "Ciel", "Vert", "Blanc" };

	/**
	 * La couleur choisie, en RGB, ou -1 si ce mod est eteint.
	 *
	 * -1 et non une couleur par defaut : l'appelant doit pouvoir distinguer
	 * « ce mod ne se prononce pas » de « il a choisi du rouge ». Sans cela,
	 * eteindre ce mod imposerait quand meme sa teinte.
	 */
	public static int teinte() {
		if (!ModManager.isModEnabled("hitcolor")) return -1;

		final String v = ModManager.option("hitcolor", "teinte", "rouge");
		if ("ambre".equals(v)) return 0xE8B45E;
		if ("violet".equals(v)) return 0xB48CD4;
		if ("ciel".equals(v)) return 0x7EC8D6;
		if ("vert".equals(v)) return 0x7ED67E;
		if ("blanc".equals(v)) return 0xE9F0EB;
		return 0xFF0000;
	}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.choix("teinte", "Couleur du voile",
				"Celle qui s'affiche quand on prend des degats",
				VALEURS, ETIQUETTES, "rouge"));
	}

	public HitColorMod() {
		this.x = 0;
		this.y = 0;
		this.color = 0xFF0000;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {}

	@Override
	public void tick() {}

	/** Il ne dessine pas : c'est DamageTintMod qui peint le voile. */
	@Override
	public boolean dessine() {
		return false;
	}

	@Override
	public String getModId() {
		return "hitcolor";
	}
}
