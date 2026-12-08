package fr.evergreen.mods.mixin;

import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.screen.FondMenu;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.util.Window;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * La video des menus derriere les ecrans de Minecraft (Options, Controles,
 * Packs de ressources...) hors partie, a la place de la terre.
 *
 * Seulement hors partie : en partie, Minecraft voile le monde, et c'est ce
 * qu'on veut voir derriere ses reglages. `require = 0` : une cible manquee
 * rend la terre, elle n'empeche pas le jeu de demarrer.
 */
@Mixin(Screen.class)
public abstract class FondEcransMixin {

    @Shadow protected MinecraftClient client;
    @Shadow public int width;
    @Shadow public int height;

    @Inject(method = "renderDirtBackground", at = @At("HEAD"), cancellable = true, require = 0)
    private void oryven$fondVideo(int decalage, CallbackInfo ci) {
        if (client == null || client.world != null) return;
        try {
            FondMenu.dessiner(new DrawContext(new Window(client)), width, height, 120);
            ci.cancel();
        } catch (Throwable t) {
            /* Rien : la terre de Minecraft se dessine comme avant. */
        }
    }
}
