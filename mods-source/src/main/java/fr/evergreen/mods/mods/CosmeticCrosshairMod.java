package fr.evergreen.mods.mods;

import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.HudMod;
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
    private static final int RADIUS = 9;

    private enum Ornament { BRACKETS, CARDINALS, RING, CORNERS }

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
        }
    }

    /**
     * Forme associee a un style.
     *
     * Quatre formes pour seize styles : la couleur fait le reste de la
     * distinction. Inventer seize formes distinctes lisibles sur une
     * vingtaine de pixels donnerait surtout seize taches.
     */
    private static Ornament ornamentFor(String style) {
        if (style == null) return Ornament.BRACKETS;
        if (style.equals("fire") || style.equals("dragon")
            || style.equals("lightning") || style.equals("ember")) return Ornament.CARDINALS;
        if (style.equals("ice") || style.equals("crystal")
            || style.equals("ocean") || style.equals("sakura")) return Ornament.RING;
        if (style.equals("shadow") || style.equals("mystic")
            || style.equals("galaxy") || style.equals("neon")) return Ornament.CORNERS;
        return Ornament.BRACKETS;
    }

    /** Crochets a gauche et a droite. */
    private void drawBrackets(int cx, int cy, int colour) {
        final int h = 5, t = 1;
        for (int side = -1; side <= 1; side += 2) {
            int x = cx + side * RADIUS;
            DrawContext.fill(x, cy - h, x + t, cy + h, colour);                 // barre verticale
            DrawContext.fill(x - side * 2, cy - h, x + t, cy - h + t, colour);  // patte haute
            DrawContext.fill(x - side * 2, cy + h - t, x + t, cy + h, colour);  // patte basse
        }
    }

    /** Quatre traits aux points cardinaux. */
    private void drawCardinals(int cx, int cy, int colour) {
        final int len = 4, t = 1;
        DrawContext.fill(cx - t, cy - RADIUS - len, cx + t, cy - RADIUS, colour);
        DrawContext.fill(cx - t, cy + RADIUS, cx + t, cy + RADIUS + len, colour);
        DrawContext.fill(cx - RADIUS - len, cy - t, cx - RADIUS, cy + t, colour);
        DrawContext.fill(cx + RADIUS, cy - t, cx + RADIUS + len, cy + t, colour);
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
            int x = cx + (int) Math.round(Math.cos(a) * RADIUS);
            int y = cy + (int) Math.round(Math.sin(a) * RADIUS);
            DrawContext.fill(x, y, x + 1, y + 1, colour);
        }
    }

    /** Quatre equerres, comme un cadre de visee. */
    private void drawCorners(int cx, int cy, int colour) {
        final int len = 4, t = 1;
        for (int sx = -1; sx <= 1; sx += 2) {
            for (int sy = -1; sy <= 1; sy += 2) {
                int x = cx + sx * RADIUS;
                int y = cy + sy * RADIUS;
                // Branche horizontale, puis verticale, tracees vers le centre.
                DrawContext.fill(Math.min(x, x - sx * len), y, Math.max(x, x - sx * len), y + t, colour);
                DrawContext.fill(x, Math.min(y, y - sy * len), x + t, Math.max(y, y - sy * len), colour);
            }
        }
    }

    @Override
    public void tick() {
    }

    @Override
    public String getModId() {
        return "cosmeticcrosshair";
    }
}
