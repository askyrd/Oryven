package fr.evergreen.mods.mixin;

import com.mojang.blaze3d.platform.GlStateManager;
import fr.evergreen.mods.mods.ScoreboardMod;
import net.minecraft.client.gui.hud.InGameHud;
import net.minecraft.client.util.Window;
import net.minecraft.scoreboard.ScoreboardObjective;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Deplace le tableau des scores du jeu, sans le redessiner.
 *
 * Le jumeau 1.8.9. Meme raisonnement mot pour mot : le mod redessinait le
 * tableau pendant que le jeu dessinait le sien — deux tableaux superposes —
 * et l'annulation du premier essai a fait disparaitre avec le doublon les
 * couleurs du serveur, ses icones, le fond et l'alignement. On laisse donc
 * le jeu dessiner SON tableau, entier, et on se contente de le deplacer.
 *
 * Une seule difference, et elle est d'epoque : la 1.8.9 n'a pas de matrice
 * portee par un contexte de dessin. La pile est celle d'OpenGL, atteinte par
 * GlStateManager — que cet arbre emploie deja pour les chapeaux. Le geste
 * reste le meme : empiler, translater, dessiner, depiler.
 *
 * `@At("RETURN")` couvre chaque sortie normale, retours anticipes compris —
 * mais pas le cas ou l'on n'atteint jamais ces RETURN : un autre mixin qui
 * annule la methode, ou une exception pendant le dessin. D'ou le rattrapage
 * a l'entree, qui depile ce qui reste de l'image precedente et borne la
 * casse a une seule image.
 *
 * `require = 0` : une cible manquee rend un tableau qu'on ne peut plus
 * bouger, pas un client qui refuse de demarrer.
 */
@Mixin(InGameHud.class)
public class TableauScoresMixin {

    /** Empile-t-on une matrice pour cette image ? Lue au RETURN pour savoir
        s'il faut la depiler — sans quoi une image ou l'ecart devient nul
        entre les deux injections depilerait une matrice qui n'est pas a
        nous, et deformerait tout le reste du HUD. */
    private boolean evergreen$matriceEmpilee;

    @Inject(method = "renderScoreboardObjective(Lnet/minecraft/scoreboard/ScoreboardObjective;Lnet/minecraft/client/util/Window;)V",
            at = @At("HEAD"), require = 0)
    private void evergreen$deplacerAvant(ScoreboardObjective objectif,
                                         Window fenetre,
                                         CallbackInfo ci) {
        /* Une matrice restee de l'image precedente se depile ICI.
         *
         * Le depilage de la fin n'est pas garanti : un autre mixin qui
         * ANNULE cette methode rend la main a son propre point d'injection
         * sans jamais atteindre les RETURN auxquels notre depilage est
         * accroche, et une exception pendant le dessin fait de meme.
         *
         * Sans ce rattrapage, remettre le drapeau a faux abandonnait la
         * matrice orpheline : l'image suivante en empilait une de plus, et
         * la pile d'OpenGL — qui a un fond, contrairement a celle de la
         * 1.21 — finissait sur GL_STACK_OVERFLOW, tout le HUD ayant derive
         * entre-temps. */
        if (this.evergreen$matriceEmpilee) {
            this.evergreen$matriceEmpilee = false;
            try {
                GlStateManager.popMatrix();
            } catch (Throwable ignore) {
            }
        }

        try {
            int[] ecart = ScoreboardMod.ecart();
            final float k = ScoreboardMod.facteurTaille();
            if (ecart == null && k == 1.0f) return;
            GlStateManager.pushMatrix();
            this.evergreen$matriceEmpilee = true;
            if (ecart != null) {
                GlStateManager.translate((float) ecart[0], (float) ecart[1], 0.0f);
            }
            /* Taille (1.27) : mise a l'echelle autour du point ou le jeu
               ancre le tableau — le bord droit, a mi-hauteur. */
            if (k != 1.0f) {
                final float px = fenetre.getWidth();
                final float py = fenetre.getHeight() / 2.0f;
                GlStateManager.translate(px, py, 0.0f);
                GlStateManager.scale(k, k, 1.0f);
                GlStateManager.translate(-px, -py, 0.0f);
            }
        } catch (Throwable ignore) {
            /* Le tableau reste ou le jeu le met. */
            this.evergreen$matriceEmpilee = false;
        }
    }

    @Inject(method = "renderScoreboardObjective(Lnet/minecraft/scoreboard/ScoreboardObjective;Lnet/minecraft/client/util/Window;)V",
            at = @At("RETURN"), require = 0)
    private void evergreen$restaurerApres(ScoreboardObjective objectif,
                                          Window fenetre,
                                          CallbackInfo ci) {
        if (!this.evergreen$matriceEmpilee) return;
        this.evergreen$matriceEmpilee = false;
        try {
            GlStateManager.popMatrix();
        } catch (Throwable ignore) {
        }
    }
}
