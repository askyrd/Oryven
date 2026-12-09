package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.util.math.Vec3d;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.Reglage;
import java.util.*;

public class WaypointsMod extends HudMod {

	/* Le nombre d'emplacements proposes.
	 *
	 * Huit, comme les macros d'AutoText : assez pour une base, un portail, un
	 * village et quelques mines, et pas au point que la liste des reglages
	 * deborde de l'ecran. Le reglage « Reperes affiches » est borne au meme
	 * nombre — en proposer seize quand huit seulement peuvent exister serait
	 * annoncer une capacite qui n'existe pas. */
	private static final int SLOTS = 8;

	/**
	 * Les reperes, tels qu'ils sont regles.
	 *
	 * ------------------------------------------------------------------
	 * Pourquoi ils viennent des reglages
	 * ------------------------------------------------------------------
	 *
	 * La liste etait un champ, rempli par un seul `addWaypoint()` que PERSONNE
	 * n'appelait. Elle restait donc vide pour toute la partie : le mod se
	 * laissait activer, declarait deux reglages, et n'affichait jamais une
	 * ligne. Rien ne le signalait — un mod qui ne dessine rien ressemble a un
	 * mod qui n'a rien a montrer.
	 *
	 * Les reperes sont desormais huit reglages de texte, de la forme
	 * « nom, x, y, z ». Cela donne d'un coup ce qui manquait : les poser, les
	 * modifier, les effacer, et les retrouver au lancement suivant — par le
	 * chemin de reglages qui existait deja, sans nouveau mecanisme.
	 *
	 * Une ligne illisible est IGNOREE, en silence. Elle est forcement en cours
	 * de frappe — on tape « Base, 120 » avant d'avoir fini — et clignoter une
	 * erreur a chaque caractere serait pire que de ne rien montrer.
	 */
	private List<Waypoint> lire() {
		final List<Waypoint> out = new ArrayList<>();
		for (int i = 0; i < SLOTS; i++) {
			final Waypoint w = analyser(opt("repere_" + (i + 1), ""));
			if (w != null) out.add(w);
		}
		return out;
	}

	/** « nom, x, y, z » ou null si la ligne ne dit pas cela. */
	private static Waypoint analyser(String ligne) {
		if (ligne == null) return null;
		final String[] p = ligne.split(",");
		if (p.length < 4) return null;
		try {
			final String nom = p[0].trim();
			/* Un repere sans nom serait une ligne de distance sans sujet. */
			if (nom.isEmpty()) return null;
			return new Waypoint(nom, new Vec3d(
				Double.parseDouble(p[1].trim()),
				Double.parseDouble(p[2].trim()),
				Double.parseDouble(p[3].trim())));
		} catch (NumberFormatException e) {
			return null;
		}
	}

	public WaypointsMod() {
		this.x = 200;
		this.y = 10;
		this.color = Draw.ACCENT_T & 0xFFFFFF;   // ecrase par le seuil des la premiere image
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		Vec3d playerPos = client.player.getEntityPos();
		int y = this.y;
		/* Le plus proche d'abord, et pas tous.
		
		   La liste affichait TOUS les reperes, dans l'ordre ou ils
		   avaient ete poses : avec vingt bases marquees, vingt lignes
		   de HUD, dont dix-neuf a des milliers de blocs. */
		/* Ce que tick() a classe, rien de plus. */
		final java.util.List<Waypoint> liste = prets;
		if (liste.isEmpty()) return;
		this.lignesDessinees = liste.size();

		for (int i = 0; i < liste.size(); i++) {
			Waypoint wp = liste.get(i);
			double dist = playerPos.distanceTo(wp.pos);
			/* Paire libelle/valeur et teinte selon la distance, comme dans
			   l'arbre 1.8.9 : le nom sert a reconnaitre, le nombre a decider. */
			StyleHud.paire(context, this.x, y, wp.name,
							   String.format("%.0f m", dist),
							   StyleHud.selonSeuilInverse(dist, 32, 128));
			y += StyleHud.hauteurLigne() + 1;
		}
	}

	/* Le classement se fait au BATTEMENT, pas a l'image.
	 *
	 * Vingt reperes tries soixante fois par seconde, pour un ordre qui ne
	 * change qu'en se deplacant. C'est la regle du depot — render dessine,
	 * tick calcule — et un test la tient dans l'autre arbre. */
	@Override
	public void tick() {
		MinecraftClient client = MinecraftClient.getInstance();
		final List<Waypoint> waypoints = lire();
		if (client == null || client.player == null || waypoints.isEmpty()) {
			prets = java.util.List.of();
			return;
		}

		final Vec3d pos = client.player.getEntityPos();
		java.util.List<Waypoint> liste = new java.util.ArrayList<>(waypoints);
		if (opt("tri", true)) {
			/* Au CARRE : on ne compare que des distances entre elles, et la
			   racine ne change pas l'ordre. */
			liste.sort(java.util.Comparator.comparingDouble(
				w -> pos.squaredDistanceTo(w.pos)));
		}
		final int max = Math.min(liste.size(), opt("lignes", SLOTS));
		prets = java.util.List.copyOf(liste.subList(0, max));
	}

	/* Ce que render lit. Publiee d'un coup et IMMUABLE : le fil de rendu
	   et le fil de jeu ne sont pas le meme. */
	private java.util.List<Waypoint> prets = java.util.List.of();

	@Override
	public java.util.List<Reglage> reglages() {
		final java.util.List<Reglage> out = new ArrayList<>();

		out.add(Reglage.curseur("lignes", "Reperes affiches",
			"Les plus proches d'abord", 1, SLOTS, 1, SLOTS));
		out.add(Reglage.bascule("tri", "Trier par distance",
			"Sinon, dans l'ordre des emplacements", true));

		for (int i = 0; i < SLOTS; i++) {
			out.add(Reglage.texte("repere_" + (i + 1),
				"Repere " + (i + 1),
				"nom, x, y, z  —  vide pour l'effacer",
				"", Reglage.TEXTE_MAX));
		}
		return out;
	}

	@Override
	public String getModId() {
		return "waypoints";
	}

	static class Waypoint {
		String name;
		Vec3d pos;

		Waypoint(String name, Vec3d pos) {
			this.name = name;
			this.pos = pos;
		}
	}

	/* Combien de reperes la derniere image a dessines.
	   Mesure, pas devinee : le joueur en pose et en retire en cours de
	   partie, et la hauteur du bloc suit. */
	private int lignesDessinees = 1;

	@Override
	public int hauteur() {
		return Math.max(1, lignesDessinees) * (StyleHud.hauteurLigne() + 1);
	}
}
