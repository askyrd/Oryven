package fr.evergreen.mods.mixin;

import fr.evergreen.mods.ModManager;
import net.minecraft.client.gui.hud.InGameHud;
import net.minecraft.client.util.Window;
import net.minecraft.scoreboard.ScoreboardObjective;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Un seul tableau des scores a l'ecran, pas deux.
 *
 * Le jumeau 1.8.9 de TableauScoresMixin, et il repare le MEME defaut : le
 * mod lit le tableau du serveur et le dessine a la position choisie, pendant
 * que le jeu continue de dessiner le sien a sa place fixe. Deux tableaux
 * superposes, des lignes illisibles des que les positions se rapprochent.
 *
 * Le defaut a ete VU sur la 1.21 — une capture en jeu, la colonne de droite
 * doublee. Celui-ci n'a jamais ete rapporte : cet arbre est simplement
 * construit pareil, et la meme cause y produit la meme chose. Le corriger
 * seulement la ou on l'a vu aurait laisse le second derriere.
 *
 * Seul le nom de la methode change : la 1.8.9 dit
 * `renderScoreboardObjective(ScoreboardObjective, Window)` la ou la 1.21 dit
 * `renderScoreboardSidebar(DrawContext, RenderTickCounter)`. Ici l'objectif
 * est deja choisi par l'appelant et passe en argument — il n'y a donc qu'une
 * seule methode a viser.
 *
 * `require = 0` : une cible manquee redonne deux tableaux, pas un client qui
 * refuse de demarrer.
 */
@Mixin(InGameHud.class)
public class TableauScoresMixin {

    @Inject(method = "renderScoreboardObjective(Lnet/minecraft/scoreboard/ScoreboardObjective;Lnet/minecraft/client/util/Window;)V",
            at = @At("HEAD"), cancellable = true, require = 0)
    private void evergreen$unSeulTableau(ScoreboardObjective objectif,
                                         Window fenetre,
                                         CallbackInfo ci) {
        try {
            if (ModManager.isModEnabled("scoreboard")) ci.cancel();
        } catch (Throwable ignore) {
            /* Le mod n'a pas pu repondre : on laisse le jeu dessiner. Un
               tableau vanilla vaut mieux qu'aucun tableau. */
        }
    }
}
