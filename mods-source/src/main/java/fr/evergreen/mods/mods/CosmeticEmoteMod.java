package fr.evergreen.mods.mods;

import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.particle.ParticleType;
import net.minecraft.entity.player.ClientPlayerEntity;

import org.lwjgl.input.Keyboard;

/**
 * Emotes : le seul emplacement du catalogue que rien ne dessinait encore.
 *
 * ------------------------------------------------------------------------
 * Ce qu'une emote est ICI, et pourquoi
 * ------------------------------------------------------------------------
 *
 * Le catalogue ne decrit aucun GESTE. Les seize emotes sont seize styles —
 * « Emote Feu », « Emote Glace » — exactement comme les seize auras ou les
 * seize trainees : le style donne une couleur et une matiere, rien d'autre.
 *
 * Leur donner une animation du squelette aurait donc produit seize emotes
 * qui saluent de facon IDENTIQUE, distinguees par un nom seul. On aurait
 * vendu seize fois la meme chose. Le catalogue dit ce qu'il dit : l'emote
 * est declenchee par le joueur, et c'est son STYLE qui la differencie.
 *
 * Elle emprunte donc la grammaire deja etablie par l'aura, la trainee et
 * l'effet d'elimination : le style choisit la particule, et la FORME
 * emise — ici une spirale montante — est ce qui distingue une emote d'une
 * aura, qui elle tourne a hauteur de taille.
 *
 * ------------------------------------------------------------------------
 * Declenchee, pas permanente
 * ------------------------------------------------------------------------
 *
 * C'est la seule difference de nature avec l'aura. Une emote qu'on ne
 * declenche pas n'est pas une emote : elle se confondrait avec l'aura que le
 * joueur porte peut-etre deja, et les deux se melangeraient sans qu'on
 * puisse les distinguer.
 *
 * Lecture directe du clavier par LWJGL, comme ZoomMod et FreelookMod :
 * KeyBindingHelper de l'API Fabric est documente inutilisable sur cette
 * version. Front MONTANT, pas touche enfoncee — sans quoi garder le doigt
 * dessus relancerait l'emote a chaque battement, soit vingt fois par
 * seconde.
 */
public class CosmeticEmoteMod extends HudMod {

    /** Touche libre : C, ALT gauche, MAJ droite et le pave numerique servent deja. */
    private static final int TOUCHE = Keyboard.KEY_B;

    /** Duree d'une emote, en battements. Vingt par seconde. */
    /* Les deux par defaut. Reglables : une emote de deux secondes
       se remarque sur une place de spawn et passe inapercue en
       plein combat, et le repos est ce qui empeche d'en faire un
       clignotement. */
    private static final int DUREE = 40;

    /** Repos impose apres la fin, pour qu'un martelement ne fasse pas un mur. */
    private static final int REPOS = 20;

    /** Un battement sur deux : quarante emissions par emote suffisent a lire la spirale. */
    private static final int CADENCE = 2;

    private static final int POINTS = 3;
    private static final double RAYON = 0.75;
    private static final double MONTEE = 0.06;

    private boolean touchePrecedente = false;
    private int restant = 0;
    private int repos = 0;
    private int age = 0;

    public CosmeticEmoteMod() {
        this.x = 10;
        this.y = 480;
    }

    @Override
    public void tick() {
        final MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.player == null || client.world == null) return;

        /* Aucune emote equipee : on ne lit meme pas le clavier. Inutile de
           surveiller une touche qui ne peut rien declencher. */
        CosmeticState.Piece emote = CosmeticState.get("emote");
        if (emote == null) { restant = 0; repos = 0; return; }

        /* Pas pendant qu'on ecrit. Sans ce controle, taper « b » dans le chat
           ou dans une zone de saisie lancerait une emote. */
        final boolean saisieOuverte = client.currentScreen != null;

        boolean enfoncee = false;
        try {
            enfoncee = !saisieOuverte && Keyboard.isKeyDown(TOUCHE);
        } catch (Throwable t) {
            // Clavier indisponible : l'emote ne se declenche pas, le jeu continue.
        }

        // Front montant uniquement.
        if (enfoncee && !touchePrecedente && restant == 0 && repos == 0) {
            restant = opt("duree", DUREE);
            age = 0;
        }
        touchePrecedente = enfoncee;

        if (repos > 0) repos--;
        if (restant <= 0) return;

        restant--;
        age++;
        if (repos == 0 && restant == 0) repos = opt("repos", REPOS);

        if (age % CADENCE != 0) return;
        emettreSpirale(client, client.player,
            CosmeticParticlesMod.particleFor(emote.style));
    }

    /**
     * Spirale montante autour du joueur.
     *
     * Le rayon se resserre a mesure qu'elle monte : une colonne droite
     * ressemblerait a une aura haute, alors qu'un cone qui se referme se lit
     * comme un mouvement — c'est ce qui donne a l'emote son caractere
     * momentane.
     */
    private void emettreSpirale(MinecraftClient client, ClientPlayerEntity p, ParticleType effet) {
        /* Sur la duree REGLEE, pas sur la constante : sinon la spirale
           finit sa montee avant l'emote, ou ne l'atteint jamais. */
        final int duree = opt("duree", DUREE);
        final double avancement = (double) age / duree;      // 0 -> 1
        final double hauteur = avancement * (duree * MONTEE);
        final double rayon = RAYON * (1.0 - avancement * 0.6);
        final double phase = age * 0.42;

        for (int i = 0; i < POINTS; i++) {
            double angle = phase + (Math.PI * 2 * i / POINTS);
            client.world.addParticle(effet,
                p.x + Math.cos(angle) * rayon,
                p.y + 0.15 + hauteur,
                p.z + Math.sin(angle) * rayon,
                0, 0.02, 0);
        }
    }

    /** Rien a l'ecran : tout se passe dans le monde. */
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
            Reglage.curseur("duree", "Duree de l'emote",
                "En battements. Vingt font une seconde", 10, 120, 10, 40),
            Reglage.curseur("repos", "Delai avant la suivante",
                "En battements, depuis la fin de la precedente", 0, 200, 10, 20));
    }

    @Override
    public String getModId() {
        return "cosmeticemote";
    }
}
