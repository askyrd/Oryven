package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import org.lwjgl.input.Mouse;

import java.util.LinkedList;
import java.util.Queue;

/**
 * Clics par seconde, mesures sur les 1000 dernieres millisecondes.
 *
 * La 1.21 s'appuyait sur un mixin dans Mouse.onMouseButton — une methode de
 * rappel GLFW qui n'existe pas en 1.8.9 (LWJGL2, avant l'arrivee des
 * callbacks). A la place, le bouton gauche est interroge a chaque image via
 * Mouse.isButtonDown : une image est plus courte qu'un clic humain, donc le
 * front montant se detecte sans en manquer.
 */
public class CpsCounterMod extends HudMod {
	public static CpsCounterMod instance;
	private final Queue<Long> clickTimes = new LinkedList<Long>();
	private static final long CPS_WINDOW = 1000; // 1 second
	private boolean wasDown = false;

	public CpsCounterMod() {
		instance = this;
		this.x = 10;
		this.y = 115;
		this.color = 0xFFAA00;
	}

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		boolean down = Mouse.isButtonDown(0);
		if (down && !wasDown) recordClick();
		wasDown = down;

		/* Pas de lissage ici, contrairement aux images par seconde : un joueur
		   qui verifie sa cadence de clic veut le nombre REEL, pas une tendance.
		   C'est la difference entre « est-ce que ca tourne bien » (une tendance
		   suffit) et « combien de fois ai-je clique » (le chiffre exact
		   compte). */
		drawPair(context, "CPS", String.valueOf((int) getAverageCps()));
	}

	public void recordClick() {
		clickTimes.offer(System.currentTimeMillis());
	}

	private double getAverageCps() {
		long now = System.currentTimeMillis();
		while (!clickTimes.isEmpty() && now - clickTimes.peek() > CPS_WINDOW) {
			clickTimes.poll();
		}
		return clickTimes.size();
	}

	@Override
	public void tick() {}

	@Override
	public String getModId() {
		return "cps";
	}
}
