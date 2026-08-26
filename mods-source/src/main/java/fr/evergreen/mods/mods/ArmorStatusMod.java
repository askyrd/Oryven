package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.network.ClientPlayerEntity;
import net.minecraft.item.ItemStack;

/**
 * Durabilite chiffree de chaque piece d'armure et de l'objet en main.
 *
 * Pas d'EquipmentSlot ni de getEquippedStack en 1.8.9 : l'armure vit dans le
 * tableau player.inventory.armor, quatre cases dans l'ordre bottes, jambes,
 * torse, casque — c'est l'ordre historique de Minecraft, invariable.
 */
public class ArmorStatusMod extends HudMod {

    private static final String[] LABELS = { "Bottes", "Jambes", "Torse", "Casque", "Main" };

    public ArmorStatusMod() {
        this.x = 10;
        this.y = 175;
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        MinecraftClient client = MinecraftClient.getInstance();
        ClientPlayerEntity player = client.player;
        if (player == null) return;

        int line = this.y;

        for (int i = 0; i < 5; i++) {
            ItemStack stack = (i < 4) ? player.inventory.armor[i] : player.inventory.getMainHandStack();
            if (stack == null) continue;

            String text;
            int tint;

            if (stack.isDamageable()) {
                int max = stack.getMaxDamage();
                int left = max - stack.getDamage();
                int pct = max > 0 ? (left * 100) / max : 0;

                text = LABELS[i] + " " + pct + "%";
                tint = pct > 50 ? 0xB4D4A8
                     : pct > 25 ? 0xE8D25E
                                : 0xE27C72;
            } else {
                text = LABELS[i] + " —";
                tint = 0x8FA099;
            }

            drawText(context, text, this.x, line, tint);
            line += 13;
        }
    }

    @Override
    public void tick() {
    }

    @Override
    public String getModId() {
        return "armorstatus";
    }
}
