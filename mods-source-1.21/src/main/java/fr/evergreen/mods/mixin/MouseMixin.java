package fr.evergreen.mods.mixin;

import net.minecraft.client.Mouse;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import fr.evergreen.mods.mods.*;

@Mixin(Mouse.class)
public class MouseMixin {
	@Inject(method = "onMouseScroll", at = @At("HEAD"))
	private void onScroll(long window, double horizontal, double vertical, CallbackInfo ci) {
		if (ZoomMod.instance != null) ZoomMod.instance.handleScroll(vertical);
	}

	@Inject(method = "onMouseButton", at = @At("HEAD"), cancellable = true)
	private void onMouseButton(long window, int button, int action, int mods, CallbackInfo ci) {
		if (CpsCounterMod.instance != null) CpsCounterMod.instance.recordClick(button, action);
		if (ComboCounterMod.instance != null) ComboCounterMod.instance.recordClick(button);
	}
}
