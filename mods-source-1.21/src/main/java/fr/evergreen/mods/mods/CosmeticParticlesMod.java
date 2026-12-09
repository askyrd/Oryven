package fr.evergreen.mods.mods;

import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import java.util.List;
import net.minecraft.entity.player.PlayerEntity;
import fr.evergreen.mods.EverGreenPresence;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.network.ClientPlayerEntity;
import net.minecraft.client.render.RenderTickCounter;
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
 * Une aura emettant a 60 images par seconde saturerait le rendu et ferait
 * chuter le nombre d'images en quelques secondes — l'inverse de ce qu'un
 * joueur attend d'un client de jeu.
 */
public class CosmeticParticlesMod extends HudMod {

    /** Un battement sur trois : vingt battements par seconde donnent 6 emissions. */
    private static final int AURA_EVERY = 3;
    private static final int TRAIL_EVERY = 2;
    private static final int STEP_EVERY = 6;
    private static final int HALO_EVERY = 3;
    private static final int PET_EVERY = 2;
    private static final int ANIM_EVERY = 2;

    /** En deca, on considere que le joueur ne se deplace pas. */
    private static final double MOVE_THRESHOLD = 0.0025;

    private static final int HALO_POINTS = 8;
    private static final double HALO_RADIUS = 0.38;
    private static final double HALO_HEIGHT = 2.15;

    /** Au-dela, une particule n'est de toute facon plus distinguable. */
    private static final double PORTEE = 24.0;

    /** Plafond par battement : une place de spawn bondee ne doit pas couter
        cent emissions par joueur visible. */
    private static final int MAX_AUTRES = 12;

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
     *
     * PUBLIQUE parce que l'emote s'en sert aussi : elle emprunte la meme
     * grammaire de styles. Recopier la table des seize aurait garanti que les
     * deux divergent des le premier style ajoute — une emote « Sakura » sans
     * petales, et rien pour le signaler.
     */
    public static ParticleEffect particleFor(String style) {
        if (style == null) return ParticleTypes.END_ROD;

        return switch (style) {
            case "fire"      -> ParticleTypes.FLAME;
            case "shadow"    -> ParticleTypes.SOUL_FIRE_FLAME;
            case "ice"       -> ParticleTypes.SNOWFLAKE;
            case "crystal"   -> ParticleTypes.END_ROD;
            case "nature"    -> ParticleTypes.HAPPY_VILLAGER;
            case "forest"    -> ParticleTypes.COMPOSTER;
            case "lightning" -> ParticleTypes.ELECTRIC_SPARK;
            case "sakura"    -> ParticleTypes.CHERRY_LEAVES;
            case "mystic"    -> ParticleTypes.ENCHANT;
            case "galaxy"    -> ParticleTypes.PORTAL;
            case "dragon"    -> ParticleTypes.DRIPPING_LAVA;
            case "ocean"     -> ParticleTypes.SPLASH; // BUBBLE meurt hors de l eau
            case "neon"      -> ParticleTypes.GLOW;
            case "cyber"     -> ParticleTypes.WAX_ON;
            case "rainbow"   -> ParticleTypes.CRIT;
            case "emerald"   -> ParticleTypes.HAPPY_VILLAGER;
            default          -> ParticleTypes.END_ROD;
        };
    }

    /**
     * Le style porte par un joueur a cet emplacement, ou null.
     *
     * Deux sources, comme pour la cape et les ailes. Pour SOI, le fichier que
     * le launcher vient d'ecrire : immediat, sans reseau. Pour les AUTRES, ce
     * qu'ils ont annonce sur le canal de presence.
     *
     * Le style est la part de l'identifiant qui suit le point —
     * « particles.sakura » donne « sakura ». On ne s'en sert que pour choisir
     * une particule dans une table fermee : un style inconnu retombe sur la
     * particule neutre, il ne construit aucun chemin.
     */
    private static String styleDe(MinecraftClient client, PlayerEntity p, String slot) {
        if (p == client.player) {
            CosmeticState.Piece piece = CosmeticState.get(slot);
            return piece == null ? null : piece.style();
        }
        if (p.getGameProfile() == null) return null;
        String id = EverGreenPresence.wornBy(p.getGameProfile().id(), slot);
        if (id == null) return null;
        int point = id.indexOf('.');
        return point > 0 && point + 1 < id.length() ? id.substring(point + 1) : null;
    }

