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


    /* PAS de reglage « voir la cape des autres » sur cette version.
     *
     * Il ne commanderait rien : `PlayerCapeMixin` n'applique ici la cape
     * qu'a SOI-MEME, faute d'une recherche par joueur — son commentaire
     * l'explique, appliquer la sienne a tout le monde les habillerait tous
     * de la meme. L'arbre 1.8.9, lui, fait cette recherche par le canal de
     * presence, et c'est la que le reglage existe.
     *
     * Declarer ici une bascule sans effet serait un reglage qui mentit, ce
     * qui est pire qu'un reglage absent : on le change, rien ne bouge, et
     * l'on cherche la cause ailleurs. La vraie correction est de porter la
     * recherche par joueur dans ce mixin — c'est une fonctionnalite a
     * ajouter, pas un oubli a rattraper en une ligne. */

    @Override
    public String getModId() {
        return "cosmeticcape";
    }
}
