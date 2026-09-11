package fr.evergreen.mods.mods;

import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import net.minecraft.entity.player.ClientPlayerEntity;
import net.minecraft.client.particle.ParticleType;

/**
 * Cosmetiques a particules : aura, trainee, empreintes, aureole, compagnon.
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
 * Aureole et compagnon : des formations, pas un nuage
 * ------------------------------------------------------------------------
 *
 * Les deux tracent une FORME — un anneau, une orbite — avec des particules
 * placees en coordonnees locales au joueur puis tournees selon son `yaw`.
 * Une auréole est un cercle : l'emettre au hasard autour de la tete
 * donnerait un nuage, pas un halo.
 *
 * Les ailes sont passees par la meme technique avant d'etre modelees pour
 * de bon (voir WingsRenderer) : une fois la surface de rendu 1.8.9 relevee
 * sur le vrai jar mappe, la geometrie est devenue ecrivable sans deviner.
 * Elles ne sont donc plus emises ici — deux ailes superposees, l'une en
 * particules et l'autre en relief, ne se seraient pas fondues.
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
    private static final int HALO_EVERY = 3;
    private static final int PET_EVERY = 2;

    /** En deca, on considere que le joueur ne se deplace pas. */
    private static final double MOVE_THRESHOLD = 0.0025;

    /** Points de l'aureole. Huit suffisent a lire un cercle a ce rayon. */
    private static final int HALO_POINTS = 8;
    private static final double HALO_RADIUS = 0.38;
    private static final double HALO_HEIGHT = 2.15;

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
    private static ParticleType particleFor(String style) {
        if (style == null) return ParticleType.FIREWORK_SPARK;

        /* La moitie du catalogue vise des particules posterieures a la
           1.8.9 (END_ROD, SNOWFLAKE, CHERRY_LEAVES... toutes 1.13+). Chacune
           retombe ici sur la plus proche des quarante-deux que cette version
           connait : l'effet reste distinct d'un style a l'autre, ce qui est
           ce que le joueur a achete, meme si la forme exacte differe. */
        switch (style) {
            case "fire":      return ParticleType.FIRE;
            case "shadow":    return ParticleType.SMOKE_LARGE;
            case "ice":       return ParticleType.SNOW_SHOVEL;
            case "crystal":   return ParticleType.FIREWORK_SPARK;
            case "nature":    return ParticleType.HAPPY_VILLAGER;
            case "forest":    return ParticleType.TOWN_AURA;
            case "lightning": return ParticleType.CRIT_MAGIC;
            case "sakura":    return ParticleType.SPELL;
            case "mystic":    return ParticleType.ENCHANTMENT_TABLE;
            case "galaxy":    return ParticleType.NETHER_PORTAL;
            case "dragon":    return ParticleType.LAVA_DRIP;
            case "ocean":     return ParticleType.BUBBLE;
            case "neon":      return ParticleType.FIREWORK_SPARK;
            case "cyber":     return ParticleType.CRIT_MAGIC;
            case "rainbow":   return ParticleType.CRIT;
            case "emerald":   return ParticleType.HAPPY_VILLAGER;
            default:          return ParticleType.FIREWORK_SPARK;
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
        if (step != null && tick % STEP_EVERY == 0 && isMoving(p) && p.onGround) {
            emitAtFeet(client, p, particleFor(step.style));
        }

        // Aureole : anneau au-dessus de la tete, qui tourne sur lui-meme.
        CosmeticState.Piece halo = CosmeticState.get("head");
        if (halo != null && tick % HALO_EVERY == 0) {
            emitHalo(client, p, particleFor(halo.style));
        }

        // Compagnon : une lueur qui orbite a hauteur d'epaule.
        CosmeticState.Piece pet = CosmeticState.get("pet");
        if (pet != null && tick % PET_EVERY == 0) {
            emitPet(client, p, particleFor(pet.style));
        }
    }

    /* ------------------------------------------------------------------ */
    /* Formations orientees par le joueur                                   */
    /* ------------------------------------------------------------------ */

    /**
     * Place un point donne en coordonnees locales (u a droite, v en haut,
     * f vers l'avant) dans le monde, selon l'orientation du joueur.
     *
     * En 1.8.9, `yaw` est un champ public en degres, et l'axe des Z pointe
     * vers le sud : l'avant du joueur est donc (-sin, +cos) et sa droite
     * (+cos, +sin). Sans cette rotation, les ailes resteraient collees a
     * l'axe des X et tourneraient autour du joueur au lieu de le suivre.
     */
    private void emitLocal(MinecraftClient client, ClientPlayerEntity p,
                           ParticleType effect, double u, double v, double f) {
        double rad = Math.toRadians(p.yaw);
        double sin = Math.sin(rad);
        double cos = Math.cos(rad);

        double dx = u * cos - f * sin;
        double dz = u * sin + f * cos;

        client.world.addParticle(effect, p.x + dx, p.y + v, p.z + dz, 0, 0, 0);
    }

    /** Anneau au-dessus de la tete, decale a chaque emission. */
    private void emitHalo(MinecraftClient client, ClientPlayerEntity p, ParticleType effect) {
        double spin = (tick / (double) HALO_EVERY) * 0.22;

        // Un point sur deux, comme pour les ailes : l'anneau reste lisible
        // sans doubler le debit.
        for (int i = 0; i < HALO_POINTS; i += 2) {
            double angle = spin + (Math.PI * 2 * i / HALO_POINTS);
            emitLocal(client, p, effect,
                Math.cos(angle) * HALO_RADIUS,
                HALO_HEIGHT,
                Math.sin(angle) * HALO_RADIUS);
        }
    }

    /**
     * Compagnon : une seule particule par emission, sur une orbite lente.
     *
     * Une particule a la fois suffit a lire une presence qui accompagne le
     * joueur ; en emettre une gerbe donnerait une deuxieme aura, pas un
     * compagnon.
     */
    private void emitPet(MinecraftClient client, ClientPlayerEntity p, ParticleType effect) {
        double angle = (tick / (double) PET_EVERY) * 0.16;
        double bob = Math.sin(angle * 2.3) * 0.12;

        emitLocal(client, p, effect,
            Math.cos(angle) * 0.85,
            1.25 + bob,
            Math.sin(angle) * 0.85);
    }

    /* Position et vitesse sont des CHAMPS publics en 1.8.9 (x/y/z,
       velocityX/Y/Z) : ni getX()/getY()/getZ(), ni getVelocity() renvoyant un
       Vec3d, ni onGround en accesseur — tous introduits bien plus tard. */
    private static boolean isMoving(ClientPlayerEntity p) {
        double vx = p.velocityX;
        double vz = p.velocityZ;
        return (vx * vx + vz * vz) > MOVE_THRESHOLD;
    }

    private void emitRing(MinecraftClient client, ClientPlayerEntity p, ParticleType effect) {
        // Trois points repartis sur le cercle, decales a chaque emission :
        // l'anneau se dessine progressivement au lieu de clignoter.
        final int points = 3;
        double phase = (tick / (double) AURA_EVERY) * 0.35;

        for (int i = 0; i < points; i++) {
            double angle = phase + (Math.PI * 2 * i / points);
            double radius = 0.8;
            client.world.addParticle(effect,
                p.x + Math.cos(angle) * radius,
                p.y + 0.9 + Math.sin(phase * 1.7) * 0.25,
                p.z + Math.sin(angle) * radius,
                0, 0.01, 0);
        }
    }

    private void emitBehind(MinecraftClient client, ClientPlayerEntity p, ParticleType effect) {
        // Emission a l'oppose du deplacement, pour que la trainee suive
        // reellement plutot que d'entourer le joueur.
        client.world.addParticle(effect,
            p.x - p.velocityX * 2, p.y + 0.4, p.z - p.velocityZ * 2,
            -p.velocityX * 0.2, 0.02, -p.velocityZ * 0.2);
    }

    private void emitAtFeet(MinecraftClient client, ClientPlayerEntity p, ParticleType effect) {
        client.world.addParticle(effect,
            p.x, p.y + 0.05, p.z,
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
