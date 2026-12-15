package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.ScoreboardMod;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.hud.InGameHud;
import net.minecraft.client.render.RenderTickCounter;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Deplace le tableau des scores du jeu, sans le redessiner.
 *
 * ------------------------------------------------------------------------
 * Deux defauts corriges l'un apres l'autre, par la meme methode
 * ------------------------------------------------------------------------
 *
 * D'abord il y en avait DEUX a l'ecran : ScoreboardMod redessinait le
 * tableau a la position choisie pendant que le jeu continuait de dessiner le
 * sien. Sur une capture en jeu, la colonne de droite etait illisible.
 *
 * On a donc annule celui du jeu. Le doublon a disparu, et avec lui les
 * couleurs, les icones, le fond sombre et l'alignement a droite : ne
 * restait que la version redessinee, plus pauvre que l'originale. Corriger
 * en supprimant le meilleur des deux.
 *
 * La bonne reponse tenait entre les deux : laisser le jeu dessiner SON
 * tableau, entier, et se contenter de le deplacer. On translate la matrice
 * avant le dessin, on la restaure apres. Tout ce que le serveur envoie
 * traverse intact, y compris ce qu'il inventera plus tard.
 *
 * ------------------------------------------------------------------------
 * Pourquoi RETURN suffit a depiler
 * ------------------------------------------------------------------------
 *
 * `@At("RETURN")` s'applique a CHAQUE sortie normale de la methode, y
 * compris les retours anticipes — et cette methode en a un, quand aucun
 * objectif n'est affiche. Une seule paire suffit donc.
 *
 * Ce qu'elle ne couvre pas, c'est le cas ou l'on n'atteint JAMAIS ces
 * RETURN : un autre mixin qui annule la methode (`ci.cancel()` rend la main
 * a son propre point d'injection), ou une exception levee pendant le dessin.
 * La matrice reste alors empilee.
 *
 * D'ou le rattrapage a l'entree. Remettre simplement le drapeau a faux
 * abandonnait la matrice orpheline, et l'image suivante en empilait une de
 * plus : le HUD entier derivait d'un cran par image jusqu'a saturer la pile,
 * sans autre issue que relancer le jeu. On depile donc d'abord ce qui reste,
 * ce qui borne la casse a une seule image.
 *
 * ------------------------------------------------------------------------
 * Ne rien faire quand il n'y a rien a faire
 * ------------------------------------------------------------------------
 *
 * `ecart()` rend null tant que le joueur n'a pas deplace le tableau. On
 * n'empile alors aucune matrice : a l'etat neutre, ce mixin coute un test de
 * nullite par image, et le tableau est EXACTEMENT celui d'avant — au pixel.
 *
 * `require = 0` : une cible manquee rend un tableau qu'on ne peut plus
 * bouger. C'est un agrement perdu, pas un client qui refuse de demarrer.
 */
@Mixin(InGameHud.class)
public class TableauScoresMixin {

    /** Empile-t-on une matrice pour cette image ? Lue au RETURN pour savoir
        s'il faut la depiler — sans quoi une image ou l'ecart devient nul
        entre les deux injections depilerait une matrice qui n'est pas a
        nous, et deformerait tout le reste du HUD. */
    private boolean evergreen$matriceEmpilee;

    @Inject(method = "renderScoreboardSidebar(Lnet/minecraft/client/gui/DrawContext;Lnet/minecraft/client/render/RenderTickCounter;)V",
            at = @At("HEAD"), require = 0)
    private void evergreen$deplacerAvant(DrawContext context,
                                         RenderTickCounter tickCounter,
                                         CallbackInfo ci) {
        /* Une matrice restee de l'image precedente se depile ICI.
         *
         * Le depilage de la fin n'est pas garanti. Deux chemins le sautent :
         * un autre mixin qui ANNULE cette methode — `ci.cancel()` rend la
         * main a son propre point d'injection, sans jamais atteindre les
         * RETURN auxquels notre depilage est accroche, et l'ordre
         * d'application des mixins decide lequel gagne — ou une exception
         * levee pendant le dessin de vanilla.
         *
         * Sans ce rattrapage, remettre simplement le drapeau a faux
         * abandonnait la matrice orpheline : l'image suivante en empilait une
         * de plus, et ainsi de suite. Le HUD entier derivait d'un cran par
         * image jusqu'a saturer la pile. Une fuite qu'on ne peut pas ne pas
         * voir, mais qu'on ne pouvait pas non plus arreter sans relancer le
         * jeu. */
        if (this.evergreen$matriceEmpilee) {
            this.evergreen$matriceEmpilee = false;
            try {
                context.getMatrices().popMatrix();
            } catch (Throwable ignore) {
            }
        }

        try {
            int[] ecart = ScoreboardMod.ecart();
            final float k = ScoreboardMod.facteurTaille();
            if (ecart == null && k == 1.0f) return;
            context.getMatrices().pushMatrix();
            this.evergreen$matriceEmpilee = true;
            if (ecart != null) {
                context.getMatrices().translate(ecart[0], ecart[1]);
            }
            /* Taille (1.27) : mise a l'echelle autour du point ou le jeu
               ancre le tableau — le bord droit, a mi-hauteur. */
            if (k != 1.0f) {
                final float px = context.getScaledWindowWidth();
                final float py = context.getScaledWindowHeight() / 2.0f;
                context.getMatrices().translate(px, py);
                context.getMatrices().scale(k, k);
                context.getMatrices().translate(-px, -py);
            }
        } catch (Throwable ignore) {
            /* Le tableau reste ou le jeu le met. */
            this.evergreen$matriceEmpilee = false;
        }
    }

    @Inject(method = "renderScoreboardSidebar(Lnet/minecraft/client/gui/DrawContext;Lnet/minecraft/client/render/RenderTickCounter;)V",
            at = @At("RETURN"), require = 0)
    private void evergreen$restaurerApres(DrawContext context,
                                          RenderTickCounter tickCounter,
                                          CallbackInfo ci) {
        if (!this.evergreen$matriceEmpilee) return;
        this.evergreen$matriceEmpilee = false;
        try {
            context.getMatrices().popMatrix();
        } catch (Throwable ignore) {
        }
    }
}
