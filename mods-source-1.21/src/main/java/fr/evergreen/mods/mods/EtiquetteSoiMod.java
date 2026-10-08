package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;

/**
 * Son propre pseudo au-dessus de sa tete, en vue exterieure.
 *
 * ------------------------------------------------------------------------
 * Ce qui manquait
 * ------------------------------------------------------------------------
 *
 * Le catalogue portait bien un mod « nametag » — mais sous ce nom se cache
 * une LISTE DES JOUEURS PROCHES, qui exclut explicitement celui qui joue.
 * Sa description au catalogue, « Etiquettes des joueurs », entretenait la
 * confusion : on pouvait l'allumer en croyant obtenir son propre nom, et
 * obtenir un panneau de noms d'autrui.
 *
 * Rien, nulle part, ne montrait son propre pseudo. Le jeu le refuse par
 * construction en vue exterieure — voir EtiquetteSoiMixin, qui explique le
 * pourquoi au bytecode.
 *
 * ------------------------------------------------------------------------
 * Un mod sans dessin
 * ------------------------------------------------------------------------
 *
 * Il ne dessine rien lui-meme : c'est le JEU qui dessine l'etiquette, avec
 * son cadre, son estompage et son orientation. Ce mod n'est qu'un
 * interrupteur, que le mixin consulte. D'ou `dessine()` a faux : il n'a ni
 * position ni couleur a regler, et n'a donc rien a faire dans le tableau de
 * bord.
 *
 * Sa couleur, si le joueur en porte une, vient du cosmetique « nametag » par
 * EtiquetteEverGreen — la meme que les autres voient. C'est voulu : une
 * etiquette qu'on serait seul a voir dans une autre teinte ne dirait plus
 * rien de ce qu'on montre.
 */
public class EtiquetteSoiMod extends HudMod {

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
    }

    /** Le jeu dessine l'etiquette : rien a placer, rien a teinter. */
    @Override
    public boolean dessine() {
        return false;
    }

    @Override
    public void tick() {
    }

    /* PAS de reglages, et c'est un constat, pas un oubli.
     *
     * Ce mod est une bascule et rien de plus : son mixin montre l'etiquette
     * du joueur a lui-meme en vue exterieure, sous des conditions qui ne se
     * negocient pas — pas en premiere personne (on ne se voit pas), pas quand
     * le HUD est masque, pas quand on est monte, pas quand on est invisible.
     * Chacune de ces quatre-la repond a « sinon l'affichage serait faux », et
     * en faire des reglages offrirait de rendre le jeu incorrect.
     *
     * Un interrupteur sans autre reglage n'est pas une lacune. En inventer un
     * — une opacite, une distance — donnerait un reglage fantome, ce que ce
     * depot passe son temps a retirer. */

    @Override
    public String getModId() {
        return "selfnametag";
    }
}
