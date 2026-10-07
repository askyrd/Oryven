package fr.evergreen.mods.mods;

import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;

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
 */
public class CosmeticCrosshairMod extends HudMod {

    /** Distance entre le centre et l'ornement, en pixels d'interface. */
    /* Le rayon par defaut, et le rayon REEL.
    
       L'ornement entoure le viseur du jeu sans le remplacer : trop
       serre, les deux se confondent ; trop large, on ne le voit plus
       en visant. Le bon reglage depend de la resolution, donc de la
       machine — pas du code. */
    private static final int RAYON_DEFAUT = 9;

    private int rayon() {
        return opt("rayon", RAYON_DEFAUT);
    }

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
        final int colour = 0xC0000000 | (piece.colourA() & 0xFFFFFF);

        switch (ornamentFor(piece.style())) {
            case BRACKETS -> drawBrackets(context, cx, cy, colour);
            case CARDINALS -> drawCardinals(context, cx, cy, colour);
            case RING -> drawRing(context, cx, cy, colour);
            case CORNERS -> drawCorners(context, cx, cy, colour);
        }
    }

    private enum Ornament { BRACKETS, CARDINALS, RING, CORNERS }

    /**
     * Forme associee a un style.
     *
     * Quatre formes pour seize styles : la couleur fait le reste de la
     * distinction. Inventer seize formes distinctes lisibles sur une
     * vingtaine de pixels donnerait surtout seize taches.
     */
    private static Ornament ornamentFor(String style) {
        if (style == null) return Ornament.BRACKETS;
        return switch (style) {
            case "fire", "dragon", "lightning", "ember" -> Ornament.CARDINALS;
            case "ice", "crystal", "ocean", "sakura"    -> Ornament.RING;
            case "shadow", "mystic", "galaxy", "neon"   -> Ornament.CORNERS;
            default                                      -> Ornament.BRACKETS;
        };
    }

    /** Crochets a gauche et a droite. */
    private void drawBrackets(DrawContext ctx, int cx, int cy, int colour) {
        final int h = 5, t = 1;
        for (int side = -1; side <= 1; side += 2) {
            int x = cx + side * rayon();
            ctx.fill(x, cy - h, x + t, cy + h, colour);                 // barre verticale
            ctx.fill(x - side * 2, cy - h, x + t, cy - h + t, colour);  // patte haute
            ctx.fill(x - side * 2, cy + h - t, x + t, cy + h, colour);  // patte basse
        }
    }

    /** Quatre traits aux points cardinaux. */
    private void drawCardinals(DrawContext ctx, int cx, int cy, int colour) {
        final int len = 4, t = 1;
        ctx.fill(cx - t, cy - rayon() - len, cx + t, cy - rayon(), colour);
        ctx.fill(cx - t, cy + rayon(), cx + t, cy + rayon() + len, colour);
        ctx.fill(cx - rayon() - len, cy - t, cx - rayon(), cy + t, colour);
        ctx.fill(cx + rayon(), cy - t, cx + rayon() + len, cy + t, colour);
    }

    /**
     * Anneau approche par segments.
     *
     * DrawContext ne sait dessiner que des rectangles. Un cercle se compose
     * donc de petits segments places sur la circonference — seize suffisent
     * a ce rayon pour que l'oeil lise un cercle et non un polygone.
     */
    private void drawRing(DrawContext ctx, int cx, int cy, int colour) {
        final int segments = 16;
        for (int i = 0; i < segments; i++) {
            double a = (Math.PI * 2 * i) / segments;
            int x = cx + (int) Math.round(Math.cos(a) * rayon());
            int y = cy + (int) Math.round(Math.sin(a) * rayon());
            ctx.fill(x, y, x + 1, y + 1, colour);
        }
    }

    /** Quatre equerres, comme un cadre de visee. */
    private void drawCorners(DrawContext ctx, int cx, int cy, int colour) {
        final int len = 4, t = 1;
        for (int sx = -1; sx <= 1; sx += 2) {
            for (int sy = -1; sy <= 1; sy += 2) {
                int x = cx + sx * rayon();
                int y = cy + sy * rayon();
                // Branche horizontale, puis verticale, tracees vers le centre.
                ctx.fill(Math.min(x, x - sx * len), y, Math.max(x, x - sx * len), y + t, colour);
                ctx.fill(x, Math.min(y, y - sy * len), x + t, Math.max(y, y - sy * len), colour);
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
