package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.ModManager;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.item.Item;
import net.minecraft.item.ItemStack;
import net.minecraft.item.tooltip.TooltipType;
import net.minecraft.registry.Registries;
import net.minecraft.text.MutableText;
import net.minecraft.text.Text;
import net.minecraft.util.Formatting;

import java.util.List;

/**
 * Enrichit les infobulles d'objets.
 *
 * Ajoute ce que le jeu ne montre pas : la durabilite chiffree plutot qu'une
 * barre a estimer a l'oeil, et l'identifiant de registre, utile des que l'on
 * ecrit une commande.
 *
 * Le branchement se fait sur ItemTooltipCallback, un evenement de l'API
 * Fabric. Aucun mixin n'est necessaire, donc rien a reajuster a chaque
 * version de Minecraft.
 */
public class ItemTooltipMod extends HudMod {

    public ItemTooltipMod() {
        this.x = 10;
        this.y = 340;
        this.color = 0xA8B7B0;
    }

    /**
     * Appele par Fabric pour chaque infobulle affichee.
     *
     * La methode est statique : l'evenement est enregistre au demarrage,
     * avant qu'une instance de mod n'existe forcement, et la garder statique
     * evite de capturer une reference qui pourrait etre nulle.
     *
     * Signature de l'API 1.21 : le contexte est passe de
     * net.minecraft.client.item.TooltipContext a Item.TooltipContext en
     * 1.20.5, et un parametre TooltipType s'est ajoute. Les deux doivent
     * figurer meme si on ne les lit pas, sinon la reference de methode ne
     * correspond plus a l'interface de l'evenement.
     */
    public static void appendLines(ItemStack stack, Item.TooltipContext context,
                                   TooltipType type, List<Text> lines) {
        if (!ModManager.isModEnabled("tooltip")) return;
        if (stack == null || stack.isEmpty()) return;

        if (vu("durabilite") && stack.isDamageable()) {
            int max = stack.getMaxDamage();
            int left = max - stack.getDamage();
            int pct = max > 0 ? (left * 100) / max : 0;

            // Vert au-dessus de la moitie, jaune au quart, rouge en dessous :
            // la couleur porte l'urgence, le chiffre porte le detail.
            Formatting tint = pct > 50 ? Formatting.GREEN
                            : pct > 25 ? Formatting.YELLOW
                                       : Formatting.RED;

            MutableText line = Text.literal("Durabilite : ")
                .formatted(Formatting.GRAY)
                .append(Text.literal(left + " / " + max + " (" + pct + "%)")
                            .formatted(tint));
            lines.add(line);
        }

        if (vu("quantite") && stack.getCount() > 1) {
            lines.add(Text.literal("Quantite : " + stack.getCount())
                          .formatted(Formatting.GRAY));
        }

        if (vu("identifiant", false)) {
            lines.add(Text.literal(Registries.ITEM.getId(stack.getItem()).toString())
                      .formatted(Formatting.DARK_GRAY));
        }
    }

    /** Un reglage de CE mod, lisible depuis une methode statique.
     *
     *  `appendLines` est enregistree au demarrage, avant qu'une instance
     *  n'existe forcement : elle passe donc par ModManager, comme
     *  ChatMod.decorate. C'est la forme de l'evenement qui l'impose. */
    private static boolean vu(String cle) {
        return vu(cle, true);
    }

    private static boolean vu(String cle, boolean defaut) {
        return "1".equals(fr.evergreen.mods.ModManager.option("tooltip", cle, defaut ? "1" : "0"));
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.bascule("durabilite", "Durabilite",
                "Points restants et pourcentage, teintes selon l'usure", true),
            Reglage.bascule("quantite", "Quantite",
                "Le nombre d'objets de la pile, deja lisible sur l'icone", true),
            Reglage.bascule("identifiant", "Identifiant technique",
                "Utile pour ecrire une commande, bruit le reste du temps", false));
    }

    /* Le mod n'a pas de presence a l'ecran : tout se joue dans l'infobulle. */
    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
    }

    /** Agit par mixin : rien a placer, rien a teinter. */
    @Override
    public boolean dessine() {
        return false;
    }

    @Override
    public void tick() {
    }

    @Override
    public String getModId() {
        return "tooltip";
    }
}
