package fr.evergreen.mods.mods;

import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import net.minecraft.entity.player.ClientPlayerEntity;
import net.minecraft.particle.ParticleEffect;
import net.minecraft.particle.ParticleTypes;
import net.minecraft.util.math.Vec3d;

/**
 * Cosmetiques a particules : aura, trainee, empreintes.
 *
 * ------------------------------------------------------------------------
 * Pourquoi des particules du jeu plutot qu'un rendu propre
 * ------------------------------------------------------------------------
 *
 * Minecraft dispose deja d'une trentaine de types de particules, avec leur
 * rendu, leur eclairage et leur integration au brouillard. Les reutiliser
 * donne un resultat coherent avec le reste du jeu, sans ecrire une seule
 * ligne de rendu.
 *
 * L'alternative — dessiner ses propres particules — demanderait un
 * gestionnaire de cycle de vie, un tri par profondeur et une gestion de la
 * transparence. Beaucoup de travail pour un resultat qui jurerait avec le
 * jeu.
 *
 * Chaque style est donc associe a la particule existante qui s'en rapproche
 * le plus. Le rendu n'est pas exactement celui de l'icone de la boutique :
 * c'est la contrepartie assumee de cette approche, et elle vaut mieux qu'un
 * effet qui detonnerait.
 *
 * ------------------------------------------------------------------------
 * Debit
 * ------------------------------------------------------------------------
 *
 * Les particules sont emises quelques fois par seconde, pas a chaque image.
 * Une aura emettant a soixante images par seconde saturerait le rendu et
 * ferait chuter le nombre d'images en quelques secondes — l'inverse de ce
 * qu'un joueur attend d'un client de jeu.
 *
 * Portage 1.21 -> 1.8.9 : ClientPlayerEntity vient de
 * net.minecraft.entity.player, pas client.network (voir le commentaire de
 * ModManager sur ArmorStatusMod — meme correction, confirmee par le premier
 * vrai build Gradle). Switch expressions (Java 14+) remplacees par des
 * switch classiques.
 */
public class CosmeticParticlesMod extends HudMod {

    /** Un battement sur trois : vingt battements par seconde donnent 6 emissions. */
    private static final int AURA_EVERY = 3;
    private static final int TRAIL_EVERY = 2;
    private static final int STEP_EVERY = 6;

    /** En deca, on considere que le joueur ne se deplace pas. */
    private static final double MOVE_THRESHOLD = 0.0025;

    private int tick = 0;

    public CosmeticParticlesMod() {
        this.x = 10;
        this.y = 460;
    }

    /**
     * Particule correspondant a un style.
     *
     * Le style vient du catalogue (emerald, fire, ice...). Un style inconnu
     * — parce que la boutique en a gagne un que le mod ne connait pas encore
     * — retombe sur une particule neutre plutot que de ne rien afficher :
     * le joueur a paye pour un effet, il doit en voir un.
     */
    private static ParticleEffect particleFor(String style) {
        if (style == null) return ParticleTypes.END_ROD;

        switch (style) {
            case "fire":      return ParticleTypes.FLAME;
            case "shadow":    return ParticleTypes.SOUL_FIRE_FLAME;
            case "ice":       return ParticleTypes.SNOWFLAKE;
            case "crystal":   return ParticleTypes.END_ROD;
            case "nature":    return ParticleTypes.HAPPY_VILLAGER;
            case "forest":    return ParticleTypes.COMPOSTER;
            case "lightning": return ParticleTypes.ELECTRIC_SPARK;
            case "sakura":    return ParticleTypes.CHERRY_LEAVES;
            case "mystic":    return ParticleTypes.ENCHANT;
            case "galaxy":    return ParticleTypes.PORTAL;
            case "dragon":    return ParticleTypes.DRIPPING_LAVA;
            case "ocean":     return ParticleTypes.BUBBLE;
            case "neon":      return ParticleTypes.GLOW;
            case "cyber":     return ParticleTypes.WAX_ON;
            case "rainbow":   return ParticleTypes.CRIT;
            case "emerald":   return ParticleTypes.HAPPY_VILLAGER;
            default:          return ParticleTypes.END_ROD;
        }
    }

    @Override
    public void tick() {
        final MinecraftClient client = MinecraftClient.getInstance();
        if (client.player == null || client.world == null) return;

        tick++;
        final ClientPlayerEntity p = client.player;

        // Aura : anneau lent autour du joueur.
        CosmeticState.Piece aura = CosmeticState.get("aura");
        if (aura != null && tick % AURA_EVERY == 0) {
            emitRing(client, p, particleFor(aura.style));
        }

        // Trainee : seulement en deplacement, sinon elle s'accumule sur place
        // et devient une flaque de particules.
        CosmeticState.Piece trail = CosmeticState.get("trail");
        if (trail != null && tick % TRAIL_EVERY == 0 && isMoving(p)) {
            emitBehind(client, p, particleFor(trail.style));
        }

        // Empreintes : au sol uniquement. En vol ou en nage, des empreintes
        // n'auraient aucun sens.
        CosmeticState.Piece step = CosmeticState.get("footstep");
        if (step != null && tick % STEP_EVERY == 0 && isMoving(p) && p.isOnGround()) {
            emitAtFeet(client, p, particleFor(step.style));
        }
    }

    private static boolean isMoving(ClientPlayerEntity p) {
        Vec3d v = p.getVelocity();
        if (v == null) return false;
        return v.horizontalLengthSquared() > MOVE_THRESHOLD;
    }

    private void emitRing(MinecraftClient client, ClientPlayerEntity p, ParticleEffect effect) {
        // Trois points repartis sur le cercle, decales a chaque emission :
        // l'anneau se dessine progressivement au lieu de clignoter.
        final int points = 3;
        double phase = (tick / (double) AURA_EVERY) * 0.35;

        for (int i = 0; i < points; i++) {
            double angle = phase + (Math.PI * 2 * i / points);
            double radius = 0.8;
            client.world.addParticle(effect,
                p.getX() + Math.cos(angle) * radius,
                p.getY() + 0.9 + Math.sin(phase * 1.7) * 0.25,
                p.getZ() + Math.sin(angle) * radius,
                0, 0.01, 0);
        }
    }

    private void emitBehind(MinecraftClient client, ClientPlayerEntity p, ParticleEffect effect) {
        Vec3d v = p.getVelocity();
        if (v == null) return;

        // Emission a l'oppose du deplacement, pour que la trainee suive
        // reellement plutot que d'entourer le joueur.
        client.world.addParticle(effect,
            p.getX() - v.x * 2, p.getY() + 0.4, p.getZ() - v.z * 2,
            -v.x * 0.2, 0.02, -v.z * 0.2);
    }

    private void emitAtFeet(MinecraftClient client, ClientPlayerEntity p, ParticleEffect effect) {
        client.world.addParticle(effect,
            p.getX(), p.getY() + 0.05, p.getZ(),
            0, 0.01, 0);
    }

    /* Aucun affichage a l'ecran : tout se passe dans le monde. */
    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
    }

    @Override
    public String getModId() {
        return "cosmeticfx";
    }
}
