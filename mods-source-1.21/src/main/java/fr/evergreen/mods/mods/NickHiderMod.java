package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.Reglage;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.text.MutableText;
import net.minecraft.text.Style;
import net.minecraft.text.Text;

/**
 * Nick Hider : ton pseudo est remplace par un faux nom partout ou le jeu
 * l'ecrit (chat, liste TAB, etiquettes). Pour une capture ou un
 * stream qu'on ne veut pas relier a son compte.
 *
 * Purement visuel et local : le serveur et les autres joueurs voient
 * toujours ton vrai pseudo.
 *
 * 1.21 : le chat, la liste TAB et l'etiquette au-dessus de la tete sont
 * couverts (NickHiderMixin, ChatHud, PlayerListHud). Les styles, couleurs et
 * clics du texte d'origine sont conserves.
 */
public class NickHiderMod extends HudMod {

    private static volatile String moi = "";

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
    }

    @Override
    public boolean dessine() {
        return false;
    }

    @Override
    public void tick() {
        try {
            final MinecraftClient c = MinecraftClient.getInstance();
            if (c != null && c.player != null && c.player.getGameProfile() != null) {
                moi = c.player.getGameProfile().name();
            }
        } catch (Throwable ignore) {
        }
    }

    @Override
    public void tickEteint() {
    }

    private static String faux() {
        String f = ModManager.option("nickhider", "pseudo", "Joueur");
        return f == null || f.trim().isEmpty() ? "Joueur" : f.trim();
    }

    /** Le texte, avec ton pseudo remplace. Rapide et sans effet si le mod est eteint. */
    public static String remplacer(String s) {
        if (s == null || s.isEmpty()) return s;
        final String nom = moi;
        if (nom.isEmpty() || !ModManager.isModEnabled("nickhider")) return s;
        if (s.indexOf(nom) < 0) return s;
        return s.replace(nom, faux());
    }

    /** Meme chose pour un texte du jeu, en gardant styles, couleurs et clics. */
    public static Text remplacer(Text t) {
        if (t == null) return t;
        final String nom = moi;
        if (nom.isEmpty() || !ModManager.isModEnabled("nickhider")) return t;
        try {
            if (t.getString().indexOf(nom) < 0) return t;
            final String faux = faux();
            final MutableText sortie = Text.empty();
            t.visit(new net.minecraft.text.StringVisitable.StyledVisitor<Object>() {
                public java.util.Optional<Object> accept(Style style, String texte) {
                    sortie.append(Text.literal(texte.replace(nom, faux)).setStyle(style));
                    return java.util.Optional.empty();
                }
            }, Style.EMPTY);
            return sortie;
        } catch (Throwable e) {
            return t;
        }
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.texte("pseudo", "Faux pseudo",
                "Affiche a la place du tien (visuel : les autres voient toujours ton vrai pseudo)", "Joueur", 16));
    }

    @Override
    public String getModId() {
        return "nickhider";
    }
}
