package fr.evergreen.mods;

import fr.evergreen.mods.mods.ItemTooltipMod;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.item.v1.ItemTooltipCallback;
import net.fabricmc.fabric.api.client.rendering.v1.HudRenderCallback;
import net.fabricmc.fabric.api.client.command.v2.ClientCommandManager;
import net.fabricmc.fabric.api.client.command.v2.ClientCommandRegistrationCallback;
import com.mojang.brigadier.arguments.StringArgumentType;
import net.fabricmc.fabric.api.client.rendering.v1.LivingEntityFeatureRendererRegistrationCallback;
import net.minecraft.entity.EntityType;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Point d'entree client.
 *
 * Le rendu et le battement passent par les evenements de l'API Fabric plutot
 * que par des mixins maison. Un mixin s'accroche a une signature precise de
 * Minecraft : au moindre changement de version, il cesse de s'appliquer et le
 * jeu refuse de demarrer. Les evenements de l'API, eux, sont maintenus par
 * Fabric d'une version a l'autre. On ne garde donc de mixins que la ou aucun
 * evenement n'existe : le champ de vision pour le zoom, et les clics souris.
 */
public class EverGreenModsEntrypoint implements ClientModInitializer {

    public static final Logger LOGGER = LoggerFactory.getLogger("evergreen-mods");

