package fr.evergreen.mods.mixin;

import fr.evergreen.mods.CapeTexture;
import fr.evergreen.mods.CosmeticTexture;
import fr.evergreen.mods.EverGreenPresence;
import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.ModManager;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.network.AbstractClientPlayerEntity;
import net.minecraft.entity.player.SkinTextures;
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

    /* La methode s'appelle getSkin() en 1.21.11, pas getSkinTextures().
     *
     * Le nom a survecu ailleurs — PlayerListEntry.getSkinTextures() existe
     * toujours — ce qui rend l'erreur facile a ne pas voir : on cherche le
     * nom, on le trouve, mais pas sur la classe qu'on vise.
     *
     * Et rien ne l'aurait signale a la compilation : la cible d'un @Inject
     * est une CHAINE, resolue au chargement du jeu. Avec le `defaultRequire:
     * 1` de evergreen.mixins.json, une cible introuvable ne degrade pas le
     * mod : elle fait planter Minecraft au demarrage. C'est voulu — un mixin
     * silencieusement inerte serait pire — mais cela veut dire que cette
     * chaine doit etre verifiee contre le jar mappe, pas supposee. */
    @Inject(method = "getSkin", at = @At("RETURN"), cancellable = true)
    private void evergreen$applyCape(CallbackInfoReturnable<SkinTextures> cir) {
        try {
            if (!ModManager.isModEnabled("cosmeticcape")) return;

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.player == null) return;

            final Identifier cape;

            if ((Object) this == client.player) {
                /* La NOTRE : lue sur le disque, sans reseau. Sa propre cape ne
                   doit pas attendre un aller-retour pour apparaitre. */
                if (!CosmeticState.has("cape")) return;
                cape = CapeTexture.get();

            } else {
                /* Celle des AUTRES, qui n'etait pas rendue du tout.
                 *
                 * Le commentaire qui occupait ces lignes disait : « Soi-meme
                 * uniquement. Sans ce test, tous les joueurs visibles
                 * porteraient la meme cape, ce qui serait a la fois faux et
                 * deroutant. » Le constat etait exact — avec `CapeTexture.get()`
                 * pour tout le monde, chacun aurait porte la NOTRE. Mais la
                 * conclusion a tenu trop longtemps : il manquait seulement la
                 * traduction d'un identifiant en texture, que l'arbre 1.8.9
                 * fait depuis toujours.
                 *
                 * Le reglage decide. La sienne reste visible dans tous les
                 * cas : l'eteindre entierement, c'est eteindre le mod. */
                if (!ModManager.option("cosmeticcape", "autres", "1").equals("1")) return;

                final AbstractClientPlayerEntity autre =
                    (AbstractClientPlayerEntity) (Object) this;

                /* L'UUID vient de l'ENTITE, et non d'un instantane de rendu :
                   ce mixin vise `AbstractClientPlayerEntity`, qui le porte
                   directement. Le detour par PorteurUuid, que chapeau et ailes
                   empruntent, ne sert qu'a ceux qui n'ont que l'etat. */
                final String id = EverGreenPresence.wornBy(autre.getUuid(), "cape");
                if (id == null) return;   // pas des notres, ou rien d'equipe

                /* Le catalogue tranche : un identifiant inconnu ne donne rien,
                   et aucun chemin n'est construit a partir du reseau. */
                cape = CosmeticTexture.dePiece(id);
            }

            if (cape == null) return;

            SkinTextures original = cir.getReturnValue();
            if (original == null) return;

            /* On ne remplace que la cape. Reconstruire l'enregistrement en
               conservant la peau, le modele et l'elytre evite de perdre le
               reste de l'apparence du joueur.

               SkinTextures a change de forme en 1.21.11, et pas seulement de
               noms :

                 - texture()/capeTexture()/elytraTexture() sont devenus
                   body()/cape()/elytra() ;
                 - ces trois-la ne sont plus des Identifier mais des
                   AssetInfo.TextureAsset, qui portent l'identifiant ET le
                   chemin de la texture ;
                 - textureUrl() a DISPARU : l'adresse d'origine de la peau
                   n'est plus transportee ici. Rien a remplacer, donc — un
                   champ de moins a l'enregistrement.

               Notre cape vient du disque et n'a pas d'entree dans un
               catalogue d'assets : on l'enveloppe donc dans un
               TextureAssetInfo construit directement sur son identifiant. */
            cir.setReturnValue(new SkinTextures(
                original.body(),
                /* DEUX arguments, et c'est le point qui a coute une cape noire.
                 *
                 * Le constructeur a un seul argument ne garde pas le chemin
                 * tel quel : il le derive, par `id.withPath(...)`, selon la
                 * convention des ressources du jeu. Notre
                 * « evergreen:textures/cape.png » devenait donc un chemin qui
                 * n'existe nulle part, et Minecraft dessine une texture
                 * manquante en noir — pas d'erreur, pas de message, une cape
                 * noire.
                 *
                 * La forme a deux arguments prend l'identifiant ET le chemin
                 * sans rien transformer. Les deux sont le notre, parce que
                 * c'est nous qui avons enregistre cette texture. */
                new net.minecraft.util.AssetInfo.TextureAssetInfo(cape, cape),
                original.elytra(),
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
