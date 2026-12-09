package fr.evergreen.mods.mods;

import fr.evergreen.mods.EverGreenModsEntrypoint;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.item.ItemStack;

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
 * remplace.
 *
 * ------------------------------------------------------------------------
 * Des CHAINES, et c'est ce qui faisait planter le jeu
 * ------------------------------------------------------------------------
 *
 * Ces lignes etaient ajoutees sous forme de `LiteralText`, comme en 1.21.
 * En 1.8.9, `ItemStack.getTooltip` rend un `List<String>` — la signature
 * exacte est `(Lwn;Z)Ljava/util/List;` — et `Screen.renderTooltip` CASTE
 * chaque element en String.
 *
 * L'effacement des generiques laissait passer l'erreur a la compilation
 * comme a l'injection : le mixin declarait `List<Text>`, personne ne
 * verifiait, et les `LiteralText` entraient dans une liste de chaines sans
 * un mot. Le jeu plantait au premier survol d'un objet dans un coffre —
 * donc a la premiere connexion sur un serveur qui ouvre un menu :
 *
 *     java.lang.ClassCastException:
 *       net.minecraft.class_1989 cannot be cast to java.lang.String
 *
 * `class_1989`, c'est LiteralText. La mise en forme se fait donc au
 * caractere § , comme partout ailleurs en 1.8.9.
 */
public class ItemTooltipMod extends HudMod {

    /** Le desaccord de type ne se signale qu'une fois : il se repeterait a
        chaque survol d'objet, et un journal noye ne se lit plus. */
    private static boolean typeSignale = false;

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
    public static void appendLines(ItemStack stack, List<String> lines) {
        if (stack == null || lines == null) return;

        /* On verifie ce qu'il y a DEJA dans la liste avant d'y ajouter.
         *
         * L'effacement des generiques rend `List<String>` invisible a
         * l'execution : ni le compilateur ni l'injecteur de mixin ne
         * garantissent que cette liste contient bien des chaines. C'est
         * precisement ce qui a plante le jeu — des `LiteralText` y sont
         * entres sans un mot, et le cast a explose des heures plus tard, au
         * premier survol d'un objet dans un menu.
         *
         * Trois lignes pour transformer « plante a un moment imprevisible »
         * en « ne fait rien, et le dit une fois ». */
        if (!lines.isEmpty() && !(lines.get(0) instanceof String)) {
            if (!typeSignale) {
                typeSignale = true;
                EverGreenModsEntrypoint.LOGGER.warn(
                    "Infobulle : liste de " + lines.get(0).getClass().getName()
                    + " la ou des chaines sont attendues — lignes non ajoutees.");
            }
            return;
        }

        /* STATIQUE, appelee par le mixin : pas d'instance sous la main,
           donc lecture par ModManager — meme forme que ChatMod.decorate.
           C'est la forme du mixin qui l'impose, pas un choix. */
        if (vu("durabilite") && stack.isDamageable()) {
            int max = stack.getMaxDamage();
            int left = max - stack.getDamage();
            int pct = max > 0 ? (left * 100) / max : 0;

            /* Vert au-dessus de la moitie, orange au-dessus du quart, rouge
               en dessous : la couleur porte l'information avant le chiffre. */
            String teinte = pct > 50 ? "\u00a7a" : pct > 25 ? "\u00a76" : "\u00a7c";
            lines.add(teinte + "Durabilite : " + left + " / " + max + " (" + pct + "%)");
        }

        if (vu("quantite") && stack.count > 1) {
            lines.add("\u00a77Quantite : " + stack.count);
        }

        /* Gris fonce : l'identifiant sert quand on ecrit une commande, il
           n'a pas a disputer la vedette au nom de l'objet. */
        /* L identifiant du REGISTRE (« minecraft:diamond_sword »), celui qu on
           tape dans une commande ; getTranslationKey() rendait la cle de
           langue (« item.swordDiamond »), qui ne sert dans aucune commande. */
        if (vu("identifiant", false)) {
            Object id = null;
            try { id = net.minecraft.item.Item.REGISTRY.getIdentifier(stack.getItem()); }
            catch (RuntimeException ignore) { }
            lines.add("\u00a78" + (id != null ? id.toString() : stack.getTranslationKey()));
        }
    }

    /** Un reglage de CE mod, lisible depuis une methode statique. */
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