    /** Les effets d'un joueur — soi-meme ou un autre. */
    private void effetsDe(MinecraftClient client, PlayerEntity p) {
        // Aura : anneau lent autour du joueur.
        String aura = styleDe(client, p, "aura");
        /* Le debit decide du cout : une aura emise a chaque image fait
           chuter le nombre d'images en quelques secondes. Le reglage ne
           change donc pas qu'un gout — c'est le seul levier sur ce que
           les cosmetiques coutent. */
        final int d = Math.max(1, Math.round(AURA_EVERY * 100f / opt("debit", 100)));
        if (aura != null && tick % d == 0) {
            emitRing(client, p, particleFor(aura));
        }

        // Trainee : seulement en deplacement, sinon elle s'accumule sur place
        // et devient une flaque de particules.
        String trail = styleDe(client, p, "trail");
        if (trail != null && tick % TRAIL_EVERY == 0 && isMoving(p)) {
            emitBehind(client, p, particleFor(trail));
        }

        // Empreintes : au sol uniquement. En vol ou en nage, des empreintes
        // n'auraient aucun sens.
        String step = styleDe(client, p, "footstep");
        if (step != null && tick % STEP_EVERY == 0 && isMoving(p) && p.isOnGround()) {
            emitAtFeet(client, p, particleFor(step));
        }

        // Aureole : anneau au-dessus de la tete, qui tourne sur lui-meme.
        String halo = styleDe(client, p, "head");
        if (halo != null && tick % HALO_EVERY == 0) {
            emitHalo(client, p, particleFor(halo));
        }

        // Compagnon : une lueur qui orbite a hauteur d'epaule.
        String pet = styleDe(client, p, "pet");
        if (pet != null && tick % PET_EVERY == 0) {
            emitPet(client, p, particleFor(pet));
        }

        /* Animation : une spirale qui monte le long du joueur.
         *
         * Elle devait se distinguer des quatre autres formes deja emises —
         * l'anneau de l'aura, l'anneau haut de l'aureole, l'orbite du
         * compagnon, la trainee derriere. Une cinquieme forme qui leur
         * ressemble ne serait qu'une aura de plus, et le joueur aurait paye
         * deux fois la meme chose.
         *
         * La montee la rend reconnaissable au premier coup d'oeil : c'est la
         * seule qui parcourt la hauteur du corps. */
        String anim = styleDe(client, p, "animation");
        if (anim != null && tick % ANIM_EVERY == 0) {
            emitSpirale(client, p, particleFor(anim));
        }
    }

    @Override
    public void tick() {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.player == null || client.world == null) return;

        tick++;
        final ClientPlayerEntity moi = client.player;

        effetsDe(client, moi);

        /* Les autres porteurs d'EverGreen.
         *
         * Cette boucle n'existait pas : la 1.21 ne decorait que soi-meme, et
         * un joueur qui achetait une aura etait le seul a la voir. Le canal
         * de presence porte pourtant deja ce qu'ils equipent — il ne manquait
         * que de le lire.
         *
         * Deux bornes, parce qu'un serveur peut compter cent joueurs :
         * au-dela de PORTEE la particule n'est plus distinguable, et
         * MAX_AUTRES plafonne le cout par battement quoi qu'il arrive. Sans
         * elles, une place de spawn bondee ferait chuter le nombre d'images —
         * exactement ce qu'un client de jeu doit eviter. */
        /* « Voir ceux des autres joueurs » : la 1.8.9 offrait la bascule — sans
           la lire — et cet arbre ne l'offrait pas du tout. Elle est desormais
           declaree ET lue des deux cotes. Les siennes restent visibles dans
           tous les cas, d'ou ce test APRES effetsDe(client, moi). */
        if (!opt("autres", true)) return;

        List<? extends PlayerEntity> joueurs = client.world.getPlayers();
        if (joueurs == null) return;

        final double portee = opt("portee", (int) PORTEE);

