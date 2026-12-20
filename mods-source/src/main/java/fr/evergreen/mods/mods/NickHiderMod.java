package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;

/**
 * Nick Hider : ton pseudo est remplace par un faux nom partout ou le jeu
 * l'ecrit (chat, liste TAB, etiquettes, tableau des scores...). Pour une capture ou un
 * stream qu'on ne veut pas relier a son compte.
 *
 * Purement visuel et local : le serveur et les autres joueurs voient
 * toujours ton vrai pseudo.
 *
 * 1.8.9 : le remplacement se fait a l'entree du dessin et de la mesure du
 * texte (NickHiderMixin sur TextRenderer), donc tout texte du jeu est couvert
 * et la mise en page reste juste.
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
                moi = c.player.getGameProfile().getName();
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
