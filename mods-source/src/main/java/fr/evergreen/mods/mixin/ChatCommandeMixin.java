package fr.evergreen.mods.mixin;

import fr.evergreen.mods.CaptureEverGreen;
import net.minecraft.client.MinecraftClient;
import net.minecraft.entity.player.ClientPlayerEntity;
import net.minecraft.text.LiteralText;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Retient les lignes EverGreen avant qu'elles ne partent au serveur.
 *
 * ------------------------------------------------------------------------
 * Pourquoi passer par le chat
 * ------------------------------------------------------------------------
 *
 * La 1.21 accroche ses actions de capture a des commandes client, par
 * ClientCommandRegistrationCallback. LegacyFabric n'a pas cette API — c'est
 * la SEULE raison pour laquelle « screenshot » figurait dans INDISPONIBLES
 * en 1.8.9.
 *
 * Or un ClickEvent RUN_COMMAND ne fait rien de plus que faire taper une
 * ligne au joueur. On pose donc une ligne reconnaissable, et on l'intercepte
 * ici, a la sortie. Le serveur ne voit jamais rien : ni la commande, ni un
 * message rate.
 *
 * ------------------------------------------------------------------------
 * Le prefixe doit etre improbable, et il l'est
 * ------------------------------------------------------------------------
 *
 * Une ligne qu'un joueur pourrait taper par accident serait avalee en
 * silence, et il chercherait longtemps pourquoi son message n'arrive pas.
 * « /evergreen-capture » n'est pas une chose qu'on ecrit sans le vouloir.
 *
 * Et on n'intercepte QUE ce prefixe : tout le reste — les vraies commandes
 * du serveur, les messages — passe sans etre lu ni retarde.
 *
 * `require = 0` : si la cible venait a manquer, les trois boutons ne
 * repondent plus et la ligne part au serveur, qui repondra qu'il ne connait
 * pas la commande. Desagreable ; un client qui refuse de demarrer le serait
 * davantage.
 */
@Mixin(ClientPlayerEntity.class)
public class ChatCommandeMixin {

    @Inject(method = "sendChatMessage", at = @At("HEAD"), cancellable = true, require = 0)
    private void evergreen$interceptions(String ligne, CallbackInfo ci) {
        try {
            if (ligne == null || !ligne.startsWith(CaptureEverGreen.PREFIXE)) return;

            /* Des ici, la ligne est a nous : elle ne partira pas, quoi qu'il
               arrive ensuite. L'annuler AVANT de travailler evite qu'une
               erreur de notre cote l'envoie au serveur par accident. */
            ci.cancel();

            String reste = ligne.substring(CaptureEverGreen.PREFIXE.length()).trim();
            int espace = reste.indexOf(' ');
            if (espace <= 0) return;

            String verbe = reste.substring(0, espace);
            String nom = reste.substring(espace + 1);

            String reponse;
            if ("copier".equals(verbe)) {
                reponse = CaptureEverGreen.copier(nom);
            } else if ("supprimer".equals(verbe)) {
                reponse = CaptureEverGreen.supprimer(nom);
            } else {
                return;
            }

            MinecraftClient client = MinecraftClient.getInstance();
            if (client != null && client.inGameHud != null) {
                client.inGameHud.getChatHud().addMessage(new LiteralText(reponse));
            }

        } catch (Throwable ignore) {
            /* Throwable et non Exception : une API absente leve
               NoClassDefFoundError, et elle remonterait dans l'envoi du
               chat — c'est-a-dire a chaque message tape. */
        }
    }
}
