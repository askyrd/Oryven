package fr.evergreen.mods.mixin;

import fr.evergreen.mods.CapeTexture;
import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.ModManager;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.network.AbstractClientPlayerEntity;
import net.minecraft.client.util.SkinTextures;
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
 * Le mixin est donc ecrit pour que son echec soit le moins couteux
 * possible :
 *
 *   - la cible est `getSkinTextures`, un accesseur simple qui renvoie une
 *     valeur, plutot qu'une methode de rendu ou une injection en plein
 *     corps ;
 *   - toute exception est capturee et la valeur d'origine renvoyee, si bien
 *     qu'une erreur de logique donne un joueur sans cape, pas un plantage ;
 *   - le corps ne fait aucun travail lourd : la texture est preparee
 *     ailleurs et memorisee.
 *
 * Ce qui reste hors de portee : si la signature de `getSkinTextures` a
 * change, le mixin ne s'applique pas et **le jeu refuse de demarrer**. C'est
 * la seule partie du projet ou ce risque subsiste, et elle est reduite a un
 * fichier de quelques lignes.
 *
 * ------------------------------------------------------------------------
 * Le joueur local uniquement
 * ------------------------------------------------------------------------
 *
 * La cape n'est appliquee qu'a soi. Les autres joueurs gardent la leur,
 * meme s'ils utilisent EverGreen : le client ne sait pas ce qu'ils ont
 * equipe, et rien ne le lui transmet.
 */
@Mixin(AbstractClientPlayerEntity.class)
public abstract class PlayerCapeMixin {

    @Inject(method = "getSkinTextures", at = @At("RETURN"), cancellable = true)
    private void evergreen$applyCape(CallbackInfoReturnable<SkinTextures> cir) {
        try {
            if (!ModManager.isModEnabled("cosmeticcape")) return;
            if (!CosmeticState.has("cape")) return;

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.player == null) return;

            // Soi-meme uniquement. Sans ce test, tous les joueurs visibles
            // porteraient la meme cape, ce qui serait a la fois faux et
            // deroutant.
            if ((Object) this != client.player) return;

            Identifier cape = CapeTexture.get();
            if (cape == null) return;

            SkinTextures original = cir.getReturnValue();
            if (original == null) return;

            // On ne remplace que la cape. Reconstruire l'enregistrement en
            // conservant la peau, le modele et l'elytre evite de perdre le
            // reste de l'apparence du joueur.
            cir.setReturnValue(new SkinTextures(
                original.texture(),
                original.textureUrl(),
                cape,
                original.elytraTexture(),
                original.model(),
                original.secure()));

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
