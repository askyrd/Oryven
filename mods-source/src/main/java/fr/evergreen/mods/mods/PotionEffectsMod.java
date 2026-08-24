package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import net.minecraft.entity.effect.StatusEffectInstance;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;

/**
 * Effets actifs, avec duree restante chiffree.
 *
 * En 1.8.9, StatusEffectInstance n'a pas de getEffectType() vers un objet
 * StatusEffect complet (introduit plus tard) : getTranslationKey() donne
 * directement une cle de traduction lisible, sans etape intermediaire. Il
 * n'y a pas non plus d'isInfinite() — isPermanent() en tient lieu.
 */
public class PotionEffectsMod extends HudMod {

    public PotionEffectsMod() {
        this.x = 10;
        this.y = 160;
    }

    @SuppressWarnings("unchecked")
    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.player == null) return;

        Collection<StatusEffectInstance> raw = client.player.getStatusEffectInstances();
        List<StatusEffectInstance> effects = new ArrayList<StatusEffectInstance>(raw);
        if (effects.isEmpty()) return;

        effects.sort(new Comparator<StatusEffectInstance>() {
            @Override
            public int compare(StatusEffectInstance a, StatusEffectInstance b) {
                return Integer.compare(a.getDuration(), b.getDuration());
            }
        });

        int line = this.y;
        for (StatusEffectInstance e : effects) {
            String name = e.getTranslationKey();

            int amp = e.getAmplifier();
            if (amp > 0) name += " " + toRoman(amp + 1);

            String time = e.isPermanent() ? "∞" : format(e.getDuration());

            int tint = (!e.isPermanent() && e.getDuration() < 200) ? 0xE27C72 : 0xB48CD4;

            drawText(context, name + "  " + time, this.x, line, tint);
            line += 13;
        }
    }

    private static String format(int ticks) {
        int s = ticks / 20;
        return (s / 60) + ":" + String.format("%02d", s % 60);
    }

    private static String toRoman(int n) {
        switch (n) {
            case 1: return "I";
            case 2: return "II";
            case 3: return "III";
            case 4: return "IV";
            case 5: return "V";
            default: return String.valueOf(n);
        }
    }

    @Override
    public void tick() {
    }

    @Override
    public String getModId() {
        return "potionfx";
    }
}
