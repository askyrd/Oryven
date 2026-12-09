package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import net.minecraft.entity.effect.StatusEffectInstance;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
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
        final List<StatusEffectInstance> effects = prets;
        /* Le nombre d'effets listes.
        
           La liste en dessinait AUTANT qu'il y en avait : avec dix
           effets elle couvrait cent cinquante pixels et passait
           par-dessus les mods ranges dessous, puis par-dessus le
           chat. Le rangement automatique connait sa hauteur reelle
           depuis, mais la borne reste le seul moyen de dire « je
           n'en veux que trois ». */
        final int maxLignes = opt("lignes", 12);
        this.lignesDessinees = Math.min(effects.size(), maxLignes);
        if (effects.isEmpty()) return;

        int line = this.y;
        int poses = 0;
        for (StatusEffectInstance e : effects) {
            if (poses++ >= maxLignes) break;
            /* getTranslationKey() rend « potion.moveSpeed », pas « Vitesse ».
               La table de langue du jeu (I18n.translate, relevee dans le jar
               mappe de la 1.8.9) donne le nom dans la langue du joueur ; le
               decoupage de la cle ne sert plus que si elle manque. */
            String nom = traduit(e.getTranslationKey());

            int amp = e.getAmplifier();
            if (amp > 0) nom += " " + toRoman(amp + 1);

            if (e.isPermanent()) {
                StyleHud.paire(context, this.x, line, nom, "\u221E", 0xFFB48CD4);
            } else {
                /* La barre se vide sur les trente dernieres secondes
                   seulement. Rapportee a la duree TOTALE, elle serait
                   immobile pendant huit minutes puis tomberait d'un coup —
                   elle ne dirait rien au moment ou l'on regarde. */
                int restant = e.getDuration();
                double part = Math.min(1.0, restant / (double) FENETRE_TICKS);
                int couleur = restant < 200 ? 0xFFE27C72 : 0xFFB48CD4;
                StyleHud.barre(context, this.x, line, 28, nom, part,
                               format(restant), couleur);
            }
            line += StyleHud.hauteurLigne() + 1;
        }
    }

    /** Fenetre de la barre : trente secondes (20 tics par seconde). */
    private static final int FENETRE_TICKS = 600;

    /** « 1:05 » a partir d'un nombre de tics. Vingt tics par seconde. */
    private static String format(int ticks) {
        int s = ticks / 20;
        return (s / 60) + ":" + String.format("%02d", s % 60);
    }

    /**
     * Transforme une cle de traduction en quelque chose de lisible.
     *
     * « potion.moveSpeed » -> « Move Speed ». Ce n'est pas une traduction :
     * la table de langue de Minecraft n'est pas atteignable depuis ce mod
     * sans une API dont la forme n'est pas confirmee pour la 1.8.9. Mais un
     * nom decoupe vaut mieux qu'une cle interne, et c'est reversible le jour
     * ou la vraie table sera branchee.
     */
    static String traduit(String cle) {
        try {
            String t = net.minecraft.client.resource.language.I18n.translate(cle);
            /* Une cle absente de la table revient telle quelle. */
            if (t != null && t.length() > 0 && !t.equals(cle)) return t;
        } catch (RuntimeException ignore) {
            /* Table indisponible : le decoupage fera l affaire. */
        }
        return lisible(cle);
    }

    static String lisible(String cle) {
        if (cle == null || cle.length() == 0) return "?";
        String court = cle.substring(cle.lastIndexOf('.') + 1);
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < court.length(); i++) {
            char c = court.charAt(i);
            if (i == 0) out.append(Character.toUpperCase(c));
            else if (Character.isUpperCase(c)) out.append(' ').append(c);
            else out.append(c);
        }
        return out.toString();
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

    /* Prepare par tick(), dessine par render().
     *
     * La copie et le tri se faisaient dans render(), donc soixante fois par
     * seconde. Les durees changent au rythme du jeu — vingt fois par
     * seconde — donc trier plus souvent que tick() ne peut rien apporter :
     * c'etait deux tiers du travail jete a chaque seconde. */
    private List<StatusEffectInstance> prets = Collections.emptyList();

    @Override
    public void tick() {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.player == null) {
            prets = Collections.emptyList();
            return;
        }

        Collection<StatusEffectInstance> raw = client.player.getStatusEffectInstances();
        List<StatusEffectInstance> effects = new ArrayList<StatusEffectInstance>(raw);

        /* Du plus court au plus long : c'est celui qui va expirer qu'on
           surveille. */
        Collections.sort(effects, new Comparator<StatusEffectInstance>() {
            @Override
            public int compare(StatusEffectInstance a, StatusEffectInstance b) {
                return Integer.compare(a.getDuration(), b.getDuration());
            }
        });

        /* Remplacement d'un bloc, jamais vidage puis remplissage : render()
           ne peut donc pas tomber sur une liste a moitie construite. */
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
