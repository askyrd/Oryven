package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.network.AbstractClientPlayerEntity;
import net.minecraft.client.render.RenderTickCounter;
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
 */
public class NametagMod extends HudMod {

    /** Portee d'affichage, en blocs. */
    private static final double RANGE = 100.0;

    /** Au-dela, la liste couvrirait l'ecran. */
    private static final int MAX_ROWS = 8;

    public NametagMod() {
        this.x = 10;
        this.y = 370;
        this.color = 0xE9F0EB;
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        final List<AbstractClientPlayerEntity> near = prets;
        if (near.isEmpty()) return;

        /* La distance se relit au RENDU, pas au battement : c'est la seule
           valeur qui bouge assez vite pour que vingt rafraichissements par
           seconde se voient. Ce qui coute cher — parcourir le monde et
           trier — est fait par tick(). */
        final MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.player == null) return;

        int line = this.y;
        /* Le nombre de lignes decidait a la place du joueur : huit sur
           une place de spawn, c'est huit lignes de HUD pour une
           information qu'on ne regarde pas. En combat, c'est trop peu. */
        int shown = Math.min(near.size(), opt("lignes", MAX_ROWS));
        this.lignesDessinees = shown + (near.size() > shown ? 1 : 0);

        for (int i = 0; i < shown; i++) {
            PlayerEntity p = near.get(i);
            int dist = Math.round(client.player.distanceTo(p));
            int hp = Math.round(p.getHealth());

            /* Aucune couleur propre au joueur : ni equipe, ni grade, ni
               alerte de proximite. Le pseudo brut du profil, dans la teinte
               du mod — la meme pour tous (demande 1.27). */
            final int tint = this.color;

            /* Le pseudo passe en libelle sourd, la distance et la vie en
               valeur vive : sur une liste de joueurs proches, ce sont les
               NOMBRES qu'on parcourt — le nom sert a savoir de qui il
               s'agit une fois la cible reperee.

               La sante vient du serveur quand il la publie ; beaucoup ne le
               font pas, et la colonne affiche alors vingt coeurs pour tout
               le monde. La masquer vaut mieux qu'un chiffre qu'on croira
               vrai. */
            String valeur = opt("vie", true)
                ? (dist + " m  " + hp + "\u2665")
                : (dist + " m");
            StyleHud.paire(context, this.x, line, p.getGameProfile().name(),
                           valeur, tint | 0xFF000000);
            line += StyleHud.hauteurLigne() + 1;
        }

        if (near.size() > shown) {
            StyleHud.ligne(context, this.x, line,
                           "+" + (near.size() - shown) + " autres", 0xFF8FA099);
        }
    }

    /* Prepare par tick(), dessine par render().
     *
     * Ce mod parcourait TOUS les joueurs du monde puis les triait par
     * distance, A CHAQUE IMAGE. Sur un serveur peuple, c'est le parcours le
     * plus cher du HUD, refait cent fois pour rien chaque seconde — un mod
     * de confort qui coutait des images par seconde, dans un client ou les
     * images sont precisement ce qu'on compte.
     *
     * Les positions changent au rythme du JEU, pas du rendu : tick() suffit,
     * et l'ecart d'un vingtieme de seconde sur une distance affichee en
     * metres entiers est invisible.
     *
     * Le jumeau 1.8.9 avait recu cette correction ; celui-ci gardait un
     * tick() vide et tout le travail dans render(). */
    private List<AbstractClientPlayerEntity> prets = java.util.Collections.emptyList();

    @Override
    public void tick() {
        final MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.player == null || client.world == null) {
            prets = java.util.Collections.emptyList();
            return;
        }

        List<AbstractClientPlayerEntity> near = new ArrayList<>();
        for (AbstractClientPlayerEntity p : client.world.getPlayers()) {
            if (p == client.player) continue;
            if (p.isSpectator()) continue;
            if (client.player.distanceTo(p) > distanceMax()) continue;
            near.add(p);
        }

        near.sort(Comparator.comparingDouble(client.player::distanceTo));
        prets = near;
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.choix("distance", "Distance max",
                "Au-dela, un joueur n'est plus liste (le serveur limite aussi)",
                DISTANCES, DISTANCES_ETIQ, "100"),
            Reglage.curseur("lignes", "Joueurs listes",
                "Les suivants sont comptes sur une ligne « + N autres »", 2, 16, 1, 8),
            Reglage.bascule("vie", "Montrer la sante",
                "Beaucoup de serveurs ne la publient pas", true));
    }

    /* Les paliers de distance (1.27). Au-dela de ce que le serveur envoie
       — souvent sa distance d'affichage —, un joueur n'existe pas cote
       client et ne peut pas etre liste, quel que soit le palier. */
    private static final String[] DISTANCES =
        { "50", "100", "150", "200", "500", "750", "1000" };
    private static final String[] DISTANCES_ETIQ =
        { "50 m", "100 m", "150 m", "200 m", "500 m", "750 m", "1000 m" };

    private double distanceMax() {
        try {
            return Integer.parseInt(opt("distance", "100"));
        } catch (NumberFormatException e) {
            return RANGE;
        }
    }

    @Override
    public String getModId() {
        return "nametag";
    }

    /* Combien de lignes la derniere image a dessinees.
       Mesure, pas devinee : le nombre depend de ce que le joueur porte
       ou de qui l entoure, et varie d une seconde a l autre. */
    private int lignesDessinees = 1;

    @Override
    public int hauteur() {
        return Math.max(1, lignesDessinees) * (StyleHud.hauteurLigne() + 1);
    }
}
