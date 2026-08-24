package fr.evergreen.mods;

import fr.evergreen.mods.compat.Log;
import net.fabricmc.api.ClientModInitializer;

/**
 * Point d'entree client — 1.8.9.
 *
 * Rendu et battement passent tous deux par HudRenderMixin (queue de
 * InGameHud.render(F)) — voir sa documentation. Aucun module fabric-api
 * n'est employe : ceux qui portaient ces evenements en 1.21
 * (fabric-rendering-hud-api-v1, fabric-events-lifecycle-v0) n'ont pas de
 * republication utilisable pour cette version.
 *
 * Tooltip, badge de presence et menu de titre restent hors de cette passe :
 * voir le commentaire de ModManager.registerAll() pour le detail.
 */
public class EverGreenModsEntrypoint implements ClientModInitializer {

    public static final Log LOGGER = Log.getLogger("evergreen-mods");

    @Override
    public void onInitializeClient() {
        LOGGER.info("EverGreen Mods — demarrage");

        ModManager.loadConfig();

        // registerAll declare aussi les raccourcis de chaque mod, via
        // HudMod.registerKeys(). Fabric exige que cela se produise pendant
        // l'initialisation : plus tard, les touches sont ignorees en silence.
        ModManager.registerAll();

        LOGGER.info("EverGreen Mods — " + HudRenderer.count() + " mods actifs");
    }
}
