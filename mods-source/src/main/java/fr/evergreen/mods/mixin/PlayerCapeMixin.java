package fr.evergreen.mods.mixin;

import fr.evergreen.mods.CapeTexture;
import fr.evergreen.mods.CosmeticLibrary;
import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.EverGreenPresence;
import fr.evergreen.mods.ModManager;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.network.AbstractClientPlayerEntity;
import net.minecraft.util.Identifier;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Applique la cape EverGreen au joueur local.
 *
 * ------------------------------------------------------------------------
 * Pourquoi un mixin ici, alors qu'on les evite ailleurs
 * ------------------------------------------------------------------------
 *
 * Le projet ecarte les mixins des qu'un evenement de l'API Fabric existe :
 * un mixin rate empeche Minecraft de demarrer. Pour la cape, aucun
 * evenement n'existe — la texture est lue directement dans le rendu de
 * l'entite. Il n'y a pas d'alternative.
 *
 * ------------------------------------------------------------------------
 * require = 0 : le fichier le plus incertain du portage
 * ------------------------------------------------------------------------
 *
 * La 1.21 interceptait getSkinTextures(), qui renvoie un objet SkinTextures
 * regroupant texture de peau, cape et elytre — une unification que Mojang a
 * introduite bien apres 1.8.9, ou la cape etait vraisemblablement geree
 * comme un simple Identifier separe. Reprendre tel quel le mixin 1.21
 * aurait donc de bonnes chances d'etre non seulement une mauvaise
 * signature, mais un concept absent de cette version.
 *
 * Ce fichier vise donc getCapeTexture() — la meilleure hypothese pour la
 * forme la plus ancienne de cette fonction, pas une simple correction de
 * signature — et passe require = 0 : c'est le point du portage le moins
 * confirme de tous, et une cible manquee ne doit pas empecher Minecraft de
 * demarrer.
 *
 * ------------------------------------------------------------------------
 * Soi, et les autres
 * ------------------------------------------------------------------------
 *
 * Deux sources, parce qu'elles n'ont pas les memes proprietes.
 *
 * Pour SOI : CosmeticState et la texture « active.png » que le launcher
 * vient d'ecrire. C'est immediat et sans reseau — sa propre cape ne doit pas
 * attendre un aller-retour pour apparaitre.
 *
 * Pour LES AUTRES : le canal de presence, qui ne transmet que des
 * identifiants, et CosmeticLibrary qui les traduit en textures deja posees
 * sur le disque par le launcher. Un joueur qui n'utilise pas EverGreen, ou
 * dont la piece est inconnue du launcher, garde exactement sa cape d'origine.
 */
@Mixin(AbstractClientPlayerEntity.class)
public abstract class PlayerCapeMixin {

    /* Nom reel en 1.8.9 : getCapeId(), pas getCapeTexture() — confirme par
       javap sur le jar mappe, et par le refmap qui ne resolvait aucune cible
       tant que l'ancien nom etait vise (tests/mods-jar.test.js le verifie). */
    @Inject(method = "getCapeId", at = @At("RETURN"), cancellable = true, require = 0)
    private void evergreen$applyCape(CallbackInfoReturnable<Identifier> cir) {
        try {
            if (!ModManager.isModEnabled("cosmeticcape")) return;

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null) return;

            Identifier cape;

            if ((Object) this == client.player) {
                if (!CosmeticState.has("cape")) return;
                cape = CapeTexture.get();
            } else {
                /* getGameProfile().getId() plutot que getUuid() : c'est la
                   forme employee partout ailleurs dans le mod et confirmee par
                   un vrai build (EverGreenPresence, PlayerListHudMixin). */
                AbstractClientPlayerEntity autre = (AbstractClientPlayerEntity) (Object) this;
                if (autre.getGameProfile() == null) return;

                /* Le reglage du mod decide si l'on voit celle des AUTRES.
                   La sienne reste visible dans tous les cas : l'eteindre
                   entierement, c'est eteindre le mod. */
                if (!ModManager.option("cosmeticcape", "autres", "1").equals("1")) return;

                String id = EverGreenPresence.wornBy(autre.getGameProfile().getId(), "cape");
                if (id == null) return;   // pas des notres, ou rien d'equipe
                cape = CosmeticLibrary.texture(id);
            }

            if (cape == null) return;
            cir.setReturnValue(cape);

        } catch (Throwable t) {
            // Throwable et non Exception : une API absente leve
            // NoClassDefFoundError. Cette methode est appelee a chaque image
            // de rendu du joueur — une exception qui remonterait ici
            // interromprait l'affichage du personnage.
            //
            // Aucun journal : a soixante images par seconde, une seule
            // erreur remplirait le fichier de log en quelques secondes.
        }
    }
}
