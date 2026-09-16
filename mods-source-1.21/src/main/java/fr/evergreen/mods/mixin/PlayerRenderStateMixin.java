package fr.evergreen.mods.mixin;

import fr.evergreen.mods.PorteurUuid;
import net.minecraft.client.render.entity.state.PlayerEntityRenderState;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Unique;

import java.util.UUID;

/**
 * Ajoute l'UUID a l'instantane de rendu d'un joueur.
 *
 * La 1.21 a separe le rendu de l'entite : les couches de rendu recoivent un
 * etat, pas le joueur. Cet etat porte le pseudo mais pas l'identifiant — et
 * nos cosmetiques se decident par UUID, le canal de presence ne connaissant
 * que cela. Voir PorteurUuid pour pourquoi le pseudo ne convient pas.
 *
 * Un champ `@Unique` plutot qu'un `@Shadow` : il n'existe nulle part dans le
 * jeu, on l'AJOUTE. Le prefixe evite qu'un autre mod qui aurait la meme idee
 * n'entre en collision avec le notre sur la meme classe.
 */
@Mixin(PlayerEntityRenderState.class)
public class PlayerRenderStateMixin implements PorteurUuid {

    @Unique
    private UUID evergreen$uuid;

    @Override
    public UUID evergreen$uuid() {
        return this.evergreen$uuid;
    }

    @Override
    public void evergreen$uuid(UUID uuid) {
        this.evergreen$uuid = uuid;
    }
}
