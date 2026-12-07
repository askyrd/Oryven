package fr.evergreen.mods.mods;

import fr.evergreen.mods.CosmeticState;
import fr.evergreen.mods.EmoteReseau;
import fr.evergreen.mods.EverGreenPresence;
import fr.evergreen.mods.EverGreenKeys;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import net.fabricmc.fabric.api.client.keybinding.v1.KeyBindingHelper;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.network.ClientPlayerEntity;
import net.minecraft.client.option.KeyBinding;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.client.util.InputUtil;
import net.minecraft.particle.ParticleEffect;
import org.lwjgl.glfw.GLFW;

/**
 * Emotes : spirale montante, declenchee par une touche.
 *
 * ------------------------------------------------------------------------
 * Ce qu'une emote est ICI
 * ------------------------------------------------------------------------
 *
 * Le catalogue ne decrit aucun GESTE. Les seize emotes sont seize styles —
 * « Emote Feu », « Emote Glace » — exactement comme les seize auras ou les
 * seize trainees : le style donne une couleur et une matiere, rien d'autre.
 *
 * Leur donner une animation du squelette aurait donc produit seize emotes
 * saluant de facon IDENTIQUE, distinguees par un nom seul. L'emote emprunte
 * la grammaire deja etablie par l'aura et la trainee — le style choisit la
 * particule — et s'en distingue par sa FORME, une spirale dont le rayon se
 * resserre en montant, la ou l'aura tourne a hauteur de taille.
 *
 * ------------------------------------------------------------------------
 * Ce qui differe de la 1.8.9, et pourquoi
 * ------------------------------------------------------------------------
 *
 * La 1.8.9 lit le clavier directement par LWJGL, `Keyboard.isKeyDown`, et
 * compare l'etat au battement precedent pour n'agir qu'au front montant.
 * Elle n'a pas le choix : KeyBindingHelper est documente inutilisable sur
 * cette version. Le cout est une touche FIXE, absente de l'ecran des
 * commandes, et un controle manuel de `currentScreen` sans lequel taper
 * « b » dans le chat lancerait une emote.
 *
 * Ici, KeyBindingHelper fonctionne, et une vraie KeyBinding donne les trois
 * choses d'un coup : la touche apparait dans les commandes et se reassigne,
 * `wasPressed()` ne rend que des pressions NOUVELLES — le front montant
 * n'est plus a reconstituer — et le jeu ne compte aucune pression pendant
 * qu'un ecran est ouvert.
 *
 * Le controle de `currentScreen` est conserve malgre cela. Il ne coute
 * qu'une condition, et il ne repose pas sur une lecture du code de vanilla :
 * si cette regle changeait d'une version a l'autre, la garde tiendrait
 * encore.
 *
 * ------------------------------------------------------------------------
 * Declenchee, pas permanente
 * ------------------------------------------------------------------------
 *
 * C'est la seule difference de nature avec l'aura. Une emote permanente se
 * confondrait avec l'aura que le joueur porte peut-etre deja, et les deux se
 * melangeraient sans qu'on puisse les distinguer.
 */
public class CosmeticEmoteMod extends HudMod {

    /** Duree d'une emote, en battements. Vingt par seconde. */
    /* Les deux par defaut. Reglables : une emote de deux secondes
       se remarque sur une place de spawn et passe inapercue en
       plein combat, et le repos est ce qui empeche d'en faire un
       clignotement. */
    private static final int DUREE = 40;

    /** Repos impose apres la fin, pour qu'un martelement ne fasse pas un mur. */
    private static final int REPOS = 20;

    /** Un battement sur deux : vingt emissions suffisent a lire la spirale. */
    private static final int CADENCE = 2;

    private static final int POINTS = 3;
    private static final double RAYON = 0.75;
    private static final double MONTEE = 0.06;

