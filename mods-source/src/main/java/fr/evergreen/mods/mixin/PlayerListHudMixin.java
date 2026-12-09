package fr.evergreen.mods.mixin;

import fr.evergreen.mods.EverGreenPresence;
import fr.evergreen.mods.ModManager;
import net.minecraft.client.gui.hud.PlayerListHud;
import net.minecraft.client.network.PlayerListEntry;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

import java.util.UUID;

/**
 * Ajoute le repere EverGreen devant le pseudo, dans la liste des joueurs.
 *
 * Le repere est prefixe au TEXTE du nom, et non dessine par-dessus la liste.
 * Ce choix evite tout calcul de coordonnees : la liste des joueurs change de
 * largeur selon le nombre de connectes, la presence de tetes, de latence ou
 * d'un en-tete de serveur. Une icone positionnee en pixels finirait par
 * chevaucher quelque chose sur au moins une de ces dispositions, alors qu'un
 * caractere prefixe suit la mise en page quoi qu'il arrive.
 *
 * Seuls les joueurs annonces a l'API portent le repere. Les autres voient
 * une liste strictement inchangee.
 *
 * ------------------------------------------------------------------------
 * require = 0 : cible non confirmee
 * ------------------------------------------------------------------------
 *
 * PlayerListHud.getPlayerName(PlayerListEntry) et sa signature ne sont pas
 * confirmees en 1.8.9 depuis cet environnement. Si le nom ou la forme reelle
 * differe, require = 0 desactive silencieusement ce mixin plutot que
 * d'empecher tout le mod de se charger.
 */
@Mixin(PlayerListHud.class)
public class PlayerListHudMixin {

    /** Losange plein. Present dans la police par defaut de Minecraft. */
    /* Vert, comme le promet le catalogue (« losange vert ») et comme la 1.21 :
       §a pour le losange, §r pour rendre au nom ses propres couleurs. */
    private static final String MARK = "\u00a7a\u2756 \u00a7r";

    @Inject(method = "getPlayerName", at = @At("RETURN"), cancellable = true, require = 0)
    private void evergreen$mark(PlayerListEntry entry, CallbackInfoReturnable<String> cir) {
        if (!ModManager.isModEnabled("tabbadge")) return;

        try {
            if (entry == null || entry.getProfile() == null) return;

            UUID id = entry.getProfile().getId();
            if (!EverGreenPresence.isBadged(id)) return;

            /* getPlayerName rend une String en 1.8.9 (method_9523, relevee
               dans les mappings), pas un Text : declare en Text, ce mixin ne
               s'appliquait a rien, en silence a cause de require = 0. */
            String original = cir.getReturnValue();
            if (original == null) return;

            cir.setReturnValue(MARK + original);

        } catch (Throwable t) {
            // Cette methode est appelee pour chaque joueur, a chaque image.
            // Une exception qui remonterait ici casserait l'affichage de la
            // liste entiere ; on prefere un badge manquant.
        }
    }
}
