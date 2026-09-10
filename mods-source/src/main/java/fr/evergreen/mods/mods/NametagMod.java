package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.network.AbstractClientPlayerEntity;
import net.minecraft.entity.player.PlayerEntity;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Liste les joueurs proches avec distance et sante.
 *
 * L'etiquette flottante au-dessus des tetes disparait derriere les blocs et
 * devient illisible au-dela d'une vingtaine de metres. Ce panneau donne la
 * meme information sous forme triee et toujours lisible, ce qui compte pour
 * savoir qui approche avant de le voir.
 *
 * Aucune information cachee n'est revelee : seuls sont listes les joueurs que
 * le serveur a deja transmis au client, exactement ceux dont l'etiquette
 * s'afficherait. Un joueur hors de portee d'envoi reste invisible ici.
 *
 * Portage 1.21 -> 1.8.9 sans mixin ni reseau : uniquement des methodes
 * d'entite deja stables a cette epoque (distanceTo, isSpectator, getHealth —
 * toutes anterieures a 1.8.9, le mode spectateur datant de la 1.8 elle-meme).
 * Seul changement reel : aucun.
 */
public class NametagMod extends HudMod {

    /** Portee d'affichage, en blocs. */
    private static final double RANGE = 64.0;

    /** Au-dela, la liste couvrirait l'ecran. */
    private static final int MAX_ROWS = 8;

    public NametagMod() {
        this.x = 10;
        this.y = 370;
        this.color = 0xE9F0EB;
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.player == null || client.world == null) return;

        /* world.playerEntities est une List<PlayerEntity> en 1.8.9 (il n'y a
           pas de getPlayers() renvoyant deja le type client) : on filtre donc
           sur le type avant de garder l'entree. */
        List<AbstractClientPlayerEntity> near = new ArrayList<AbstractClientPlayerEntity>();
        for (PlayerEntity raw : client.world.playerEntities) {
            if (!(raw instanceof AbstractClientPlayerEntity)) continue;
            AbstractClientPlayerEntity p = (AbstractClientPlayerEntity) raw;
            if (p == client.player) continue;
            if (p.isSpectator()) continue;
            if (client.player.distanceTo(p) > RANGE) continue;
            near.add(p);
        }

        if (near.isEmpty()) return;

        near.sort(Comparator.comparingDouble(new java.util.function.ToDoubleFunction<AbstractClientPlayerEntity>() {
            public double applyAsDouble(AbstractClientPlayerEntity p) {
                return client.player.distanceTo(p);
            }
        }));

        int line = this.y;
        int shown = Math.min(near.size(), MAX_ROWS);

        for (int i = 0; i < shown; i++) {
            PlayerEntity p = near.get(i);
            int dist = Math.round(client.player.distanceTo(p));
            int hp = Math.round(p.getHealth());

            // Le rouge signale ce qui est a portee de frappe, le blanc le
            // reste : la distance seule demanderait un calcul mental en
            // pleine action.
            int tint = dist <= 5 ? 0xE27C72 : this.color;

            /* Le pseudo passe en libelle sourd, la distance et la vie en
               valeur vive : sur une liste de joueurs proches, ce sont les
               NOMBRES qu'on parcourt — le nom sert a savoir de qui il
               s'agit une fois la cible reperee. */
            StyleHud.paire(context, this.x, line, p.getGameProfile().getName(),
                           dist + " m  " + hp + "\u2665", tint | 0xFF000000);
            line += StyleHud.hauteurLigne() + 1;
        }

        if (near.size() > shown) {
            StyleHud.ligne(context, this.x, line,
                           "+" + (near.size() - shown) + " autres", 0xFF8FA099);
        }
    }

    @Override
    public void tick() {
    }

    @Override
    public String getModId() {
        return "nametag";
    }
}
