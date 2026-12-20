package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;

/**
 * Vie des joueurs : le nombre de coeurs sous le pseudo des AUTRES joueurs.
 *
 * Deux endroits les montrent : la ligne sous le pseudo (objectif « sous le
 * nom » du tableau des scores) et la colonne de la liste TAB. Deux mixins
 * (VieJoueursMixin, VieTabMixin) les retirent quand masquer() est vrai.
 * La vie du joueur lui-meme (barre du bas) n'est pas concernee, et rien
 * d'autre du HUD non plus.
 */
public class VieJoueursMod extends HudMod {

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

    /** Vrai quand la vie sous le pseudo doit etre cachee : jamais par defaut, seulement si le mod est allume et la case decochee. */
    public static boolean masquerSousPseudo() {
        if (!ModManager.isModEnabled("playerhealth")) return false;
        return "0".equals(ModManager.option("playerhealth", "afficher", "1"));
    }

    /** Aucun coeur dans la liste TAB, quoi qu'il arrive (demande). */
    public static boolean masquerTab() {
        return true;
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.bascule("afficher", "Vie sous les pseudos",
                "Le nombre de coeurs sous le pseudo des joueurs (jamais dans la liste TAB)", true));
    }

    @Override
    public String getModId() {
        return "playerhealth";
    }
}
