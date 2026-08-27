package fr.evergreen.mods.mods;

import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import net.minecraft.entity.Entity;
import net.minecraft.entity.LivingEntity;
import net.minecraft.particle.ParticleEffect;
import net.minecraft.particle.ParticleTypes;

import java.util.HashMap;
import java.util.Map;

/**
 * Effet d'elimination : une gerbe de particules la ou une creature meurt.
 *
 * ------------------------------------------------------------------------
 * Detection sans mixin
 * ------------------------------------------------------------------------
 *
 * La methode habituelle serait un mixin sur LivingEntity.onDeath. On ne le
 * fait pas, pour la meme raison que pour l'ecran-titre : un mixin rate
 * empeche Minecraft de demarrer, et le risque est disproportionne pour une
 * decoration.
 *
 * A la place, on suit la sante des creatures proches d'un battement a
 * l'autre. Une entite dont la sante passe au-dessus de zero puis a zero
 * vient de mourir.
 *
 * Limite assumee : une creature qui disparait du champ suivi au moment
 * exact de sa mort ne declenche rien, et une entite retiree pour une autre
 * raison pourrait declencher a tort. Le cout d'une particule en trop ou en
 * moins est nul, celui d'un jeu qui refuse de demarrer ne l'est pas.
 *
 * ------------------------------------------------------------------------
 * Portee
 * ------------------------------------------------------------------------
 *
 * L'effet se declenche pour toute creature qui meurt a proximite, pas
 * seulement celles que le joueur a tuees : le client ne sait pas de facon
 * fiable qui a porte le coup fatal. C'est une approximation visible, mais
 * elle ne trompe personne — l'effet accompagne l'action.
 *
 * Portage 1.21 -> 1.8.9 : instanceof avec pattern (`instanceof LivingEntity
 * living`, Java 16+) remplace par un cast classique ; switch expression
 * remplacee par un switch classique — --release 8 n'accepte ni l'un ni
 * l'autre quel que soit le JDK utilise pour compiler.
 */
public class CosmeticKillEffectMod extends HudMod {

    /** Portee de surveillance, en blocs. Au-dela, l'effet serait invisible. */
    private static final double RANGE = 24.0;

    /** Nombre d'entites suivies au maximum, pour borner le travail par battement. */
    private static final int MAX_TRACKED = 200;

    /** Particules emises par elimination. */
    private static final int BURST = 12;

    /** Identifiant d'entite -> sante au battement precedent. */
    private final Map<Integer, Float> lastHealth = new HashMap<Integer, Float>();

    @Override
    public void tick() {
        CosmeticState.Piece piece = CosmeticState.get("kill");
        if (piece == null) {
            // Le mod peut etre actif sans piece equipee : on libere la carte
            // plutot que de la laisser grossir indefiniment.
            if (!lastHealth.isEmpty()) lastHealth.clear();
            return;
        }

        MinecraftClient client = MinecraftClient.getInstance();
        if (client.player == null || client.world == null) return;

        final ParticleEffect effect = particleFor(piece.style);

        int seen = 0;
        final Map<Integer, Float> current = new HashMap<Integer, Float>();

        for (Entity e : client.world.getEntities()) {
            if (seen >= MAX_TRACKED) break;
            if (!(e instanceof LivingEntity)) continue;
            LivingEntity living = (LivingEntity) e;
            if (e == client.player) continue;
            if (client.player.distanceTo(e) > RANGE) continue;

            seen++;
            final int id = e.getId();
            final float health = living.getHealth();
            current.put(id, health);

            final Float before = lastHealth.get(id);
            if (before != null && before > 0f && health <= 0f) {
                burst(client, e, effect);
            }
        }

        // Remplacement complet plutot que mise a jour : les entites sorties
        // de portee doivent quitter la carte, sinon elle croit sans fin au
        // fil d'une longue partie.
        lastHealth.clear();
        lastHealth.putAll(current);
    }

    private void burst(MinecraftClient client, Entity e, ParticleEffect effect) {
        for (int i = 0; i < BURST; i++) {
            // Vitesses tirees autour de zero : la gerbe s'ouvre dans toutes
            // les directions plutot que de monter en colonne.
            double vx = (Math.random() - 0.5) * 0.25;
            double vy = Math.random() * 0.25;
            double vz = (Math.random() - 0.5) * 0.25;

            client.world.addParticle(effect,
                e.getX(), e.getY() + 0.9, e.getZ(), vx, vy, vz);
        }
    }

    private static ParticleEffect particleFor(String style) {
        if (style == null) return ParticleTypes.CRIT;
        switch (style) {
            case "fire": case "dragon":   return ParticleTypes.FLAME;
            case "shadow":                return ParticleTypes.SOUL_FIRE_FLAME;
            case "ice": case "crystal":   return ParticleTypes.SNOWFLAKE;
            case "lightning": case "neon":return ParticleTypes.ELECTRIC_SPARK;
            case "sakura":                return ParticleTypes.CHERRY_LEAVES;
            case "mystic":                return ParticleTypes.ENCHANT;
            case "galaxy":                return ParticleTypes.PORTAL;
            case "ocean":                 return ParticleTypes.BUBBLE;
            case "nature": case "forest": case "emerald": return ParticleTypes.HAPPY_VILLAGER;
            case "cyber":                 return ParticleTypes.WAX_ON;
            default:                      return ParticleTypes.CRIT;
        }
    }

    /* Rien a dessiner a l'ecran : tout se passe dans le monde. */
    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
    }

    @Override
    public String getModId() {
        return "cosmetickill";
    }
}
