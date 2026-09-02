package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.item.Item;
import net.minecraft.item.ItemStack;
import net.minecraft.text.LiteralText;
import net.minecraft.text.Text;

import java.util.List;

/**
 * Enrichit les infobulles d'objets.
 *
 * Ajoute ce que le jeu ne montre pas : la durabilite chiffree plutot qu'une
 * barre a estimer a l'oeil, et l'identifiant, utile des que l'on ecrit une
 * commande.
 *
 * ------------------------------------------------------------------------
 * Portage 1.21 -> 1.8.9 : mixin plutot que ItemTooltipCallback
 * ------------------------------------------------------------------------
 *
 * La 1.21 se branchait sur ItemTooltipCallback, un evenement Fabric. Ce
 * module n'a pas de republication utilisable pour cette version (voir le
 * commentaire de ModManager.registerAll()). ItemStackTooltipMixin le
 * remplace, avec require = 0 sur son injecteur : la signature exacte de
 * ItemStack.getTooltip() en 1.8.9 n'a jamais ete confrontee a un vrai build
 * depuis cet environnement — si elle differe de ce qui est suppose, le mod
 * se desactive silencieusement au lieu d'empecher le jeu de demarrer.
 */
public class ItemTooltipMod extends HudMod {

    public ItemTooltipMod() {
        this.x = 10;
        this.y = 340;
        this.color = 0xA8B7B0;
    }

    /**
     * Ajoute les lignes supplementaires a une infobulle deja construite.
     *
     * Appele par le mixin, apres la construction normale de la liste : on
     * complete, on ne reconstruit rien.
     */
    public static void appendLines(ItemStack stack, List<Text> lines) {
        if (stack == null || lines == null) return;

        if (stack.isDamageable()) {
            int max = stack.getMaxDamage();
            int left = max - stack.getDamage();
            int pct = max > 0 ? (left * 100) / max : 0;
            lines.add(new LiteralText(
                "Durabilite : " + left + " / " + max + " (" + pct + "%)"));
        }

        if (stack.count > 1) {
            lines.add(new LiteralText("Quantite : " + stack.count));
        }

        lines.add(new LiteralText(stack.getTranslationKey()));
    }

    /* Le mod n'a pas de presence a l'ecran : tout se joue dans l'infobulle. */
    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
    }

    @Override
    public void tick() {
    }

    @Override
    public String getModId() {
        return "tooltip";
    }
}
