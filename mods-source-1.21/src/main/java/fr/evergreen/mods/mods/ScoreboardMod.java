package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.scoreboard.Scoreboard;
import net.minecraft.scoreboard.ScoreboardDisplaySlot;
import net.minecraft.scoreboard.ScoreboardEntry;
import net.minecraft.scoreboard.ScoreboardObjective;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Le tableau de scores du serveur, a l'endroit qu'on choisit.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il y avait ici
 * ------------------------------------------------------------------------
 *
 *     public void render(DrawContext context, RenderTickCounter t) {
 *         drawString(context, "Scoreboard");
 *     }
 *
 * Le mot « Scoreboard », ecrit sur le HUD. Pas une ebauche marquee comme
 * telle : un mod propose a l'activation, decrit « Tableau de scores » au
 * catalogue, et qui affichait son propre nom. Pire qu'inerte — un mod qui
 * ne fait rien se remarque, celui-la avait l'air de fonctionner.
 *
 * L'arbre 1.8.9 lisait le vrai tableau depuis toujours (le depot a meme un
 * test qui l'exige, apres l'avoir deja repare une fois). Seule la 1.21
 * etait restee sur l'ebauche.
 *
 * ------------------------------------------------------------------------
 * Ce que la 1.21 change dans l'API
 * ------------------------------------------------------------------------
 *
 * Les scores ne sont plus des objets mutables portant leur proprietaire :
 * `getScoreboardEntries(objectif)` rend des enregistrements — `owner()`,
 * `value()`, `display()` — et c'est le tableau qui decide de l'objectif
 * affiche, par `getObjectiveForSlot(SIDEBAR)`.
 *
 * `display()` merite qu'on s'y arrete : sur un serveur moderne, le nom
 * affiche n'est PAS le proprietaire de la ligne. Les serveurs y mettent un
 * texte colore et se servent du proprietaire comme d'une clef technique.
 * Afficher `owner()` donnerait des lignes illisibles la ou vanilla montre
 * un tableau propre.
 */
public class ScoreboardMod extends HudMod {

    /** Au-dela, on mange l'ecran : un tableau de serveur peut etre long. */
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

        ScoreboardObjective objectif = tableau.getObjectiveForSlot(ScoreboardDisplaySlot.SIDEBAR);
        if (objectif == null) return;   // le serveur n'en affiche pas : rien a montrer

        List<ScoreboardEntry> lignes = new ArrayList<>(tableau.getScoreboardEntries(objectif));
        if (lignes.isEmpty()) return;

        /* Score decroissant, comme le tableau vanilla. Sans tri, l'ordre est
           celui de la table de hachage du serveur : il change d'une image a
           l'autre et le tableau clignote. */
        lignes.sort(Comparator.comparingInt(ScoreboardEntry::value).reversed());

        int ligne = this.y;

        String titre = objectif.getDisplayName() != null
                     ? objectif.getDisplayName().getString() : objectif.getName();
        if (titre != null && !titre.isEmpty()) {
            drawText(context, titre, this.x, ligne, this.color);
            ligne += 11;
        }

        int montrees = 0;
        for (ScoreboardEntry e : lignes) {
            if (montrees >= MAX_LIGNES) break;

            /* Les entrees techniques du serveur commencent par « # » dans la
               convention de Minecraft : elles portent des donnees, pas des
               lignes a lire. Et `hidden()` dit explicitement de ne pas
               afficher celle-la. */
            if (e.hidden()) continue;
            String proprietaire = e.owner();
            if (proprietaire != null && proprietaire.startsWith("#")) continue;

            String nom = e.display() != null ? e.display().getString() : proprietaire;
            if (nom == null || nom.isEmpty()) continue;

            /* Pseudo sourd, score vif : sur un tableau de quinze lignes, ce
               sont les CHIFFRES qu'on parcourt — les noms servent seulement a
               savoir a qui appartient celui qu'on a repere. */
            drawText(context, nom, this.x, ligne, 0xFFDDDDDD);
            String score = String.valueOf(e.value());
            drawText(context, score, this.x + 110, ligne, this.color);

            ligne += 10;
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
