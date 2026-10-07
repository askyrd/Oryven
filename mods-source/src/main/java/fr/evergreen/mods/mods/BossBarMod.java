package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import net.minecraft.entity.Entity;
import net.minecraft.entity.LivingEntity;

/**
 * Recapitulatif chiffre de la sante du boss en cours.
 *
 * La barre native indique une progression visuelle sans valeur. Face a un
 * boss a plusieurs phases, savoir qu'il reste 12 % change la decision de
 * rester ou de fuir.
 *
 * ------------------------------------------------------------------------
 * Version reduite par rapport a la 1.21 — et pourquoi
 * ------------------------------------------------------------------------
 *
 * La version 1.21 lisait la liste des barres de boss du jeu
 * (BossBarHud.bossBars, via un accesseur de mixin) et affichait une ligne
 * par barre, teintee de la couleur choisie par le serveur. Rien de tout
 * cela n'existe en 1.8.9 :
 *
 *  - le systeme generique de barres de boss — plusieurs barres simultanees,
 *    couleurs, styles, la commande /bossbar — est une addition de la 1.9 ;
 *  - avant, seuls le Dragon de l'Ender et le Wither affichaient une barre,
 *    tenue dans une structure statique unique (un nom, un pourcentage),
 *    sans notion de couleur ni de barres multiples.
 *
 * Ce mod affiche donc UNE ligne, sans couleur de barre : le maximum de ce
 * que cette version du jeu peut fournir.
 *
 * ------------------------------------------------------------------------
 * Pourquoi lire l'entite plutot que la structure de barre du jeu
 * ------------------------------------------------------------------------
 *
 * La voie directe serait de lire cette structure statique 1.8.9. Elle est
 * ecartee : son nom exact sous les mappings Yarn de LegacyFabric n'est pas
 * verifiable depuis l'environnement qui a ecrit ce fichier, et le deviner
 * ferait echouer la compilation de TOUT le jar — donc des quarante-deux
 * autres mods qui, eux, fonctionnent.
 *
 * La reflexion ne reglerait rien : Fabric remappe les references de classes
 * a l'execution, mais pas les chaines de caracteres. Un Class.forName() sur
 * un nom Yarn marcherait en developpement et echouerait sur le jar remappe,
 * ce qui est pire qu'une erreur de compilation — un echec silencieux, en
 * production seulement.
 *
 * On lit donc l'entite elle-meme, avec exactement les memes appels que
 * CosmeticKillEffectMod et NametagMod, deja en service : parcours de
 * client.world.getLoadedEntities(), getHealth(), getMaxHealth(), distanceTo().
 * Aucun nom de classe nouveau, aucune hypothese neuve.
 *
 * ------------------------------------------------------------------------
 * Comment un boss est reconnu, et la limite que cela impose
 * ------------------------------------------------------------------------
 *
 * Par sa sante maximale. En 1.8.9 vanilla, le Dragon de l'Ender monte a 200
 * et le Wither a 300 ; la creature ordinaire la plus resistante est le
 * Golem de fer, a 100. Un seuil a BOSS_MIN_HEALTH separe donc proprement
 * les deux groupes.
 *
 * Limite assumee : un serveur qui donne 400 points de vie a une creature
 * quelconque la verrait apparaitre ici comme un boss. C'est faux, mais sans
 * consequence — une ligne de texte en trop, jamais un plantage — et
 * l'alternative (identifier le type d'entite par son nom de classe) tombe
 * exactement dans le piege du remappage decrit plus haut.
 */
public class BossBarMod extends HudMod {

    /**
     * Seuil de sante maximale au-dela duquel une creature est traitee comme
     * un boss. Entre le Golem de fer (100) et le Dragon (200).
     */
    private static final float BOSS_MIN_HEALTH = 150f;

    /** Portee de recherche, en blocs. Au-dela, le boss n'est pas a l'ecran. */
    private static final double RANGE = 128.0;

    /** Borne le travail par image : on ne parcourt jamais tout le monde. */
    private static final int MAX_SCANNED = 300;

    public BossBarMod() {
        this.x = 400;
        this.y = 25;
        this.color = 0xB4D4A8;
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.options != null && client.options.hudHidden) return;

        final float bossHealth = vieBoss;
        final float bossMax = vieMaxBoss;
        if (bossMax <= 0f) return;

        double part = bossMax > 0f ? bossHealth / bossMax : 0;
        int pct = (int) Math.round(part * 100);

        /* Une barre, enfin : ce mod s'appelle « bossbar », et il affichait
           une ligne de texte. La barre est large — c'est le seul affichage
           du HUD qui suit un combat en cours, et on la regarde de loin. */
        StyleHud.barre(context, this.x, this.y, opt("largeur", 90), "Boss", part,
                       Math.round(bossHealth) + " / " + Math.round(bossMax),
                       StyleHud.selonSeuil(pct, 50, 25));
    }

    /* Prepare par tick(), dessine par render().
     *
     * La recherche du boss parcourait les entites chargees a chaque IMAGE,
     * avec un distanceTo() par candidat — jusqu'a MAX_SCANNED entites,
     * soixante fois par seconde. C'est le genre de cout qui ne se voit nulle
     * part dans le code et se voit tout de suite dans le compteur d'images.
     *
     * La vie d'un boss change au rythme du jeu : tick() suffit, et
     * l'affichage ne peut pas etre en retard de plus d'un vingtieme de
     * seconde. */
    private float vieBoss = 0f;
    private float vieMaxBoss = 0f;

    @Override
    public void tick() {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.player == null || client.world == null) {
            vieBoss = 0f;
            vieMaxBoss = 0f;
            return;
        }

        LivingEntity boss = null;
        float bossHealth = 0f;
        float bossMax = 0f;

        int scanned = 0;
        for (Entity e : client.world.getLoadedEntities()) {
            if (scanned >= MAX_SCANNED) break;
            scanned++;

            if (!(e instanceof LivingEntity)) continue;
            if (e == client.player) continue;

            LivingEntity living = (LivingEntity) e;
            float max = living.getMaxHealth();
            /* Le seuil separe un boss d'un golem de fer. Il depend
               entierement du serveur : certains donnent cinq cents points
               de vie a des monstres ordinaires. */
            if (max < opt("seuil", (int) BOSS_MIN_HEALTH)) continue;

            // Un boss deja mort ne doit pas rester affiche a 0 % pendant
            // toute son animation de disparition.
            float health = living.getHealth();
            if (health <= 0f) continue;

            if (client.player.distanceTo(e) > RANGE) continue;

            // Le plus proche gagne : avec deux boss en vue — cas rare mais
            // possible sur un serveur — afficher celui qu'on combat
            // vraisemblablement est plus utile qu'afficher le premier venu.
            if (boss == null || client.player.distanceTo(e) < client.player.distanceTo(boss)) {
                boss = living;
                bossHealth = health;
                bossMax = max;
            }
        }

        if (boss == null) {
            vieBoss = 0f;
            vieMaxBoss = 0f;
        } else {
            vieBoss = bossHealth;
            vieMaxBoss = bossMax;
        }
    }


    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.curseur("largeur", "Largeur de la barre",
                "En pixels de HUD, avant l'echelle", 40, 200, 10, 90),
            Reglage.curseur("seuil", "Vie minimale d'un boss",
                "En dessous, la creature n'est pas suivie", 50, 400, 25, 150));
    }

    @Override
    public String getModId() {
        return "bossbar";
    }
}
