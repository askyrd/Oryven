package fr.evergreen.mods;

import fr.evergreen.mods.mixin.BossBarHudAccessor;
import net.minecraft.client.gui.hud.BossBarHud;
import net.minecraft.client.gui.hud.ClientBossBar;

import java.util.Map;
import java.util.UUID;

/**
 * Enveloppe l'acces aux barres de boss.
 *
 * Cette methode vivait dans BossBarHudAccessor. Un mixin declare comme
 * interface ne peut cibler une classe que s'il ne contient rien d'autre que
 * des @Accessor et des @Invoker : une methode static avec un corps en fait
 * une interface a part entiere, et le processeur d'annotations rejette alors
 * la cible avec « Targetted type ... is not an interface ».
 *
 * Le helper est donc separe, et hors du paquet des mixins.
 */
public final class BossBars {

    private BossBars() {
    }

    public static Map<UUID, ClientBossBar> get(BossBarHud hud) {
        if (hud == null) return null;
        return ((BossBarHudAccessor) hud).evergreen$getBossBars();
    }
}
