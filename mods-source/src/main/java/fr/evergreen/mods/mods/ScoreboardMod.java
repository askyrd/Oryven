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

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.world == null) return;

        Scoreboard tableau = client.world.getScoreboard();
        if (tableau == null) return;

        ScoreboardObjective objectif = tableau.getObjectiveForSlot(SLOT_LATERAL);
        if (objectif == null) return;          // le serveur n'affiche aucun tableau

        List<ScoreboardPlayerScore> scores =
            new ArrayList<ScoreboardPlayerScore>(tableau.getAllPlayerScores(objectif));
        if (scores.isEmpty()) return;

        /* Du plus haut au plus bas : c'est l'ordre auquel un joueur s'attend,
           et celui que Minecraft emploie pour sa propre barre laterale. */
        Collections.sort(scores, new Comparator<ScoreboardPlayerScore>() {
            @Override
            public int compare(ScoreboardPlayerScore a, ScoreboardPlayerScore b) {
                return Integer.compare(b.getScore(), a.getScore());
            }
        });

        int ligne = this.y;

        String titre = objectif.getDisplayName();
        if (titre != null && titre.length() > 0) {
            StyleHud.ligne(context, this.x, ligne, titre, this.color);
            ligne += StyleHud.hauteurLigne() + 2;
        }

        int montrees = 0;
        for (ScoreboardPlayerScore s : scores) {
            if (montrees >= MAX_LIGNES) break;

            String nom = s.getPlayerName();
            if (nom == null) continue;

            /* Les entrees techniques du serveur commencent par « # » dans la
               convention de Minecraft : elles portent des donnees, pas des
               lignes a lire. */
            if (nom.startsWith("#")) continue;

            /* Pseudo sourd, score vif : sur un tableau de vingt lignes, ce
               sont les CHIFFRES qu'on parcourt — les noms servent seulement
               a savoir a qui appartient celui qu'on a repere. Tout de la
               meme couleur oblige a lire chaque ligne en entier. */
            StyleHud.paire(context, this.x, ligne, nom,
                           String.valueOf(s.getScore()), 0xFFFFFFFF);
            ligne += StyleHud.hauteurLigne() + 1;
            montrees++;
        }
    }

    @Override
    public void tick() {
    }

    @Override
    public String getModId() {
        return "scoreboard";
    }
}
