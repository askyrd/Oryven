package fr.evergreen.mods;

import fr.evergreen.mods.mods.ItemTooltipMod;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.item.v1.ItemTooltipCallback;
import net.fabricmc.fabric.api.client.rendering.v1.HudRenderCallback;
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
        LOGGER.info("EverGreen Mods — demarrage");

        ModManager.loadConfig();

        // Les cosmetiques sont lus une fois au demarrage : le fichier est
        // ecrit par le launcher juste avant le lancement, il ne changera
        // pas pendant la partie.
        CosmeticState.load();

        // registerAll declare aussi les raccourcis de chaque mod, via
        // HudMod.registerKeys(). Fabric exige que cela se produise pendant
        // l'initialisation : plus tard, les touches sont ignorees en silence.
        ModManager.registerAll();

        HudRenderCallback.EVENT.register(HudRenderer::renderHud);
        ClientTickEvents.END_CLIENT_TICK.register(client -> HudRenderer.tickHud());

        if (ModManager.isModEnabled("tooltip")) {
            ItemTooltipCallback.EVENT.register(ItemTooltipMod::appendLines);
        }

        if (ModManager.isModEnabled("tabbadge")) {
            // Le canal d'abord : un serveur equipe du plugin alimentera le
            // client sans qu'il ait a interroger l'API.
            EverGreenNetworking.register();
            EverGreenPresence.start(ModManager.apiEndpoint());
        }

        if (ModManager.isModEnabled("titlescreen")) {
            // Remplacement complet du menu, sans mixin. L'ancien habillage
            // (EverGreenTitleScreen) se contentait de repositionner les
            // boutons vanilla ; il est remplace par un ecran maison.
            fr.evergreen.mods.screen.TitleScreenSwapper.register();
        }

        LOGGER.info("EverGreen Mods — {} mods actifs", HudRenderer.count());
    }
}
