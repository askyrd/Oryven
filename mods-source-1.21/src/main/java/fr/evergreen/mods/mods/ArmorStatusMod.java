package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.network.ClientPlayerEntity;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.entity.EquipmentSlot;
import net.minecraft.item.ItemStack;

/**
 * Durabilite chiffree de chaque piece d'armure et de l'objet en main.
 *
 * La barre native se lit mal en plein affrontement : elle indique une
 * proportion, pas un nombre de coups restants.
 *
 * Note d'implementation : la version precedente appelait
 * getArmorItems().toArray(new ItemStack[0]). getArmorItems() renvoie un
 * Iterable, qui n'a pas de methode toArray — la compilation echouait. On
 * interroge donc chaque emplacement d'equipement nommement, ce qui a
 * l'avantage de garantir l'ordre d'affichage.
 */
public class ArmorStatusMod extends HudMod {

    private static final EquipmentSlot[] SLOTS = {
        EquipmentSlot.HEAD,
        EquipmentSlot.CHEST,
        EquipmentSlot.LEGS,
        EquipmentSlot.FEET,
        EquipmentSlot.MAINHAND,
    };

    private static final String[] LABELS = { "Tete", "Torse", "Jambes", "Pieds", "Main" };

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

        for (int i = 0; i < SLOTS.length; i++) {
            ItemStack stack = player.getEquippedStack(SLOTS[i]);
            if (stack.isEmpty()) continue;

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
                text = LABELS[i] + " \u2014";
                tint = 0x8FA099;
            }

            drawText(context, text, this.x, line, tint);
            line += 13;
        }

        /* Deduite du dessin plutot que recomptee : line a avance d un pas
           par piece reellement affichee, quelle que soit la branche prise.
           Recompter les pieces ailleurs ferait une seconde regle, qui
           finirait par diverger de celle qui dessine. */
        this.lignesDessinees = (line - this.y) / 13;
    }

    @Override
    public void tick() {
    }

    @Override
    public String getModId() {
        return "armorstatus";
    }

    /* Combien de lignes la derniere image a dessinees.
       Mesure, pas devinee : le nombre depend de ce que le joueur porte
       ou de qui l entoure, et varie d une seconde a l autre. */
    private int lignesDessinees = 1;

    @Override
    public int hauteur() {
        return Math.max(1, lignesDessinees) * (13);
    }
}
