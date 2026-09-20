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
 * Voir le commentaire de ModManager.registerAll() pour le detail mod par
 * mod, y compris les deux seuls qui restent hors de portee (hitdelay,
 * bossbar — des fonctionnalites absentes du jeu avant la 1.9, pas des
 * portages incomplets).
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

        /* Les positions posees en jeu, une fois les mods construits. */
        ModManager.appliquerPositions();

        // Badge de presence (tabbadge) : hors fil principal, voir
        // EverGreenPresence. Sans adresse d'API configuree, start() ne fait
        // rien.
        EverGreenPresence.start(ModManager.apiEndpoint());

        LOGGER.info("EverGreen Mods — " + HudRenderer.count() + " mods actifs");
    }
}
