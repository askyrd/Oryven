package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.Reglage;

public class CoordinatesMod extends HudMod {
	public CoordinatesMod() {
		this.x = 10;
		this.y = 40;
		this.color = Draw.ACCENT_T & 0xFFFFFF;   // une position est une information neutre
	}

	private String cachePos = null, cacheFmt = null;
	private double cx, cy, cz;
	private int cd;

	@Override
	public void render(DrawContext context, RenderTickCounter tickCounter) {
		MinecraftClient client = MinecraftClient.getInstance();
		if (client.player == null) return;

		double x = client.player.getX();
		double y = client.player.getY();
		double z = client.player.getZ();

		/* Le dixieme de bloc ne sert a rien : on note des coordonnees
		   pour revenir a un endroit, pas pour mesurer. Et dans
		   « 128 -63 512 » l'ordre suffit — les X: Y: Z: doublaient la
		   largeur pour ne rien ajouter. Les deux restent reglables. */
		final int d = opt("decimales", 0);
		final String n = "%." + d + "f";
		final String fmt = opt("axes", false)
			? "X " + n + "  Y " + n + "  Z " + n
			: n + " " + n + " " + n;
		/* Sans decimale, la case et non l arrondi : 127,6 est dans le bloc 127,
		   comme le dit F3, et « 128 » envoyait le joueur un bloc trop loin. */
		if (d == 0) { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); }
		/* Cache : la chaine ne se refait que si une coordonnee (ou le format) a change. */
		if (cachePos == null || x != cx || y != cy || z != cz || d != cd || !fmt.equals(cacheFmt)) {
			cachePos = String.format(java.util.Locale.ROOT, fmt, x, y, z);
			cx = x; cy = y; cz = z; cd = d; cacheFmt = fmt;
		}
		drawPair(context, "Pos", cachePos);

		/* Le catalogue promet « coordonnees, biome et direction » : les deux
		 * dernieres n'etaient jamais dessinees. Une ligne chacune, sous la
		 * position, chacune desactivable. */
		final int pas = fr.evergreen.mods.StyleHud.hauteurLigne() + 1;
		int ly = this.y + pas;
		if (opt("direction", true)) {
			fr.evergreen.mods.StyleHud.paire(context, this.x, ly, "Dir", rose(client.player.getYaw()), this.color);
			ly += pas;
		}
		if (opt("biome", true)) {
			String b = null;
			try { b = client.world.getBiome(client.player.getBlockPos()).getKey()
				.map(k -> net.minecraft.text.Text.translatable(k.getValue().toTranslationKey("biome")).getString())
				.orElse(null); } catch (Throwable ignore) { /* pas de biome lisible */ }
			if (b != null && !b.isEmpty()) {
				fr.evergreen.mods.StyleHud.paire(context, this.x, ly, "Biome", b, this.color);
			}
		}
	}

	/** Le cap en huit points ; dans Minecraft, un lacet de 0 regarde le sud. */
	private static String rose(float lacet) {
		final String[] r = { "S", "SO", "O", "NO", "N", "NE", "E", "SE" };
		float l = ((lacet % 360f) + 360f) % 360f;
		return r[Math.round(l / 45f) % 8];
	}

	@Override
	public int hauteur() {
		int lignes = 1 + (opt("direction", true) ? 1 : 0) + (opt("biome", true) ? 1 : 0);
		return lignes * (fr.evergreen.mods.StyleHud.hauteurLigne() + 1);
	}

	@Override
	public void tick() {}

	@Override
	public java.util.List<Reglage> reglages() {
		return Reglage.liste(
			Reglage.curseur("decimales", "Decimales",
				"Zero suffit pour revenir a un endroit", 0, 2, 1, 0),
			Reglage.bascule("axes", "Nommer les axes",
				"« X 128  Y -63  Z 512 » au lieu de « 128 -63 512 »", false),
			Reglage.bascule("direction", "Direction",
				"Le cap en huit points, sous la position", true),
			Reglage.bascule("biome", "Biome",
				"Le biome sous tes pieds", true));
	}

	@Override
	public String getModId() {
		return "coords";
	}
}