    private KeyBinding touche;
    /* L'age de l'emote de chaque joueur AUTOUR, en battements.
     *
     * Un dictionnaire et non un champ : plusieurs joueurs peuvent emoter en
     * meme temps, et leurs spirales n'en sont pas au meme point. La cle est
     * l'identifiant, parce que c'est la seule chose que le serveur relaie —
     * l'entite peut sortir du champ pendant l'emote, et on la retrouve a
     * chaque battement. */
    private final java.util.Map<java.util.UUID, Integer> autres =
        new java.util.HashMap<>();

    private int restant = 0;
    private int repos = 0;
    private int age = 0;

    public CosmeticEmoteMod() {
        this.x = 10;
        this.y = 480;
    }

    /**
     * Touche par defaut : B.
     *
     * C, ALT gauche et MAJ droite servent deja aux autres mods EverGreen, et
     * B est libre en vanilla. Le joueur peut en changer, ce que la 1.8.9 ne
     * permet pas.
     */
    @Override
    public void registerKeys() {
        touche = KeyBindingHelper.registerKeyBinding(new KeyBinding(
            "key.evergreen.emote",
            InputUtil.Type.KEYSYM,
            GLFW.GLFW_KEY_B,
            EverGreenKeys.CATEGORIE
        ));
    }

    @Override
    public void tick() {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.player == null || client.world == null) return;

        /* Aucune emote equipee : on n'ecoute meme pas la touche, et on purge
           ce qui aurait ete mis en file — sans quoi deshabiller son emote
           puis la reprendre en declencherait une aussitot. */
        /* Les emotes des AUTRES d'abord, et sans condition.
         *
         * Avant la garde ci-dessous : un joueur qui n'a pas achete d'emote
         * doit quand meme voir celles des autres. La garde dit « je n'ai rien
         * a declencher », pas « je ne regarde pas ». */
        rejouerAutres(client);

        CosmeticState.Piece emote = CosmeticState.get("emote");
        if (emote == null) {
            purger();
            restant = 0;
            repos = 0;
            return;
        }

        if (declenchee(client) && restant == 0 && repos == 0) {
            restant = opt("duree", DUREE);
            age = 0;
            /* On previent le serveur, qui previendra les joueurs proches — s'il
               relaie le canal. Sinon le paquet se perd et l'emote reste visible
               par soi seul, ce qu'elle a toujours ete. */
            EmoteReseau.envoyer();
        }

        if (repos > 0) repos--;
        if (restant <= 0) return;

        restant--;
        age++;
        if (restant == 0) repos = opt("repos", REPOS);

