package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.TabEditorMod;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.hud.PlayerListHud;
import net.minecraft.scoreboard.Scoreboard;
import net.minecraft.scoreboard.ScoreboardObjective;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.ModifyVariable;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Liste des joueurs (Tab) reduite autour de son centre haut : en 1.21 elle debordait de l'ecran
 * (colonnes coupees, texte qui se chevauche) avec une grande echelle d'interface.
 */
@Mixin(PlayerListHud.class)
public class TabTailleMixin {

    private boolean evergreen$empilee;

    /**
     * Le jeu borne la largeur des colonnes a (largeur de l'ecran - 50) : une liste
     * reduite gardait cette borne en pixels reels et rognait les pseudos longs
     * (grades de serveur). On annonce donc une largeur agrandie de 1/k : une fois
     * la liste reduite de k, elle occupe la meme place mais les colonnes sont
     * assez larges pour les noms entiers.
     */
    @ModifyVariable(method = "render(Lnet/minecraft/client/gui/DrawContext;ILnet/minecraft/scoreboard/Scoreboard;Lnet/minecraft/scoreboard/ScoreboardObjective;)V", at = @At("HEAD"), argsOnly = true, ordinal = 0, require = 0)
    private int evergreen$largeurVirtuelle(int largeur) {
        try {
            final float k = TabEditorMod.facteurTaille();
            if (k >= 0.999f) return largeur;
            return Math.round(largeur / k);
        } catch (Throwable ignore) {
            return largeur;
        }
    }

    @Inject(method = "render(Lnet/minecraft/client/gui/DrawContext;ILnet/minecraft/scoreboard/Scoreboard;Lnet/minecraft/scoreboard/ScoreboardObjective;)V",
            at = @At("HEAD"), require = 0)
    private void evergreen$avant(DrawContext context, int largeur, Scoreboard tableau,
                                 ScoreboardObjective objectif, CallbackInfo ci) {
        if (this.evergreen$empilee) {
            this.evergreen$empilee = false;
            try { context.getMatrices().popMatrix(); } catch (Throwable ignore) { }
        }
        try {
            final float k = TabEditorMod.facteurTaille();
            if (k >= 0.999f) return;
            context.getMatrices().pushMatrix();
            this.evergreen$empilee = true;
            /* Echelle depuis le coin haut gauche : la largeur annoncee au jeu est
               largeur / k, donc le centre de la liste retombe au centre de l'ecran. */
            context.getMatrices().translate(0.0f, 10.0f * (1.0f - k));
            context.getMatrices().scale(k, k);
        } catch (Throwable ignore) {
            this.evergreen$empilee = false;
        }
    }

    @Inject(method = "render(Lnet/minecraft/client/gui/DrawContext;ILnet/minecraft/scoreboard/Scoreboard;Lnet/minecraft/scoreboard/ScoreboardObjective;)V",
            at = @At("RETURN"), require = 0)
    private void evergreen$apres(DrawContext context, int largeur, Scoreboard tableau,
                                 ScoreboardObjective objectif, CallbackInfo ci) {
        if (!this.evergreen$empilee) return;
        this.evergreen$empilee = false;
        try { context.getMatrices().popMatrix(); } catch (Throwable ignore) { }
    }
}
