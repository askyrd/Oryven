package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import net.minecraft.scoreboard.Scoreboard;
import net.minecraft.scoreboard.ScoreboardObjective;
import net.minecraft.scoreboard.ScoreboardPlayerScore;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

/**
 * Tableau de scores du serveur, affiche a l'endroit choisi.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il faisait avant
 * ------------------------------------------------------------------------
 *
 * Il ecrivait le mot « Scoreboard » a l'ecran. Rien d'autre : aucune lecture
 * du monde, aucun score, une etiquette figee. Le mod figurait pourtant au
 * catalogue comme n'importe quel autre, activable, sans rien qui indique
 * qu'il ne montrerait jamais le moindre score.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il fait maintenant
 * ------------------------------------------------------------------------
 *
 * Il lit le vrai tableau du serveur : l'objectif affiche dans la barre
 * laterale (emplacement 1), ses scores, et les ordonne du plus haut au plus
 * bas comme le fait Minecraft. Sans serveur, ou sans tableau affiche, il ne
 * dessine rien plutot que d'inventer un cadre vide.
 *
 * ------------------------------------------------------------------------
 * Pourquoi une limite de lignes
 * ------------------------------------------------------------------------
 *
 * Un serveur peut declarer autant d'entrees qu'il veut. Les dessiner toutes
 * remplirait l'ecran verticalement et recouvrirait le jeu. Minecraft s'en
 * tient a quinze pour la meme raison ; on garde ce nombre plutot que d'en
 * choisir un autre sans motif.
 */
public class ScoreboardMod extends HudMod {

    /** Emplacement « barre laterale » dans les conventions de Minecraft. */
    private static final int SLOT_LATERAL = 1;

    private static final int MAX_LIGNES = 15;

    public ScoreboardMod() {
        this.x = 400;
        this.y = 10;
        this.color = 0x00FFFF;
    }

    /* Ce que tick() prepare et que render() se contente de dessiner.
     *
     * Le tri et la copie se faisaient dans render(), donc SOIXANTE fois par
     * seconde : une allocation et un tri complet par image, pour une donnee
     * qui ne bouge qu'au rythme du serveur. tick() tourne a vingt — trois
     * fois moins — et c'est deja plus que ce que l'affichage demande.
     *
     * Volatile n'est pas necessaire (meme fil) mais la liste est REMPLACEE
     * d'un bloc plutot que videe puis remplie : render() ne peut donc jamais
     * tomber sur un etat a moitie construit. */
    private List<ScoreboardPlayerScore> prets = java.util.Collections.emptyList();
    private String titrePret = null;

    @Override
    public void tick() {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.world == null) { vider(); return; }

        Scoreboard tableau = client.world.getScoreboard();
        if (tableau == null) { vider(); return; }

        ScoreboardObjective objectif = tableau.getObjectiveForSlot(SLOT_LATERAL);
        if (objectif == null) { vider(); return; }   // le serveur n'affiche rien

        List<ScoreboardPlayerScore> scores =
            new ArrayList<ScoreboardPlayerScore>(tableau.getAllPlayerScores(objectif));

        /* Du plus haut au plus bas : c'est l'ordre auquel un joueur s'attend,
           et celui que Minecraft emploie pour sa propre barre laterale. */
        Collections.sort(scores, new Comparator<ScoreboardPlayerScore>() {
            @Override
            public int compare(ScoreboardPlayerScore a, ScoreboardPlayerScore b) {
                return Integer.compare(b.getScore(), a.getScore());
            }
        });

        titrePret = objectif.getDisplayName();
        prets = scores;
    }

    private void vider() {
        prets = java.util.Collections.emptyList();
        titrePret = null;
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        final List<ScoreboardPlayerScore> scores = prets;
        if (scores.isEmpty()) return;

        int ligne = this.y;

        if (titrePret != null && titrePret.length() > 0) {
            StyleHud.ligne(context, this.x, ligne, titrePret, this.color);
            ligne += StyleHud.hauteurLigne() + 2;
        }

        int montrees = 0;
        for (int i = 0; i < scores.size(); i++) {
            if (montrees >= MAX_LIGNES) break;
            ScoreboardPlayerScore s = scores.get(i);

            String nom = s.getPlayerName();
            if (nom == null) continue;

            /* Les entrees techniques du serveur commencent par « # » dans la
               convention de Minecraft : elles portent des donnees, pas des
               lignes a lire. */
            if (nom.startsWith("#")) continue;

            /* Pseudo sourd, score vif : sur un tableau de vingt lignes, ce
               sont les CHIFFRES qu'on parcourt — les noms servent seulement
               a savoir a qui appartient celui qu'on a repere. */
            StyleHud.paire(context, this.x, ligne, nom,
                           String.valueOf(s.getScore()), 0xFFFFFFFF);
            ligne += StyleHud.hauteurLigne() + 1;
            montrees++;
        }
    }


    @Override
    public String getModId() {
        return "scoreboard";
    }
}
