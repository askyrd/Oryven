package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.hud.ClientBossBar;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.entity.boss.BossBar;

import java.util.Map;
import java.util.UUID;

/**
 * Recapitulatif chiffre des barres de boss.
 *
 * La barre native indique une progression visuelle sans valeur. Face a un
 * boss a plusieurs phases, ou quand plusieurs barres se superposent, savoir
 * qu'il reste 12 % change la decision de rester ou de fuir.
 *
 * L'acces a la liste passe par un accesseur de mixin : le champ est prive
 * dans BossBarHud et aucune methode publique ne l'expose.
 */
public class BossBarMod extends HudMod {

    public BossBarMod() {
        this.x = 400;
        this.y = 25;
        this.color = 0xB4D4A8;
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.inGameHud == null) return;

        Map<UUID, ClientBossBar> bars =
            fr.evergreen.mods.BossBars.get(
                client.inGameHud.getBossBarHud());

        /* Un serveur peut afficher plusieurs barres a la fois — evenements,
           minuteurs, scripts. Les lister toutes remplit la colonne pour des
           informations qu'on ne regarde pas. */
        final int maxBarres = opt("lignes", 4);
        this.lignesDessinees = (bars == null) ? 0 : Math.min(bars.size(), maxBarres);
        if (bars == null || bars.isEmpty()) return;

        int line = this.y;
        int poses = 0;
        for (ClientBossBar bar : bars.values()) {
            if (poses++ >= maxBarres) break;
            int pct = Math.round(bar.getPercent() * 100);

            // La couleur suit celle que le serveur a choisie pour la barre :
            // avec plusieurs boss a l'ecran, associer la ligne a la bonne
            // barre serait sinon impossible.
            int tint = switch (bar.getColor()) {
                case PINK   -> 0xF07FB0;
                case BLUE   -> 0x6FA8DC;
                case RED    -> 0xE27C72;
                case GREEN  -> 0xB4D4A8;
                case YELLOW -> 0xE8D25E;
                case PURPLE -> 0xB48CD4;
                case WHITE  -> 0xE9F0EB;
            };

            String name = bar.getName().getString();
            if (name.length() > 22) name = name.substring(0, 21) + "\u2026";

            drawText(context, name + "  " + pct + "%", this.x, line, tint);
            line += 13;
        }
    }

    @Override
    public void tick() {
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.curseur("lignes", "Barres listees",
                "Un serveur peut en afficher plusieurs a la fois", 1, 8, 1, 4));
    }

    @Override
    public String getModId() {
        return "bossbar";
    }

    /* Combien de barres la derniere image a dessinees : un serveur peut
       en afficher plusieurs, et la liste change en cours de partie. */
    private int lignesDessinees = 1;

    @Override
    public int hauteur() {
        return Math.max(1, lignesDessinees) * 13;
    }
}
