package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import net.minecraft.entity.Entity;
import net.minecraft.entity.ItemEntity;
import net.minecraft.item.ItemStack;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Suivi des objets au sol et de leur disparition (voir la note de la
 * version 1.21 sur le nom herite).
 *
 * getEntitiesByClass n'existe qu'en une forme ambigue en 1.8.9 (elle prend
 * une Entity a exclure, pas un filtre) ; on parcourt donc directement
 * getLoadedEntities() et on filtre a la main — plus long, mais sans
 * ambiguite sur ce que fait l'appel.
 */
public class ItemPhysicsMod extends HudMod {

    private static final int DESPAWN_TICKS = 6000;
    private static final double RANGE = 24.0;

    public ItemPhysicsMod() {
        this.x = 400;
        this.y = 55;
        this.color = 0xA8B7B0;
    }

    @SuppressWarnings("unchecked")
    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        final int total = totalPret;
        final int types = typesPrets;
        final int soonestTicks = soonestPret;

        if (total == 0) return;

        drawPair(context, "Au sol", total + " (" + types + " types)");

        /* Le compte a rebours ajoute une deuxieme ligne. Elle sert
           quand on vide un coffre dans l'urgence, et pas le reste du
           temps — ou elle occupe une ligne de HUD pour rien. */
        if (opt("disparition", true) && soonestTicks != Integer.MAX_VALUE) {
            int seconds = soonestTicks / 20;
            int tint = seconds < 30 ? 0xE27C72 : 0x8FA099;
            /* Interligne commun : le 13 code en dur ne correspondait a
               aucune autre pile du HUD. */
            StyleHud.paire(context, this.x, this.y + StyleHud.hauteurLigne() + 1,
                           "Disparition",
                           (seconds / 60) + "m " + (seconds % 60) + "s",
                           tint | 0xFF000000);
        }
    }

    /* Prepare par tick(), dessine par render().
     *
     * Ce mod parcourait TOUTES les entites chargees du monde a chaque image.
     * C'est le parcours le plus cher du HUD avec NametagMod, et il etait
     * refait cinquante-neuf fois pour rien chaque seconde — pour afficher
     * deux nombres qui changent au rythme du jeu, pas du rendu.
     *
     * Trois valeurs suffisent a l'affichage : on ne conserve donc pas la
     * carte des types, seulement sa taille. Garder la carte entiere ferait
     * vivre entre deux battements une structure dont render() n'utilise
     * qu'un entier. */
    private int totalPret = 0;
    private int typesPrets = 0;
    private int soonestPret = Integer.MAX_VALUE;

    @Override
    public void tick() {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.player == null || client.world == null) {
            totalPret = 0;
            typesPrets = 0;
            soonestPret = Integer.MAX_VALUE;
            return;
        }

        double px = client.player.x, py = client.player.y, pz = client.player.z;

        Map<String, Integer> counts = new HashMap<String, Integer>();
        int total = 0;
        int soonestTicks = Integer.MAX_VALUE;

        List<Entity> loaded = client.world.getLoadedEntities();
        for (Entity entity : loaded) {
            if (!(entity instanceof ItemEntity)) continue;
            ItemEntity e = (ItemEntity) entity;

            double dx = e.x - px, dy = e.y - py, dz = e.z - pz;
            if (dx * dx + dy * dy + dz * dz > RANGE * RANGE) continue;

            ItemStack stack = e.getItemStack();
            if (stack == null) continue;

            total += stack.count;
            // Pas de getName() sur ItemStack en 1.8.9 (pas de nom affichable
            // direct) : la cle de traduction sert de regroupement, faute de
            // mieux sans passer par le registre des objets.
            String name = stack.getTranslationKey();
            Integer prev = counts.get(name);
            counts.put(name, (prev == null ? 0 : prev) + stack.count);

            int left = DESPAWN_TICKS - e.getAge();
            if (left > 0 && left < soonestTicks) soonestTicks = left;
        }

        totalPret = total;
        typesPrets = counts.size();
        soonestPret = soonestTicks;
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.bascule("disparition", "Compte a rebours de disparition",
                "Le temps avant que le premier objet au sol disparaisse", true));

    }

    /** Deux lignes quand la seconde est allumee : l'editeur HUD et le
     *  rangement doivent le savoir, sinon le mod du dessous est recouvert. */
    @Override
    public int hauteur() {
        return (opt("disparition", true) ? 2 : 1) * (StyleHud.hauteurLigne() + 1);
    }

    @Override
    public String getModId() {
        return "itemphysics";
    }
}
