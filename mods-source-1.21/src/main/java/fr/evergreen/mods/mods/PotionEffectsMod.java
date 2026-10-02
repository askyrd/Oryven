package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.entity.effect.StatusEffectInstance;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Effets actifs, avec duree restante chiffree.
 *
 * Les icones natives clignotent quand un effet touche a sa fin, sans dire
 * combien de temps il reste. Savoir qu'il reste huit secondes de force
 * change la decision d'engager ou non.
 *
 * Note d'implementation : la version precedente appelait
 * effect.getEffectType().getName(). getEffectType() renvoie un
 * RegistryEntry<StatusEffect>, pas un StatusEffect : il faut passer par
 * value() avant de demander le nom. La compilation echouait la.
 */
public class PotionEffectsMod extends HudMod {

    public PotionEffectsMod() {
        this.x = 10;
        this.y = 160;
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.player == null) return;

        List<StatusEffectInstance> effects =
            new ArrayList<>(client.player.getStatusEffects());
        this.lignesDessinees = effects.size();
        if (effects.isEmpty()) return;

        // Le plus proche de l'expiration en premier : c'est celui qui appelle
        // une decision.
        effects.sort(Comparator.comparingInt(StatusEffectInstance::getDuration));

        int line = this.y;
        for (StatusEffectInstance e : effects) {
            String name = e.getEffectType().value().getName().getString();

            int amp = e.getAmplifier();
            if (amp > 0) name += " " + toRoman(amp + 1);

            String time = e.isInfinite() ? "\u221E" : format(e.getDuration());

            // Sous dix secondes, l'effet est sur le point de tomber.
            int tint = (!e.isInfinite() && e.getDuration() < 200) ? 0xE27C72 : 0xB48CD4;

            drawText(context, name + "  " + time, this.x, line, tint);
            line += 13;
        }
    }

    /** Les durees sont en battements : vingt par seconde. */
    private static String format(int ticks) {
        int s = ticks / 20;
        return (s / 60) + ":" + String.format("%02d", s % 60);
    }

    private static String toRoman(int n) {
        return switch (n) {
            case 1 -> "I";
            case 2 -> "II";
            case 3 -> "III";
            case 4 -> "IV";
            case 5 -> "V";
            default -> String.valueOf(n);
        };
    }

    @Override
    public void tick() {
    }

    @Override
    public String getModId() {
        return "potionfx";
    }

    /* Combien de lignes la derniere image a dessinees.
       Mesure, pas devinee : le nombre depend de ce que le joueur porte
       ou de qui l entoure, et varie d une seconde a l autre. */
    private int lignesDessinees = 1;

    @Override
    public int hauteur() {
        return Math.max(1, lignesDessinees) * (11);
    }
}
