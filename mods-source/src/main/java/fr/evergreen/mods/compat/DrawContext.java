package fr.evergreen.mods.compat;

import net.minecraft.client.font.TextRenderer;
import net.minecraft.client.gui.DrawableHelper;
import net.minecraft.client.util.Window;

/**
 * Reconstitue, au-dessus des primitives 1.8.9, la petite tranche de l'API
 * DrawContext (apparue en 1.20) dont les mods se servent : texte, rectangles
 * pleins, degrades, dimensions a l'echelle.
 *
 * Pourquoi une classe plutot qu'une reecriture de chaque appel : les mods
 * HUD texte ne font qu'un import a changer — net.minecraft.client.gui.
 * DrawContext devient fr.evergreen.mods.compat.DrawContext — le reste du
 * fichier reste identique a la version 1.21.
 *
 * fill() et fillGradient() sont protected static dans DrawableHelper : un
 * mod qui n'etend pas DrawableHelper lui-meme (aucun n'en a de raison) ne
 * peut pas les appeler par heritage, meme via une variable typee
 * DrawContext — l'acces protected exige que le CODE APPELANT vive dans une
 * sous-classe, pas seulement que la valeur en soit une. Elles sont donc
 * redeclarees ici en public static, ce qui est une extension d'acces
 * autorisee lors d'un masquage de methode statique.
 */
public class DrawContext extends DrawableHelper {

    private final Window window;

    public DrawContext(Window window) {
        this.window = window;
    }

    /**
     * Signature volontairement alignee sur DrawContext.drawText (1.21) :
     * (renderer, texte, x, y, couleur, ombre). Ainsi HudMod.drawText, ecrit
     * une fois, n'a pas besoin d'etre reecrit pour cette version.
     */
    public void drawText(TextRenderer textRenderer, String text, int x, int y, int color, boolean shadow) {
        if (textRenderer == null) return;
        textRenderer.draw(text, x, y, color, shadow);
    }

    public int getScaledWindowWidth() {
        return (int) window.getScaledWidth();
    }

    public int getScaledWindowHeight() {
        return (int) window.getScaledHeight();
    }

    public static void fill(int x1, int y1, int x2, int y2, int color) {
        DrawableHelper.fill(x1, y1, x2, y2, color);
    }

    /*
     * fillGradient, contrairement a fill, est une methode d'INSTANCE dans
     * DrawableHelper (son premier parametre tiny est p1, pas p0 : la place
     * p0 est prise par le "this" implicite). La redeclarer static, comme
     * fill, est rejete a la compilation — on ne peut pas durcir une methode
     * d'instance en methode statique en la masquant. Un override classique,
     * qui elargit protected en public, est la bonne forme ici.
     */
    @Override
    public void fillGradient(int x1, int y1, int x2, int y2, int colorStart, int colorEnd) {
        super.fillGradient(x1, y1, x2, y2, colorStart, colorEnd);
    }
}
