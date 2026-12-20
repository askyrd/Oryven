package fr.evergreen.mods;

import net.minecraft.text.MutableText;
import net.minecraft.text.StyleSpriteSource;
import net.minecraft.text.Style;
import net.minecraft.text.Text;
import net.minecraft.util.Formatting;
import net.minecraft.util.Identifier;

/**
 * Le badge Oryven : la marque du launcher (Saturne), dessinee comme UN
 * caractere d'une police a images, `evergreen:oryven`
 * (assets/evergreen/font/oryven.json, glyphe U+E000). Ce n'est pas du texte
 * « Oryven » : c'est l'icone, placee a GAUCHE du pseudo ou du grade, qui suit
 * la mise en page du jeu comme n'importe quelle lettre.
 *
 * Blanc force : un glyphe a images prend la couleur du texte qui le porte, et
 * une icone teintee par la couleur du grade ne serait plus la marque.
 */
public final class BadgeOryven {
    private BadgeOryven() {}

    private static final Style STYLE = Style.EMPTY
        .withFont(new StyleSpriteSource.Font(Identifier.of("evergreen", "oryven")))
        .withColor(Formatting.WHITE);

    /** L'icone seule. */
    public static MutableText icone() {
        return Text.literal("\uE000").setStyle(STYLE);
    }

    /** « [icone] nom » : l'icone a gauche, le nom (et son grade) intacts apres. */
    public static MutableText devant(Text nom) {
        return Text.empty().append(icone()).append(Text.literal("  ")).append(nom);
    }
}
