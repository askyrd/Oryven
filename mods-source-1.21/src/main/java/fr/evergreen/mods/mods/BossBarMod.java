package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.hud.ClientBossBar;
import net.minecraft.client.render.RenderTickCounter;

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
        final java.util.List<ClientBossBar> bars = prets;

        /* Un serveur peut afficher plusieurs barres a la fois — evenements,
           minuteurs, scripts. Les lister toutes remplit la colonne pour des
           informations qu'on ne regarde pas. */
        final int maxBarres = opt("lignes", 4);
        this.lignesDessinees = Math.min(bars.size(), maxBarres);
        if (bars.isEmpty()) return;

        int line = this.y;
        int poses = 0;
        for (ClientBossBar bar : bars) {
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
            /* Plus court qu'avant : la barre occupe desormais la place ou
               s'etalait le texte. */
            if (name.length() > 16) name = name.substring(0, 15) + "\u2026";

            /* Une BARRE, et non une ligne de texte — ce mod s'appelle
               « bossbar » et il ecrivait « Ender Dragon 43 % ». Un
               pourcentage demande de lire un nombre puis de le situer ;
               une barre au tiers remplie se comprend sans lecture, ce qui
               est tout l'interet pendant un combat. La 1.8.9 avait recu
               cette correction, pas la 1.21.

               La teinte reste celle que le SERVEUR a choisie : avec
               plusieurs boss a l'ecran, c'est le seul moyen d'associer une
               ligne a sa barre.

               Le canal alpha est force : les teintes ci-dessus sont ecrites
               sans lui, et une couleur a alpha nul ne dessine rien du tout. */
            StyleHud.barre(context, this.x, line, opt("largeur", 90),
                           name, bar.getPercent(), pct + "%",
                           tint | 0xFF000000);
            line += StyleHud.hauteurLigne() + 1;
        }
    }

    /* Prepare par tick(), dessine par render().
     *
     * La lecture des barres de boss du jeu, qui passe par BossBars, etait fait A CHAQUE IMAGE. render() tourne au rythme de
     * l'affichage — cent fois par seconde, parfois plus — tandis que le JEU
     * avance vingt fois. Le travail etait donc refait quatre a cinq fois
     * pour rien entre deux changements possibles du resultat.
     *
     * Dans un client de jeu, ou les images par seconde sont precisement ce
     * qu'on compte, un mod de confort n'a pas a en couter.
     *
     * Le jumeau 1.8.9 avait recu cette correction ; celui-ci gardait un
     * tick() vide et tout le travail dans render(). */
    private java.util.List<ClientBossBar> prets = java.util.Collections.emptyList();

    @Override
    public void tick() {
        final MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.inGameHud == null) {
            prets = java.util.Collections.emptyList();
            return;
        }

        Map<UUID, ClientBossBar> bars =
            fr.evergreen.mods.BossBars.get(
                client.inGameHud.getBossBarHud());

        /* Une copie, et non la table elle-meme : celle du jeu peut changer
           entre deux images, et parcourir une collection pendant qu'elle est
           modifiee leve une exception au beau milieu du rendu. */
        prets = (bars == null)
            ? java.util.Collections.emptyList()
            : new java.util.ArrayList<>(bars.values());
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.curseur("largeur", "Largeur de la barre",
                "En pixels de HUD, avant l'echelle", 40, 200, 10, 90),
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
        return Math.max(1, lignesDessinees) * (StyleHud.hauteurLigne() + 1);
    }
}
