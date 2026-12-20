package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

/**
 * Animations 1.7.
 *
 * Block Hit : en 1.7, frapper tout en bloquant a l'epee faisait bouger
 * l'epee (la pose de blocage s'accompagnait du mouvement du coup). La 1.8
 * force la progression du coup a zero dans cette pose : l'epee reste figee.
 * HeldItemRendererMixin rend au rendu la vraie progression du coup.
 *
 * Seul le RENDU change : aucun paquet, aucune regle de combat. Rien n'est
 * dessine par le mod lui-meme.
 *
 * Pas d'equivalent en 1.21 : l'epee n'y bloque plus (le bouclier a sa propre
 * animation), le mod y est donc absent plutot que sans effet.
 */
public class Animations17Mod extends HudMod {

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
    }

    @Override
    public boolean dessine() {
        return false;
    }

    @Override
    public void tick() {
    }

    /** Block Hit actif : le mod est allume ET ce reglage coche (par defaut oui). */
    public static boolean blockHit() {
        return ModManager.isModEnabled("animations17")
            && !"0".equals(ModManager.option("animations17", "blockhit", "1"));
    }

    /** Frapper (animation du coup) pendant qu'on bande l'arc, comme en 1.7. */
    public static boolean arc() {
        return ModManager.isModEnabled("animations17")
            && !"0".equals(ModManager.option("animations17", "arc", "1"));
    }

    /** Frapper pendant qu'on mange ou boit, comme en 1.7. */
    public static boolean manger() {
        return ModManager.isModEnabled("animations17")
            && !"0".equals(ModManager.option("animations17", "manger", "1"));
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.bascule("blockhit", "Block Hit 1.7",
                "L'epee bouge quand on frappe en bloquant, comme en 1.7", true),
            Reglage.bascule("arc", "Coup avec l'arc bande",
                "Le bras frappe meme quand on tend l'arc, comme en 1.7", true),
            Reglage.bascule("manger", "Coup en mangeant ou buvant",
                "Le bras frappe meme quand on mange ou boit, comme en 1.7", true));
    }

    @Override
    public String getModId() {
        return "animations17";
    }
}
