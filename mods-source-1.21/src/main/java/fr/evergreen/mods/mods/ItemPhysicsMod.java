package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.entity.ItemEntity;
import net.minecraft.item.ItemStack;

import java.util.HashMap;
import java.util.Map;

/**
 * Suivi des objets au sol et de leur disparition.
 *
 * Note d'honnetete sur le nom : le mod annonce dans le launcher promettait de
 * faire tomber les objets a plat avec une rotation physique. Cela demande de
 * reecrire le rendu d'ItemEntity par un mixin sur ItemEntityRenderer, dont la
 * signature change d'une version de Minecraft a l'autre. Un mixin qui ne
 * s'applique pas empeche le jeu de demarrer — pas seulement le mod. Le nom
 * est conserve parce que le launcher l'utilise deja, mais la fonction est
 * differente et, en pratique, plus utile.
 *
 * Ce qui est fait a la place : compter les objets au sol autour du joueur et
 * afficher combien de temps il reste avant leur disparition. Un objet lache
 * s'efface au bout de cinq minutes ; mourir dans un ravin et ne pas savoir
 * combien de temps il reste coute plus cher qu'une jolie rotation.
 */
public class ItemPhysicsMod extends HudMod {

    /** Duree de vie d'un objet au sol, en battements (5 minutes). */
    private static final int DESPAWN_TICKS = 6000;

    /** Portee de detection, en blocs. */
    private static final double RANGE = 24.0;

    public ItemPhysicsMod() {
        this.x = 400;
        this.y = 55;
        this.color = 0xA8B7B0;
    }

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
            // Rouge sous trente secondes : c'est le moment ou il faut courir.
            int tint = seconds < 30 ? 0xE27C72 : 0x8FA099;
            /* Interligne commun : le 13 code en dur ne correspondait a
               aucune autre pile du HUD. */
            StyleHud.paire(context, this.x, this.y + StyleHud.hauteurLigne() + 1,
                           "Disparition",
                           "au plus " + (seconds / 60) + "m " + (seconds % 60) + "s",
                           tint | 0xFF000000);
        }
    }

    /* Prepare par tick(), dessine par render().
     *
     * Le balayage des objets au sol, avec son comptage par type, etait fait A CHAQUE IMAGE. render() tourne au rythme de
     * l'affichage — cent fois par seconde, parfois plus — tandis que le JEU
     * avance vingt fois. Le travail etait donc refait quatre a cinq fois
     * pour rien entre deux changements possibles du resultat.
     *
     * Dans un client de jeu, ou les images par seconde sont precisement ce
     * qu'on compte, un mod de confort n'a pas a en couter.
     *
     * Le jumeau 1.8.9 avait recu cette correction ; celui-ci gardait un
     * tick() vide et tout le travail dans render(). */
    private int totalPret = 0;
    private int typesPrets = 0;
    private int soonestPret = Integer.MAX_VALUE;

    @Override
    public void tick() {
        final MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.player == null || client.world == null) {
            totalPret = 0; typesPrets = 0; soonestPret = Integer.MAX_VALUE;
            return;
        }

        Map<String, Integer> counts = new HashMap<>();
        int total = 0;
        int soonest = Integer.MAX_VALUE;

        for (ItemEntity e : client.world.getEntitiesByClass(
                ItemEntity.class,
                client.player.getBoundingBox().expand(RANGE),
                entity -> true)) {

            ItemStack stack = e.getStack();
            if (stack.isEmpty()) continue;

            total += stack.getCount();
            counts.merge(stack.getName().getString(), stack.getCount(), Integer::sum);

            /* L'age que voit le CLIENT n'est pas celui du serveur : il part de
               zero quand l'objet entre dans notre champ, et le serveur ne le
               transmet jamais. Le reste calcule ici est donc un MAXIMUM — un
               objet lache avant notre arrivee disparaitra plus tot. L'affichage
               le dit (« au plus »), au lieu d'annoncer une heure exacte. */
            int left = DESPAWN_TICKS - e.getItemAge();
            if (left > 0 && left < soonest) soonest = left;
        }

        totalPret = total;
        typesPrets = counts.size();
        soonestPret = soonest;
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