        if (age % CADENCE != 0) return;
        emettreSpirale(client, client.player,
            CosmeticParticlesMod.particleFor(emote.style()));
    }

    /**
     * Avance les emotes des joueurs autour, et les dessine.
     *
     * Le STYLE vient du relais, jamais du paquet : le serveur relaie un
     * identifiant et rien d'autre, et c'est le relais qui a verifie que ce
     * joueur possede bien cette piece. Laisser l'emetteur declarer son style
     * laisserait n'importe quel client modifie porter ce qu'il n'a pas
     * achete.
     *
     * Un joueur qu'on ne retrouve pas — sorti du champ, deconnecte — perd son
     * emote : il n'y a plus d'endroit ou la dessiner.
     */
    private void rejouerAutres(MinecraftClient client) {
        /* On vide la file AVANT d'avancer : une emote recue a ce battement
           doit commencer maintenant, pas au suivant. */
        java.util.UUID recu;
        while ((recu = EmoteReseau.prochaine()) != null) {
            /* La sienne ne repasse pas par le reseau : elle est deja jouee
               localement, et la rejouer doublerait la spirale. */
            if (client.player != null
                && recu.equals(client.player.getGameProfile().id())) continue;
            autres.put(recu, 0);
        }

        if (autres.isEmpty()) return;

        final int duree = opt("duree", DUREE);
        var it = autres.entrySet().iterator();

        while (it.hasNext()) {
            var e = it.next();
            int ageAutre = e.getValue() + 1;
            if (ageAutre > duree) { it.remove(); continue; }
            e.setValue(ageAutre);

            if (ageAutre % CADENCE != 0) continue;

            net.minecraft.entity.player.PlayerEntity p = parId(client, e.getKey());
            if (p == null) { it.remove(); continue; }

            /* wornBy rend l'IDENTIFIANT entier, « emotes.fire » ; la table
               des particules attend le STYLE, ce qui suit le point. Passer
               l'identifiant tel quel tombait toujours sur le cas par defaut :
               toutes les emotes des autres en END_ROD. */
            String id = EverGreenPresence.wornBy(e.getKey(), "emote");
            int point = id == null ? -1 : id.indexOf('.');
            if (point <= 0 || point + 1 >= id.length()) { it.remove(); continue; }
            String style = id.substring(point + 1);

            spirale(client, p.getX(), p.getY(), p.getZ(), ageAutre, duree,
                CosmeticParticlesMod.particleFor(style));
        }
    }

    /** Le joueur d'identifiant donne, parmi ceux que le monde porte. */
    private static net.minecraft.entity.player.PlayerEntity parId(
            MinecraftClient client, java.util.UUID id) {
        if (client.world == null) return null;
        for (var p : client.world.getPlayers()) {
            if (p != null && id.equals(p.getGameProfile().id())) return p;
        }
        return null;
    }

    /**
     * Une pression NOUVELLE depuis le dernier battement.
     *
     * `wasPressed()` depile une pression a la fois : la boucle vide la file
     * pour n'en retenir que le fait qu'il y en a eu. Sans elle, deux
     * pressions rapides laisseraient la seconde en attente et declencheraient
     * une emote au battement suivant, longtemps apres le geste.
     */
    private boolean declenchee(MinecraftClient client) {
        if (touche == null) return false;

        boolean vue = false;
        while (touche.wasPressed()) vue = true;

        // Pas pendant qu'un ecran est ouvert : le chat, l'inventaire, un menu.
        return vue && client.currentScreen == null;
    }

    private void purger() {
        if (touche == null) return;
        while (touche.wasPressed()) { /* on jette */ }
    }

    /**
     * Spirale montante autour du joueur.
     *
     * Le rayon se resserre a mesure qu'elle monte : une colonne droite
     * ressemblerait a une aura haute, alors qu'un cone qui se referme se lit
     * comme un mouvement — c'est ce qui donne a l'emote son caractere
     * momentane.
     */
    private void emettreSpirale(MinecraftClient client, ClientPlayerEntity p, ParticleEffect effet) {
        /* Sur la duree REGLEE, pas sur la constante : sinon la spirale
           finit sa montee avant l'emote, ou ne l'atteint jamais. */
        spirale(client, p.getX(), p.getY(), p.getZ(), age, opt("duree", DUREE), effet);
    }

    /**
     * La spirale, a un endroit quelconque.
     *
     * Separee du joueur local pour que la SIENNE et celle des autres soient
     * litteralement le meme dessin. Deux methodes auraient derive a la
     * premiere retouche, et on aurait vu deux emotes differentes selon qui
     * la declenche.
     */
    private static void spirale(MinecraftClient client, double px, double py, double pz,
                    int age, int duree, ParticleEffect effet) {
        if (client.world == null || effet == null || duree <= 0) return;

        final double avancement = (double) age / duree;      // 0 -> 1
        final double hauteur = avancement * (duree * MONTEE);
        final double rayon = RAYON * (1.0 - avancement * 0.6);
        final double phase = age * 0.42;

        for (int i = 0; i < POINTS; i++) {
            double angle = phase + (Math.PI * 2 * i / POINTS);
            client.world.addParticleClient(effet,
                px + Math.cos(angle) * rayon,
                py + 0.15 + hauteur,
                pz + Math.sin(angle) * rayon,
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
