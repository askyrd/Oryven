package fr.evergreen.mods.mods;

import fr.evergreen.mods.CapeTexture;
import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.HudMod;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;

/**
 * Cape EverGreen.
 *
 * Le mod lui-meme n'affiche rien : la texture est preparee par CapeTexture
 * et appliquee au joueur par PlayerCapeMixin. Sa raison d'etre ici est de
 * rendre la fonction activable depuis le launcher, et de charger la texture
 * au demarrage plutot qu'a la premiere image de rendu — ou une lecture de
 * fichier provoquerait un a-coup visible.
 */
public class CosmeticCapeMod extends HudMod {

    @Override
    public void tick() {
        // Premiere sollicitation : declenche le chargement, puis la valeur
        // est memorisee. Les appels suivants ne coutent rien.
        if (CosmeticState.has("cape")) CapeTexture.get();
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
    }

    /** Agit par mixin : rien a placer, rien a teinter. */
    @Override
    public boolean dessine() {
        return false;
    }


    /* Le reglage existe maintenant des DEUX cotes.
     *
     * Il avait ete ecarte ici parce qu'il n'aurait rien commande : le mixin
     * n'appliquait la cape qu'a soi-meme, faute d'une recherche par joueur.
     * Cette recherche est desormais la — `CosmeticTexture.dePiece`, par le
     * catalogue — et la bascule agit. */
    @Override
    public java.util.List<fr.evergreen.mods.Reglage> reglages() {
        return fr.evergreen.mods.Reglage.liste(
            fr.evergreen.mods.Reglage.bascule("autres",
                "Voir la cape des autres",
                "La tienne reste visible dans tous les cas", true));
    }

    @Override
    public String getModId() {
        return "cosmeticcape";
    }
}
