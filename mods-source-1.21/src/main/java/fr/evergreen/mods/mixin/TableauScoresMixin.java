package fr.evergreen.mods.mixin;

import fr.evergreen.mods.ModManager;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.hud.InGameHud;
import net.minecraft.client.render.RenderTickCounter;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Un seul tableau des scores a l'ecran, pas deux.
 *
 * ------------------------------------------------------------------------
 * Le symptome
 * ------------------------------------------------------------------------
 *
 * Sur une capture en jeu, la colonne de droite etait illisible : « ARGENT »
 * chevauchait « CRISTAUX », « TOKENS » chevauchait « /WARP », chaque ligne
 * doublee et decalee de quelques pixels. Pas un defaut de police ni de
 * mise a l'echelle — DEUX tableaux dessines l'un sur l'autre.
 *
 * ------------------------------------------------------------------------
 * La cause
 * ------------------------------------------------------------------------
 *
 * ScoreboardMod lit le vrai tableau du serveur et le dessine a la position
 * choisie dans le tableau de bord. C'est ce qu'on lui demande. Mais le jeu
 * dessine DEJA ce meme tableau, a sa place fixe, dans InGameHud.render —
 * et rien n'a jamais dit au jeu d'arreter.
 *
 * Le mod n'ajoutait donc pas un affichage : il en ajoutait un SECOND. Tant
 * que sa position par defaut tombait loin du bord droit, les deux ne se
 * touchaient pas et le defaut passait pour un choix. Des qu'on rapproche le
 * mod de l'endroit ou vanilla ecrit — c'est-a-dire des qu'on se sert du
 * tableau de bord pour le placer la ou on le veut — les deux se marchent
 * dessus.
 *
 * Aucun des deux arbres n'avait ce garde-fou. La 1.8.9 porte le meme defaut
 * depuis aussi longtemps ; seule la 1.21 a ete vue de pres.
 *
 * ------------------------------------------------------------------------
 * Pourquoi annuler plutot que deplacer
 * ------------------------------------------------------------------------
 *
 * Deplacer le dessin de vanilla demanderait de reecrire sa mise en page —
 * fond, alignement a droite, format des nombres. Annuler laisse au mod la
 * seule responsabilite de l'affichage quand il est allume, et rend au jeu
 * la sienne quand il est eteint. Un etat, un seul dessinateur.
 *
 * La cible est la surcharge a DEUX arguments, celle qu'appelle `render` :
 * elle choisit l'objectif puis delegue a l'autre. L'annuler ici supprime
 * l'ensemble, sans avoir a viser la seconde.
 *
 * `require = 0` : si la cible venait a manquer, le pire est de revoir deux
 * tableaux. Empecher le jeu de demarrer pour autant serait hors de
 * proportion.
 */
@Mixin(InGameHud.class)
public class TableauScoresMixin {

    @Inject(method = "renderScoreboardSidebar(Lnet/minecraft/client/gui/DrawContext;Lnet/minecraft/client/render/RenderTickCounter;)V",
            at = @At("HEAD"), cancellable = true, require = 0)
    private void evergreen$unSeulTableau(DrawContext context,
                                         RenderTickCounter tickCounter,
                                         CallbackInfo ci) {
        try {
            if (ModManager.isModEnabled("scoreboard")) ci.cancel();
        } catch (Throwable ignore) {
            /* Le mod n'a pas pu repondre : on laisse le jeu dessiner. Un
               tableau vanilla vaut mieux qu'aucun tableau. */
        }
    }
}
