package fr.evergreen.mods.mixin;

import net.minecraft.client.gui.hud.BossBarHud;
import net.minecraft.client.gui.hud.ClientBossBar;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.gen.Accessor;

import java.util.Map;
import java.util.UUID;

/**
 * Expose la liste des barres de boss.
 *
 * BossBarHud garde ses barres dans un champ prive sans accesseur public. Un
 * accesseur de mixin est la facon prevue de lire un tel champ : il ne modifie
 * aucun comportement, il ouvre seulement une lecture.
 *
 * NE RIEN AJOUTER ICI en dehors des @Accessor et @Invoker. Un mixin declare
 * comme interface ne peut cibler une classe qu'a cette condition ; la moindre
 * methode avec un corps (meme static) le transforme en interface ordinaire et
 * le build echoue sur « Targetted type ... is not an interface ». Le helper
 * d'appel est dans fr.evergreen.mods.BossBars.
 */
@Mixin(BossBarHud.class)
public interface BossBarHudAccessor {

    @Accessor("bossBars")
    Map<UUID, ClientBossBar> evergreen$getBossBars();
}
