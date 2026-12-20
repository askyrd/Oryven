package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;

/**
 * Fond du HUD : normal ou transparent.
 *
 * Tous les elements du HUD qui passent par StyleHud (compteurs, listes,
 * touches...) lisent StyleHud.fond et StyleHud.couleurFond. Ce mod ne
 * dessine rien : il pose ces deux valeurs, et les remet a leur valeur
 * d'origine quand il est eteint.
 *
 * Le passage de l'un a l'autre est progressif (quelques battements) :
 * l'opacite rejoint sa cible au lieu de sauter.
 */
public class HudFondMod extends HudMod {

    private static final int FOND_D_ORIGINE = 0xB4262630;

    /** Opacite actuellement appliquee, 0 a 255 (flottant pour la transition). */
    private float courant = 140f;
    private boolean applique = false;

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
    }

    @Override
    public boolean dessine() {
        return false;
    }

    @Override
    public void tick() {
        final boolean transparent = "transparent".equals(opt("mode", "normal"));
        final int pct = Math.max(0, Math.min(100, opt("opacite", 70)));
        final float cible = transparent ? 0f : pct * 255f / 100f;
        if (!applique) {
            /* On part de l'etat reel du fond, pas de la cible : sans cela,
               allumer le mod en mode transparent ferait sauter le fond. */
            courant = ((StyleHud.couleurFond >>> 24) & 0xFF);
            if (!StyleHud.fond) courant = 0f;
        }
        courant += (cible - courant) * 0.35f;
        if (Math.abs(cible - courant) < 1f) courant = cible;
        final int a = Math.round(courant);
        StyleHud.fond = a >= 2;
        StyleHud.accent = opt("accent", false);
        StyleHud.couleurFond = (a << 24) | 0x262630;
        /* Sans fond, l'ombre du texte est ce qui le detache du decor. */
        if (transparent) StyleHud.ombre = true;
        applique = true;
    }

    @Override
    public void tickEteint() {
        if (!applique) return;
        applique = false;
        StyleHud.fond = true;
        StyleHud.accent = false;
        StyleHud.couleurFond = FOND_D_ORIGINE;
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.choix("mode", "Fond", "Normal, ou transparent (texte seul)",
                new String[] { "normal", "transparent" },
                new String[] { "Normal", "Transparent" }, "normal"),
            Reglage.curseur("opacite", "Opacite du fond normal",
                "En pourcents, quand le fond est normal", 0, 100, 5, 70),
            Reglage.bascule("accent", "Liseré d'accent",
                "Fine barre verte a gauche de chaque element du HUD", false));
    }

    @Override
    public String getModId() {
        return "hudfond";
    }
}
