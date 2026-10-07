package fr.evergreen.mods.mods;

import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;

/**
 * Viseur cosmetique.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier existe separement de CrosshairMod
 * ------------------------------------------------------------------------
 *
 * `CrosshairMod` est un module de confort : le joueur l'active dans l'ecran
 * Mods et obtient un viseur unique. Celui-ci dessine le viseur *achete dans
 * la boutique*, dont la forme et la couleur viennent de la piece equipee.
 *
 * Les deux ne doivent pas se superposer : si le viseur cosmetique est
 * equipe, il prime. Sans cette regle, activer les deux dessinerait deux
 * viseurs l'un sur l'autre, ce qui gene la visee au lieu de l'aider.
 *
 * ------------------------------------------------------------------------
 * Le viseur vanilla reste dessous
 * ------------------------------------------------------------------------
 *
 * Ce mod ajoute son dessin par-dessus celui du jeu, il ne le remplace pas :
 * masquer le viseur natif demanderait un mixin sur le rendu du HUD, et un
 * mixin rate empeche le jeu de demarrer. Pour une decoration, le risque
 * serait disproportionne.
 *
 * Consequence assumee : le viseur natif reste visible au centre. Les formes
 * ci-dessous sont donc concues comme des ornements *autour* de lui plutot
 * que comme des viseurs de remplacement — un cercle, des crochets, des
 * points cardinaux.
 *
 * Portage 1.21 -> 1.8.9 : aucun mixin ni reseau ici, seulement du dessin —
 * uniquement les switch expressions (Java 14+, absentes de --release 8)
 * remplacees par des switch classiques, et le champ Piece.colourA/style
 * (classe ordinaire, voir CosmeticState.java) plutot que colourA()/style()
 * (accesseurs de record, Java 16+, egalement absents).
 */
public class CosmeticCrosshairMod extends HudMod {

    /** Distance entre le centre et l'ornement, en pixels d'interface. */
    private static final int RAYON_DEFAUT = 9;

    private int rayon() {
        return opt("rayon", RAYON_DEFAUT);
    }

    private enum Ornament { BRACKETS, CARDINALS, RING, CORNERS, DIAMOND, STAR, PIPS, CHEVRONS }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        CosmeticState.Piece piece = CosmeticState.get("crosshair");
        if (piece == null) return;

        MinecraftClient client = MinecraftClient.getInstance();
        if (client.options != null && client.options.hudHidden) return;

        // Ne rien dessiner dans les menus : le viseur n'a pas de sens quand
        // le joueur navigue dans son inventaire.
        if (client.currentScreen != null) return;

        final int cx = context.getScaledWindowWidth() / 2;
        final int cy = context.getScaledWindowHeight() / 2;

        // Opacite fixe : un ornement opaque au centre de l'ecran gene la
        // lecture de ce qu'il y a derriere.
        final int colour = 0xC0000000 | (piece.colourA & 0xFFFFFF);

