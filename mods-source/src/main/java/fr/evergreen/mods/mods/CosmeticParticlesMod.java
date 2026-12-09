package fr.evergreen.mods.mods;

import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import fr.evergreen.mods.CosmeticLibrary;
import fr.evergreen.mods.EverGreenPresence;
import net.minecraft.entity.player.ClientPlayerEntity;
import net.minecraft.entity.player.PlayerEntity;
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
    private static final int ANIM_EVERY = 2;

    /** En deca, on considere que le joueur ne se deplace pas. */
    private static final double MOVE_THRESHOLD = 0.0025;

    /** Au-dela, une particule ne se distingue plus : inutile de la payer. */
    private static final double PORTEE = 24.0;

    /** Plafond de joueurs decores par battement, quelle que soit l'affluence. */
    private static final int MAX_AUTRES = 12;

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
    public static ParticleType particleFor(String style) {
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
            case "ocean":     return ParticleType.WATER; // BUBBLE meurt hors de l eau
            case "neon":      return ParticleType.FIREWORK_SPARK;
            case "cyber":     return ParticleType.CRIT_MAGIC;
            case "rainbow":   return ParticleType.CRIT;
            case "emerald":   return ParticleType.HAPPY_VILLAGER;
            default:          return ParticleType.FIREWORK_SPARK;
        }
    }

    /**
     * Style porte par un joueur a un emplacement, ou null.
     *
     * Deux sources, comme pour la cape et les ailes. Pour soi, le fichier que
     * le launcher vient d'ecrire — immediat, sans reseau. Pour les autres, ce
     * qu'ils ont annonce sur le canal de presence, traduit en style par la
     * bibliotheque : c'est le style, et non l'identifiant, qui choisit la
     * particule.
     */
    private static String styleDe(MinecraftClient client, PlayerEntity p, String slot) {
        if (p == client.player) {
            CosmeticState.Piece piece = CosmeticState.get(slot);
            return piece == null ? null : piece.style;
        }
        if (p.getGameProfile() == null) return null;
        String id = EverGreenPresence.wornBy(p.getGameProfile().getId(), slot);
        return id == null ? null : CosmeticLibrary.style(id);
    }

    /** Effets d'un joueur, soi-meme ou un autre. */
    private void effetsDe(MinecraftClient client, PlayerEntity p) {
        // Aura : anneau lent autour du joueur.
        String aura = styleDe(client, p, "aura");
        /* Le debit decide du cout : une aura emise a chaque image
           fait chuter le nombre d'images en quelques secondes. Le
           reglage ne change donc pas qu'un gout — c'est le seul
           levier sur ce que les cosmetiques coutent. */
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
        if (step != null && tick % STEP_EVERY == 0 && isMoving(p) && p.onGround) {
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
         * compagnon, la trainee derriere. Une cinquieme forme qui ressemble
         * aux precedentes ne serait qu'une aura de plus, et le joueur aurait
         * paye deux fois la meme chose.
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
        final MinecraftClient client = MinecraftClient.getInstance();
        if (client.player == null || client.world == null) return;

        tick++;
        final ClientPlayerEntity moi = client.player;

        effetsDe(client, moi);

        /* Les autres porteurs d'EverGreen. Deux bornes, parce qu'un serveur
           peut en compter cent : au-dela de PORTEE le joueur est de toute
           facon trop loin pour qu'on distingue une particule, et MAX_AUTRES
           plafonne le cout par battement quoi qu'il arrive. Sans ces bornes,
           une place de spawn bondee ferait chuter le nombre d'images —
           exactement ce qu'un client de jeu doit eviter. */
        /* La bascule « Voir ceux des autres joueurs » etait declaree et
           offerte, et PERSONNE ne la lisait : la decocher ne faisait rien.
           Les siennes restent visibles dans tous les cas — c'est ce que
           l'intitule du reglage promet, et c'est pour cela que ce test vient
           APRES effetsDe(client, moi). */
        if (!opt("autres", true)) return;

        java.util.List<PlayerEntity> joueurs = client.world.playerEntities;
        if (joueurs == null) return;

        /* Le CURSEUR, et non la constante : meme defaut que la bascule
           ci-dessus. PORTEE ne sert plus que de valeur par defaut. */
        final double portee = opt("portee", (int) PORTEE);

        int decores = 0;
        for (int i = 0; i < joueurs.size() && decores < MAX_AUTRES; i++) {
            PlayerEntity autre = joueurs.get(i);
            if (autre == null || autre == moi) continue;

            /* Distance calculee sur les champs x/y/z, publics en 1.8.9, plutot
               que par un accesseur dont le nom n'est pas confirme. */
            double dx = autre.x - moi.x, dy = autre.y - moi.y, dz = autre.z - moi.z;
            if (dx * dx + dy * dy + dz * dz > portee * portee) continue;

            effetsDe(client, autre);
            decores++;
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
    private void emitLocal(MinecraftClient client, PlayerEntity p,
                           ParticleType effect, double u, double v, double f) {
        double rad = Math.toRadians(p.yaw);
        double sin = Math.sin(rad);
        double cos = Math.cos(rad);

        double dx = u * cos - f * sin;
        double dz = u * sin + f * cos;

        client.world.addParticle(effect, p.x + dx, p.y + v, p.z + dz, 0, 0, 0);
    }

    /** Anneau au-dessus de la tete, decale a chaque emission. */
    private void emitHalo(MinecraftClient client, PlayerEntity p, ParticleType effect) {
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
    private void emitPet(MinecraftClient client, PlayerEntity p, ParticleType effect) {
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
    private static boolean isMoving(PlayerEntity p) {
        /* Le deplacement du dernier battement, et non la vitesse : celle des
           AUTRES joueurs n'est pas transmise au client (le serveur envoie
           des positions), elle reste a zero, et leurs trainees comme leurs
           empreintes ne sortaient jamais. Pour soi, les deux se valent. */
        double vx = p.x - p.prevX;
        double vz = p.z - p.prevZ;
        return (vx * vx + vz * vz) > MOVE_THRESHOLD;
    }

    /**
     * Spirale ascendante : deux brins opposes qui montent le long du joueur.
     *
     * Deux et non un : un brin seul se lit comme une particule perdue qui
     * derive, deux en vis-a-vis dessinent une forme. Et la hauteur repart de
     * zero a chaque tour, ce qui donne une montee continue plutot qu'un
     * point qui monte puis disparait.
     */
    private void emitSpirale(MinecraftClient client, PlayerEntity p, ParticleType effect) {
        double phase = (tick / (double) ANIM_EVERY) * 0.30;

        /* Le modulo ramene la hauteur dans [0, 2) : le brin recommence en
           bas des qu'il depasse la tete. */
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

    private void emitRing(MinecraftClient client, PlayerEntity p, ParticleType effect) {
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

    private void emitBehind(MinecraftClient client, PlayerEntity p, ParticleType effect) {
        // Emission a l'oppose du deplacement, pour que la trainee suive
        // reellement plutot que d'entourer le joueur.
        client.world.addParticle(effect,
            p.x - p.velocityX * 2, p.y + 0.4, p.z - p.velocityZ * 2,
            -p.velocityX * 0.2, 0.02, -p.velocityZ * 0.2);
    }

    private void emitAtFeet(MinecraftClient client, PlayerEntity p, ParticleType effect) {
        client.world.addParticle(effect,
            p.x, p.y + 0.05, p.z,
            0, 0.01, 0);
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
