package fr.evergreen.mods.mixin;

import fr.evergreen.mods.screen.EverGreenScreen;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.GameMenuScreen;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.widget.ButtonWidget;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * « EverGreen Mods » dans le menu Echap.
 *
 * ------------------------------------------------------------------------
 * Pourquoi c'etait refuse, et pourquoi ca ne l'est plus
 * ------------------------------------------------------------------------
 *
 * RaccourciReglages explique en tete pourquoi ce projet avait ecarte cette
 * voie : « un mixin qui rate sa cible n'empeche pas le mod de marcher, il
 * empeche MINECRAFT de demarrer ». C'etait exact tant que tous les mixins
 * heritaient du `defaultRequire: 1` de la configuration.
 *
 * Ce n'est plus la pratique de ce depot. EtiquetteMixin, TableauScoresMixin,
 * ScoreboardGuardMixin et d'autres posent `require = 0` precisement pour
 * obtenir ce que l'objection reclamait : une fonction absente plutot qu'un
 * jeu qui ne se lance pas. L'objection tombe donc avec la meme phrase qui la
 * portait — il suffit de ne pas exiger la cible.
 *
 * La touche de RaccourciReglages reste : elle est plus rapide, et elle
 * fonctionne meme si cette injection-ci manque sa cible un jour.
 *
 * ------------------------------------------------------------------------
 * Un identifiant de bouton qu'aucun autre n'emploie
 * ------------------------------------------------------------------------
 *
 * Les boutons de cet ecran se reconnaissent par un entier, et vanilla en
 * utilise de petits — 1, 4, 5, 7. On prend un nombre franchement hors de
 * cette plage : deux boutons au meme identifiant, et cliquer sur l'un
 * declencherait l'autre.
 */
@Mixin(GameMenuScreen.class)
public abstract class MenuPauseMixin extends Screen {

    /** Hors de portee des identifiants de vanilla, et des mods courants. */
    private static final int ID_EVERGREEN = 94231;

    @Inject(method = "init", at = @At("TAIL"), require = 0)
    private void evergreen$ajouterBouton(CallbackInfo ci) {
        try {
            /* Sous le dernier bouton de vanilla, centre comme les autres.
               La largeur est celle des deux boutons etroits mis bout a bout,
               pour que la colonne reste droite. */
            this.buttons.add(new ButtonWidget(
                ID_EVERGREEN,
                this.width / 2 - 100,
                this.height / 4 + 120 + 12,
                200, 20,
                "EverGreen Mods"));
        } catch (Throwable ignore) {
            /* Pas de bouton, et c'est tout : la touche de RaccourciReglages
               ouvre le meme ecran. */
        }
    }

    @Inject(method = "buttonClicked", at = @At("HEAD"), require = 0)
    private void evergreen$ouvrir(ButtonWidget bouton, CallbackInfo ci) {
        try {
            if (bouton == null || bouton.id != ID_EVERGREEN) return;

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null) return;

            /* On passe par l'ecran d'accueil EverGreen plutot que d'ouvrir
               directement la liste des mods : c'est de la qu'on atteint
               aussi les cosmetiques, les amis et la disposition du HUD, et
               le joueur n'a pas a retenir quel bouton mene ou. */
            client.setScreen(new EverGreenScreen((Screen) (Object) this));
        } catch (Throwable ignore) {
            /* Un ecran qui refuse de s'ouvrir ne doit pas emporter le menu
               de pause : le joueur doit pouvoir se deconnecter. */
        }
    }
}