    @Override
    public void onInitializeClient() {
        LOGGER.info("Oryven Mods — demarrage");

        ModManager.loadConfig();

        // Les cosmetiques sont lus une fois au demarrage : le fichier est
        // ecrit par le launcher juste avant le lancement, il ne changera
        // pas pendant la partie.
        CosmeticState.load();

        /* Le coffre — ce que le joueur POSSEDE, et non seulement ce qu'il
           porte. Charge ici plutot qu'a la premiere ouverture de l'ecran :
           lire dix-huit kilo-octets pendant qu'un menu s'ouvre se voit, et
           l'ecran s'ouvre justement au moment ou l'on regarde. */
        CoffreEverGreen.load();

        // registerAll declare aussi les raccourcis de chaque mod, via
        // HudMod.registerKeys(). Fabric exige que cela se produise pendant
        // l'initialisation : plus tard, les touches sont ignorees en silence.
        ModManager.registerAll();

        /* Les positions posees en jeu, une fois les mods construits. */
        ModManager.appliquerPositions();

        /* Les cosmetiques modeles : chapeaux et ailes.
         *
         * Ils s'enregistrent comme des COUCHES du rendu de joueur, pas comme
         * un mixin. C'est la voie que Fabric expose, et la seule qui place le
         * dessin au bon moment du pipeline — un mixin qui dessinerait de son
         * cote court-circuiterait le tri des commandes de rendu, et les ailes
         * apparaitraient par-dessus ce qui est devant elles.
         *
         * La cape, elle, n'est pas ici : elle passe par getSkin() et non par
         * un modele — voir PlayerCapeMixin.
         *
         * Le filtre sur le type d'entite est indispensable : sans lui, on
         * poserait des ailes sur les zombies et les squelettes, qui partagent
         * le meme modele biped. */
        LivingEntityFeatureRendererRegistrationCallback.EVENT.register(
            (type, renderer, aide, ctx) -> {
                if (type != EntityType.PLAYER) return;
                try {
                    aide.register(new WingsFeature(
                        (net.minecraft.client.render.entity.feature.FeatureRendererContext) renderer));
                    aide.register(new HatFeature(
                        (net.minecraft.client.render.entity.feature.FeatureRendererContext) renderer));
                    /* Le compagnon en volume. Sans lui, cet arbre n avait que
                       l orbite de particules de CosmeticParticlesMod : les
                       quarante-huit animaux restaient un nuage. */
                    aide.register(new CompagnonFeature(
                        (net.minecraft.client.render.entity.feature.FeatureRendererContext) renderer));
                } catch (Throwable t) {
                    /* Un cosmetique qui refuse de s'enregistrer ne doit pas
                       empecher le jeu de demarrer : on perd le chapeau, pas
                       la partie. */
                    LOGGER.warn("Cosmetiques modeles non enregistres.", t);
                }
            });

        /* Les actions sur une capture d'ecran.
         *
         * Elles passent par des commandes CLIENT, jamais envoyees au serveur :
         * copier une image et supprimer un fichier sont des gestes locaux, et
         * les faire transiter par un serveur serait a la fois inutile et
         * indiscret.
         *
         * Le joueur ne les tape pas — il clique les boutons que ScreenshotMixin
         * ajoute au message du jeu. La commande est le CANAL, pas l'interface :
         * c'est le seul moyen qu'un clic dans le chat declenche du code. */
        ClientCommandRegistrationCallback.EVENT.register((dispatcher, acces) ->
            dispatcher.register(ClientCommandManager.literal("evergreen-capture")
                .then(ClientCommandManager.literal("copier")
                    .then(ClientCommandManager.argument("nom", StringArgumentType.greedyString())
                        .executes(ctx -> {
                            ctx.getSource().sendFeedback(net.minecraft.text.Text.literal(
                                CaptureEverGreen.copier(StringArgumentType.getString(ctx, "nom"))));
                            return 1;
                        })))
                .then(ClientCommandManager.literal("supprimer")
                    .then(ClientCommandManager.argument("nom", StringArgumentType.greedyString())
                        .executes(ctx -> {
                            ctx.getSource().sendFeedback(net.minecraft.text.Text.literal(
                                CaptureEverGreen.supprimer(StringArgumentType.getString(ctx, "nom"))));
                            return 1;
                        })))));

        HudRenderCallback.EVENT.register(HudRenderer::renderHud);

        /* La touche qui ouvre le menu EverGreen en pleine partie.
         *
         * La 1.8.9 avait deux chemins vers ses ecrans depuis le jeu — un
         * bouton dans le menu de pause et une touche — et la 1.21.11 n'en
         * avait aucun : ses ecrans existaient tous, mais on ne pouvait les
         * atteindre qu'en quittant d'abord sa partie.
         *
         * L'enregistrement doit se faire ICI, et pas au premier battement :
         * une touche declaree apres que le jeu a lu ses commandes
         * n'apparaitrait dans aucun reglage. */
        fr.evergreen.mods.screen.RaccourciReglages.enregistrer();

        ClientTickEvents.END_CLIENT_TICK.register(client -> {
            HudRenderer.tickHud();
            fr.evergreen.mods.screen.RaccourciReglages.onTick();
        });

        if (ModManager.isModEnabled("tooltip")) {
            ItemTooltipCallback.EVENT.register(ItemTooltipMod::appendLines);
        }

        /* La presence ne depend plus d'aucun mod. Elle etait suspendue a
           « tabbadge », toujours actif ; ce mod a ete retire en 1.27 (le
           badge ne s'affiche plus), mais la presence porte aussi les
           cosmetiques des autres joueurs et les emotes partagees. Comme en
           1.8.9, elle demarre donc sans condition. */
        // Le canal d'abord : un serveur equipe du plugin alimentera le
        // client sans qu'il ait a interroger l'API.
        EverGreenNetworking.register();
        /* Le canal des emotes, declare au meme endroit et avec le meme
           contrat : un echec le prive de partage, rien de plus. */
        EmoteReseau.enregistrer();
        EverGreenPresence.start(ModManager.apiEndpoint());

        if (ModManager.isModEnabled("titlescreen")) {
            // Remplacement complet du menu, sans mixin. L'ancien habillage
            // (EverGreenTitleScreen) se contentait de repositionner les
            // boutons vanilla ; il est remplace par un ecran maison.
            fr.evergreen.mods.screen.TitleScreenSwapper.register();
        }

        LOGGER.info("Oryven Mods — {} mods actifs", HudRenderer.count());
    }
}
