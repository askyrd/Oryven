package fr.evergreen.mods.mixin;

import fr.evergreen.mods.screen.RaccourciReglages;
import fr.evergreen.mods.screen.TitleScreenSwapper;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.Screen;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.ModifyVariable;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Bascule le menu-titre meme avant qu'aucune partie ne soit rejointe.
 *
 * TitleScreenMod (un HudMod ordinaire) bat au rythme de HudRenderMixin, lui
 * injecte dans InGameHud.render(F) — qui ne rend jamais avant de rejoindre
 * un monde. Resultat : TitleScreenSwapper.onTick() ne tournait donc jamais
 * pendant que l'ecran a remplacer, TitleScreen, est justement affiche. Ce
 * mixin observe MinecraftClient.tick(), qui tourne des le lancement du jeu,
 * menu-titre compris — sans toucher a TitleScreen lui-meme, toujours pour la
 * meme raison qu'ailleurs dans ce projet : un mixin qui rate sa cible
 * empeche Minecraft de demarrer.
 */
@Mixin(MinecraftClient.class)
public class ClientTickMixin {

    @Inject(method = "tick()V", at = @At("HEAD"))
    private void evergreen$titleScreenTick(CallbackInfo ci) {
        TitleScreenSwapper.onTick();

        /* Meme battement, meme raison : le raccourci qui ouvre les reglages
           en pleine partie doit etre lu partout, y compris la ou aucun HUD
           ne rend. Le brancher ici evite un second mixin — donc un second
           risque de faire echouer le demarrage du jeu. */
        RaccourciReglages.onTick();
    }

    /**
     * Substitue notre menu au menu vanilla a l'instant ou le jeu le demande.
     *
     * Le battement ci-dessus rattrapait l'ecran APRES coup : jusqu'a
     * cinquante millisecondes et quelques images plus tard, d'ou le
     * clignotement du menu d'origine au demarrage et a chaque Echap. En
     * remplacant l'argument, l'ecran vanilla n'est jamais affiche du tout.
     *
     * Le battement reste en place : il rattrape les chemins qui ne passent
     * pas par ici, et ne fait rien quand notre ecran est deja en place.
     */
    @ModifyVariable(method = "setScreen(Lnet/minecraft/client/gui/screen/Screen;)V",
                    at = @At("HEAD"), argsOnly = true)
    private Screen evergreen$remplacerMenu(Screen demande) {
        return TitleScreenSwapper.remplacer(demande);
    }
}
