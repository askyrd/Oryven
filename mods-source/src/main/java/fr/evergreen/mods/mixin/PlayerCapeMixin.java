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

    /* getSkinId(), et non getCapeId() : les deux noms sont INVERSES dans le
     * mapping yarn de LegacyFabric 1.8.9.
     *
     * C'est le piege qui a rendu la cape invisible pendant tout le portage.
     * Le nom « getCapeId » etait la cible evidente, le refmap la resolvait
     * sans se plaindre, et le mixin s'appliquait — sur la mauvaise methode.
     *
     * Ce que dit le bytecode du jar mappe (javap sur minecraft-merged-1.8.9,
     * yarn build.604) :
     *
     *   getCapeId()  -> PlayerListEntry.getSkinTexture()     le SKIN
     *   getSkinId()  -> PlayerListEntry.getElytraTexture()   la CAPE
     *
     * « getElytraTexture » n'a rien d'une elytre : elles n'existent pas en
     * 1.8.9, et c'est le champ de la cape que ce nom recouvre. La preuve
     * tient en une ligne de CapeFeatureRenderer.render(), qui appelle
     * getSkinId() deux fois — une fois pour tester la nullite, une fois pour
     * lier la texture — et n'appelle jamais getCapeId().
     *
     * tests/mixin-cible-cape.test.js relit ce bytecode et refuse que la
     * cible du mixin s'ecarte de celle du renderer. Sans ce garde, le nom le
     * plus naturel reste le mauvais, et personne ne le verra : une cible
     * manquee avec require = 0 ne dit rien, et une cible ATTEINTE sur la
     * mauvaise methode ne dit rien non plus. */
    @Inject(method = "getSkinId", at = @At("RETURN"), cancellable = true, require = 0)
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
