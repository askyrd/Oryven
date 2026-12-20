package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;

/**
 * Vie des joueurs : afficher ou masquer les coeurs des AUTRES joueurs.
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

    /** Vrai quand les coeurs des autres joueurs doivent etre caches. */
    public static boolean masquer() {
        /* Par defaut les coeurs sont caches, mod allume ou non (demande) :
           seul le mod allume ET la case cochee les rend. */
        if (!ModManager.isModEnabled("playerhealth")) return true;
        return !"1".equals(ModManager.option("playerhealth", "afficher", "0"));
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.bascule("afficher", "Afficher la vie des joueurs",
                "Decoche : plus aucun coeur sous les pseudos ni dans la liste TAB", false));
    }

    @Override
    public String getModId() {
        return "playerhealth";
    }
}