        switch (ornamentFor(piece.style)) {
            case BRACKETS:  drawBrackets(cx, cy, colour); break;
            case CARDINALS: drawCardinals(cx, cy, colour); break;
            case RING:      drawRing(cx, cy, colour); break;
            case CORNERS:   drawCorners(cx, cy, colour); break;
            case DIAMOND:   drawDiamond(cx, cy, colour); break;
            case STAR:      drawStar(cx, cy, colour); break;
            case PIPS:      drawPips(cx, cy, colour); break;
            case CHEVRONS:  drawChevrons(cx, cy, colour); break;
        }
    }

    /**
     * Forme associee a un style.
     *
     * Huit formes pour seize styles, accordees a la nature du style : pointes
     * pour le feu, losange pour le cristal, etoile pour la galaxie, chevrons
     * pour le cyber. La couleur, propre a chaque style, acheve de les
     * distinguer — deux styles qui partagent une forme n'ont jamais la meme
     * teinte.
     */
    private static Ornament ornamentFor(String style) {
        if (style == null) return Ornament.BRACKETS;
        switch (style) {
            case "fire": case "lightning":         return Ornament.CARDINALS; // pointes vives
            case "ice": case "ocean":              return Ornament.RING;      // formes rondes
            case "crystal": case "emerald":        return Ornament.DIAMOND;   // gemmes
            case "galaxy": case "mystic":          return Ornament.STAR;      // celeste
            case "sakura": case "nature":          return Ornament.PIPS;      // petales, graines
            case "cyber": case "neon":             return Ornament.CHEVRONS;  // technologique
            case "shadow": case "dragon":          return Ornament.CORNERS;   // cadre de visee
            case "forest": case "rainbow":         return Ornament.BRACKETS;  // crochets sobres
            default:                               return Ornament.BRACKETS;
        }
    }

    /** Crochets a gauche et a droite. */
    private void drawBrackets(int cx, int cy, int colour) {
        final int h = 5, t = 1;
        for (int side = -1; side <= 1; side += 2) {
            int x = cx + side * rayon();
            DrawContext.fill(x, cy - h, x + t, cy + h, colour);                 // barre verticale
            DrawContext.fill(x - side * 2, cy - h, x + t, cy - h + t, colour);  // patte haute
            DrawContext.fill(x - side * 2, cy + h - t, x + t, cy + h, colour);  // patte basse
        }
    }

    /** Quatre traits aux points cardinaux. */
    private void drawCardinals(int cx, int cy, int colour) {
        final int len = 4, t = 1;
        DrawContext.fill(cx - t, cy - rayon() - len, cx + t, cy - rayon(), colour);
        DrawContext.fill(cx - t, cy + rayon(), cx + t, cy + rayon() + len, colour);
        DrawContext.fill(cx - rayon() - len, cy - t, cx - rayon(), cy + t, colour);
        DrawContext.fill(cx + rayon(), cy - t, cx + rayon() + len, cy + t, colour);
    }

    /**
     * Anneau approche par segments.
     *
     * DrawContext ne sait dessiner que des rectangles. Un cercle se compose
     * donc de petits segments places sur la circonference — seize suffisent
     * a ce rayon pour que l'oeil lise un cercle et non un polygone.
     */
    private void drawRing(int cx, int cy, int colour) {
        final int segments = 16;
        for (int i = 0; i < segments; i++) {
            double a = (Math.PI * 2 * i) / segments;
            int x = cx + (int) Math.round(Math.cos(a) * rayon());
            int y = cy + (int) Math.round(Math.sin(a) * rayon());
            DrawContext.fill(x, y, x + 1, y + 1, colour);
        }
    }

    /** Quatre equerres, comme un cadre de visee. */
    private void drawCorners(int cx, int cy, int colour) {
        final int len = 4, t = 1;
        for (int sx = -1; sx <= 1; sx += 2) {
            for (int sy = -1; sy <= 1; sy += 2) {
                int x = cx + sx * rayon();
                int y = cy + sy * rayon();
                // Branche horizontale, puis verticale, tracees vers le centre.
                DrawContext.fill(Math.min(x, x - sx * len), y, Math.max(x, x - sx * len), y + t, colour);
                DrawContext.fill(x, Math.min(y, y - sy * len), x + t, Math.max(y, y - sy * len), colour);
            }
        }
    }

    /**
     * Losange en fil, autour du centre.
     *
     * Chaque arete est approchee par un escalier de petits carres : le
     * DrawContext ne trace que des rectangles, donc une diagonale se compose
     * pixel par pixel, comme l'anneau plus haut.
     */
    private void drawDiamond(int cx, int cy, int colour) {
        final int r = rayon() - 1;
        for (int k = 0; k <= r; k++) {
            int a = r - k;
            // Les quatre aretes du losange, par symetrie.
            DrawContext.fill(cx + k, cy - a, cx + k + 1, cy - a + 1, colour);
            DrawContext.fill(cx - k, cy - a, cx - k + 1, cy - a + 1, colour);
            DrawContext.fill(cx + k, cy + a, cx + k + 1, cy + a + 1, colour);
            DrawContext.fill(cx - k, cy + a, cx - k + 1, cy + a + 1, colour);
        }
    }

    /** Etoile a quatre branches : traits cardinaux longs, diagonales courtes. */
    private void drawStar(int cx, int cy, int colour) {
        final int t = 1;
        // Branches cardinales, jusqu'au rayon.
        DrawContext.fill(cx - t, cy - rayon(), cx + t, cy + rayon(), colour);
        DrawContext.fill(cx - rayon(), cy - t, cx + rayon(), cy + t, colour);
        // Points diagonaux, a mi-distance, pour l'eclat.
        final int d = rayon() / 2;
        for (int sx = -1; sx <= 1; sx += 2) {
            for (int sy = -1; sy <= 1; sy += 2) {
                DrawContext.fill(cx + sx * d, cy + sy * d, cx + sx * d + t, cy + sy * d + t, colour);
            }
        }
    }

    /** Quatre points aux cardinaux : discret, comme des petales poses. */
    private void drawPips(int cx, int cy, int colour) {
        final int s = 2;
        DrawContext.fill(cx - s / 2, cy - rayon(), cx - s / 2 + s, cy - rayon() + s, colour);
        DrawContext.fill(cx - s / 2, cy + rayon() - s, cx - s / 2 + s, cy + rayon(), colour);
        DrawContext.fill(cx - rayon(), cy - s / 2, cx - rayon() + s, cy - s / 2 + s, colour);
        DrawContext.fill(cx + rayon() - s, cy - s / 2, cx + rayon(), cy - s / 2 + s, colour);
    }

    /** Chevrons haut et bas, pointes vers le centre : allure technique. */
    private void drawChevrons(int cx, int cy, int colour) {
        final int len = 4, t = 1;
        for (int sy = -1; sy <= 1; sy += 2) {
            int y = cy + sy * rayon();
            for (int k = 0; k < len; k++) {
                // Deux branches qui descendent vers le centre en s'ecartant.
                DrawContext.fill(cx - k, y + sy * k, cx - k + t, y + sy * k + t, colour);
                DrawContext.fill(cx + k, y + sy * k, cx + k + t, y + sy * k + t, colour);
            }
        }
    }

    @Override
    public void tick() {
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.curseur("rayon", "Rayon de l'ornement",
                "En pixels autour du viseur du jeu", 4, 20, 1, RAYON_DEFAUT));
    }

    @Override
    public String getModId() {
        return "cosmeticcrosshair";
    }
}