        int decores = 0;
        for (int i = 0; i < joueurs.size() && decores < MAX_AUTRES; i++) {
            PlayerEntity autre = joueurs.get(i);
            if (autre == null || autre == moi) continue;
            if (autre.squaredDistanceTo(moi) > portee * portee) continue;

            effetsDe(client, autre);
            decores++;
        }
    }

    private static boolean isMoving(PlayerEntity p) {
        Vec3d v = p.getVelocity();
        if (v == null) return false;
        return v.horizontalLengthSquared() > MOVE_THRESHOLD;
    }

    private void emitRing(MinecraftClient client, PlayerEntity p, ParticleEffect effect) {
        // Trois points repartis sur le cercle, decales a chaque emission :
        // l'anneau se dessine progressivement au lieu de clignoter.
        final int points = 3;
        double phase = (tick / (double) AURA_EVERY) * 0.35;

        for (int i = 0; i < points; i++) {
            double angle = phase + (Math.PI * 2 * i / points);
            double radius = 0.8;
            client.world.addParticleClient(effect,
                p.getX() + Math.cos(angle) * radius,
                p.getY() + 0.9 + Math.sin(phase * 1.7) * 0.25,
                p.getZ() + Math.sin(angle) * radius,
                0, 0.01, 0);
        }
    }

    private void emitBehind(MinecraftClient client, PlayerEntity p, ParticleEffect effect) {
        Vec3d v = p.getVelocity();
        if (v == null) return;

        // Emission a l'oppose du deplacement, pour que la trainee suive
        // reellement plutot que d'entourer le joueur.
        client.world.addParticleClient(effect,
            p.getX() - v.x * 2, p.getY() + 0.4, p.getZ() - v.z * 2,
            -v.x * 0.2, 0.02, -v.z * 0.2);
    }

    private void emitAtFeet(MinecraftClient client, PlayerEntity p, ParticleEffect effect) {
        client.world.addParticleClient(effect,
            p.getX(), p.getY() + 0.05, p.getZ(),
            0, 0.01, 0);
    }

    /**
     * Emission dans le repere du joueur : u a sa droite, v au-dessus de ses
     * pieds, f devant lui.
     *
     * Sans cette rotation, l'aureole et le compagnon resteraient orientes
     * vers le nord quel que soit le sens du joueur — l'orbite d'un compagnon
     * se lirait alors comme un aller-retour au lieu d'un tour.
     */
    private void emitLocal(MinecraftClient client, PlayerEntity p,
                           ParticleEffect effect, double u, double v, double f) {
        double rad = Math.toRadians(p.getYaw());
        double sin = Math.sin(rad);
        double cos = Math.cos(rad);

        double dx = u * cos - f * sin;
        double dz = u * sin + f * cos;

        client.world.addParticleClient(effect,
            p.getX() + dx, p.getY() + v, p.getZ() + dz, 0, 0, 0);
    }

    private void emitHalo(MinecraftClient client, PlayerEntity p, ParticleEffect effect) {
        double spin = (tick / (double) HALO_EVERY) * 0.22;

        // Un point sur deux : l'anneau reste lisible sans doubler le debit.
        for (int i = 0; i < HALO_POINTS; i += 2) {
            double angle = spin + (Math.PI * 2 * i / HALO_POINTS);
            emitLocal(client, p, effect,
                Math.cos(angle) * HALO_RADIUS,
                HALO_HEIGHT,
                Math.sin(angle) * HALO_RADIUS);
        }
    }

    private void emitPet(MinecraftClient client, PlayerEntity p, ParticleEffect effect) {
        double angle = (tick / (double) PET_EVERY) * 0.16;
        double bob = Math.sin(angle * 2.3) * 0.12;

        emitLocal(client, p, effect,
            Math.cos(angle) * 0.85,
            1.25 + bob,
            Math.sin(angle) * 0.85);
    }

    private void emitSpirale(MinecraftClient client, PlayerEntity p, ParticleEffect effect) {
        double phase = (tick / (double) ANIM_EVERY) * 0.30;

        /* Le modulo ramene la hauteur dans [0, 2) : le brin recommence en bas
           des qu'il depasse la tete. */
        double hauteur = (phase * 0.16) % 2.0;
        double rayon = 0.55;

        for (int i = 0; i < 2; i++) {
            double angle = phase + Math.PI * i;
            emitLocal(client, p, effect,
                Math.cos(angle) * rayon,
                hauteur,
                Math.sin(angle) * rayon);
        }
    }

    /* Aucun affichage a l'ecran : tout se passe dans le monde. */
    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
    }

    /** Agit par mixin : rien a placer, rien a teinter. */
    @Override
    public boolean dessine() {
        return false;
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.curseur("debit", "Densite des particules",
                "En pourcents. Plus bas, moins d'effets a l'image", 25, 200, 25, 100),
            Reglage.bascule("autres", "Voir ceux des autres joueurs",
                "Les tiens restent visibles dans tous les cas", true),
            Reglage.curseur("portee", "Portee",
                "En blocs. Au-dela, une particule ne se distingue plus", 8, 48, 4, 24));
    }

    @Override
    public String getModId() {
        return "cosmeticfx";
    }
}
