package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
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
        final List<StatusEffectInstance> effects = prets;
        /* Avec dix effets, la liste couvrait cent cinquante pixels et
           passait par-dessus les mods ranges dessous, puis par-dessus
           le chat. La borne est le seul moyen de dire « je n'en veux
           que trois ». */
        final int maxLignes = opt("lignes", 12);
        this.lignesDessinees = Math.min(effects.size(), maxLignes);
        if (effects.isEmpty()) return;

        int line = this.y;
        int poses = 0;
        for (StatusEffectInstance e : effects) {
            if (poses++ >= maxLignes) break;
            String name = e.getEffectType().value().getName().getString();

            int amp = e.getAmplifier();
            if (amp > 0) name += " " + toRoman(amp + 1);

            if (e.isInfinite()) {
                StyleHud.paire(context, this.x, line, name, "\u221E", 0xFFB48CD4);
            } else {
                /* La barre se vide sur les trente dernieres secondes
                   seulement. Rapportee a la duree TOTALE, elle serait
                   immobile pendant huit minutes puis tomberait d'un coup —
                   elle ne dirait rien au moment ou l'on regarde. */
                int restant = e.getDuration();
                double part = Math.min(1.0, restant / (double) FENETRE_TICKS);
                int couleur = restant < 200 ? 0xFFE27C72 : 0xFFB48CD4;
                StyleHud.barre(context, this.x, line, 28, name, part,
                               format(restant), couleur);
            }
            line += StyleHud.hauteurLigne() + 1;
        }
    }

    /** Les durees sont en battements : vingt par seconde. */
    /** Duree sur laquelle la barre se vide. Voir render(). */
    private static final int FENETRE_TICKS = 600;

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

    /* Prepare par tick(), dessine par render().
     *
     * La copie de la liste des effets et son tri par duree etait fait A CHAQUE IMAGE. render() tourne au rythme de
     * l'affichage — cent fois par seconde, parfois plus — tandis que le JEU
     * avance vingt fois. Le travail etait donc refait quatre a cinq fois
     * pour rien entre deux changements possibles du resultat.
     *
     * Dans un client de jeu, ou les images par seconde sont precisement ce
     * qu'on compte, un mod de confort n'a pas a en couter.
     *
     * Le jumeau 1.8.9 avait recu cette correction ; celui-ci gardait un
     * tick() vide et tout le travail dans render(). */
    private List<StatusEffectInstance> prets = java.util.Collections.emptyList();

    @Override
    public void tick() {
        final MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.player == null) {
            prets = java.util.Collections.emptyList();
            return;
        }

        List<StatusEffectInstance> effects =
            new ArrayList<>(client.player.getStatusEffects());

        // Le plus proche de l'expiration en premier : c'est celui qui appelle
        // une decision.
        effects.sort(Comparator.comparingInt(StatusEffectInstance::getDuration));
        prets = effects;
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.curseur("lignes", "Effets listes",
                "Avec dix effets, la liste couvre la moitie du HUD", 1, 12, 1, 12));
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
        return Math.max(1, lignesDessinees) * (StyleHud.hauteurLigne() + 1);
    }
}
