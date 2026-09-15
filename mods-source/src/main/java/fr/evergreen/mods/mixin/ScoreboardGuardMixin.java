package fr.evergreen.mods.mixin;

import net.minecraft.scoreboard.Scoreboard;
import net.minecraft.scoreboard.ScoreboardObjective;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Empeche le plantage du tableau des scores sur un objectif inconnu.
 *
 * ------------------------------------------------------------------------
 * Ce qui se passe
 * ------------------------------------------------------------------------
 *
 * Un serveur envoie `ScoreboardObjectiveUpdateS2CPacket` avec le mode
 * « retirer » pour un objectif que le client ne connait pas — parce qu'il
 * n'a jamais recu sa creation, ou parce que deux paquets se sont croises.
 * `ClientPlayNetworkHandler.onScoreboardObjectiveUpdate` appelle alors
 * `getNullableObjective(nom)`, qui rend null, et le passe tel quel a
 * `removeObjective`. Lequel dereference son argument :
 *
 *     java.lang.NullPointerException
 *       at net.minecraft.scoreboard.Scoreboard.removeObjective(...)
 *       at ClientPlayNetworkHandler.onScoreboardObjectiveUpdate(...)
 *       at ScoreboardObjectiveUpdateS2CPacket.apply(...)
 *
 * C'est un defaut de la 1.8.9 elle-meme, pas du serveur : aucun paquet ne
 * devrait pouvoir faire lever une exception au client. La tache echoue,
 * `Util.executeTask` la consigne en FATAL, et le tableau des scores reste
 * dans un etat incoherent pour le reste de la session.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce n'est pas masquer un probleme
 * ------------------------------------------------------------------------
 *
 * « Retirer un objectif qui n'existe pas » a un resultat parfaitement
 * defini : il n'y a rien a retirer. Sortir sans rien faire EST la reponse
 * juste, pas un contournement — et c'est d'ailleurs ce que fait la version
 * corrigee dans les moutures ulterieures du jeu.
 *
 * `require = 0` : si la cible venait a manquer, ce garde-fou se desactive
 * plutot que d'empecher tout le mod de se charger. Un client qui ne demarre
 * pas est un defaut plus grave que celui qu'on repare ici.
 */
@Mixin(Scoreboard.class)
public class ScoreboardGuardMixin {

    @Inject(method = "removeObjective", at = @At("HEAD"), cancellable = true, require = 0)
    private void evergreen$ignorerObjectifInconnu(ScoreboardObjective objectif, CallbackInfo ci) {
        if (objectif == null) ci.cancel();
    }
}
