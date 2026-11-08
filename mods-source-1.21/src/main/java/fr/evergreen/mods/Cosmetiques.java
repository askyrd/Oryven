package fr.evergreen.mods;

import java.nio.file.Files;
import java.nio.file.Path;

/**
 * Reprend les cosmetiques quand le launcher les change, sans redemarrer.
 *
 * ------------------------------------------------------------------------
 * Le defaut que cette classe repare
 * ------------------------------------------------------------------------
 *
 * L'etat equipe est lu une fois au demarrage du mod, et chaque texture se
 * memorise au premier acces. Le launcher, de son cote, n'ecrivait
 * `equipped.json` et les `active.png` qu'UNE fois, juste avant le
 * lancement : apres cela il tenait sa sauvegarde a jour et laissait ces
 * fichiers tels quels.
 *
 * Changer de cape depuis le launcher pendant que la partie tourne ne
 * produisait donc rien, ni tout de suite ni plus tard. Et contrairement a
 * l'arbre 1.8.9, cet arbre n'avait meme pas de quoi y remedier : seul
 * `CapeTexture` portait un `invalidate()` — jamais appele — tandis que les
 * textures du chapeau et des ailes etaient enfermees dans des champs prives
 * de `HatFeature` et `WingsFeature`, sans aucun moyen de les oublier.
 *
 * ------------------------------------------------------------------------
 * Pourquoi la DATE du fichier, et pas un signal
 * ------------------------------------------------------------------------
 *
 * Cet arbre n'a pas de boutique en jeu : l'ecran des cosmetiques montre ce
 * qu'on possede et renvoie au launcher pour en acheter. Le seul chemin par
 * lequel un cosmetique change en cours de partie est donc precisement celui
 * qu'aucun signal cote jeu ne peut annoncer — le joueur bascule sur le
 * launcher, equipe, et revient.
 *
 * Regarder la date de `equipped.json` couvre ce cas sans que le jeu et le
 * launcher aient a se parler : celui qui ecrit n'a rien a savoir de celui
 * qui lit. Un `stat` par seconde est sans effet mesurable.
 */
public final class Cosmetiques {

    /** Au plus un examen par seconde. */
    private static final long PERIODE_MS = 1000L;

    private static long prochainExamen = 0L;

    /* Ce qu'on a vu la derniere fois. -1 vaut « jamais regarde », et se
       distingue de 0 — un fichier vide est une valeur possible. */
    private static long derniereDate = -1L;
    private static long derniereTaille = -1L;

    private Cosmetiques() {
    }

    /**
     * Appelee a chaque battement du client. Ne fait presque jamais rien.
     *
     * Le battement tourne sur le fil du client, qui est aussi celui du
     * rendu : c'est la seule place d'ou l'on peut detruire une texture sans
     * risquer de le faire pendant que le rendu la parcourt.
     */
    public static void verifier() {
        final long maintenant = System.currentTimeMillis();
        if (maintenant < prochainExamen) return;
        prochainExamen = maintenant + PERIODE_MS;

        long date = -1L;
        long taille = -1L;
        try {
            Path base = CosmeticState.baseDir();
            if (base != null) {
                Path fichier = base.resolve("equipped.json");
                if (Files.isReadable(fichier)) {
                    date = Files.getLastModifiedTime(fichier).toMillis();
                    taille = Files.size(fichier);
                }
            }
        } catch (Throwable t) {
            /* Un dossier illisible n'est pas un changement : on garde ce
               qu'on affiche. Sans ce garde, une erreur de lecture passagere
               ferait clignoter les cosmetiques. */
            return;
        }

        /* La DATE et la TAILLE. Deux ecritures rapprochees peuvent porter la
           meme date — la resolution du systeme de fichiers est grossiere sur
           Windows — mais rarement la meme taille. */
        if (date == derniereDate && taille == derniereTaille) return;

        final boolean premiere = derniereDate == -1L;
        derniereDate = date;
        derniereTaille = taille;

        /* Le premier passage ne rafraichit RIEN : le mod vient de charger son
           etat, et tout refaire ne servirait qu'a detruire des textures qu'on
           s'apprete a relire. */
        if (premiere) return;

        rafraichir();
    }

    /**
     * Relit tout ce que le launcher ecrit, et oublie toutes les textures.
     *
     * UN seul endroit connait la liste. Elle etait implicitement eparpillee,
     * et c'est precisement ainsi qu'un cosmetique se retrouve a moitie
     * rafraichi : la cape change, le chapeau reste.
     */
    private static void rafraichir() {
        EverGreenModsEntrypoint.LOGGER.info(
            "Cosmetiques modifies par le launcher — relecture.");

        /* L'etat equipe et l'index du catalogue : deux fichiers que le
           launcher reecrit tous les deux. */
        essayer("etat equipe", CosmeticState::load);
        essayer("coffre", CoffreEverGreen::load);

        /* Les trois textures PORTEES. Celles du catalogue ne bougent pas
           quand on change de piece — ce sont les memes fichiers — et les
           oublier obligerait a relire cent trente-cinq images pour rien. */
        essayer("cape", CapeTexture::invalidate);
        essayer("chapeau", HatFeature::invalidate);
        essayer("ailes", WingsFeature::invalidate);

        /* Le compagnon : ses modeles ET sa liste de styles absents.

           Cette ligne accompagne l arrivee de CompagnonFeature, et elle est
           ecrite EN MEME TEMPS que lui. L arbre 1.8.9 a vecu des mois avec
           la meme methode que personne n appelait : le joueur changeait de
           compagnon depuis le launcher, sa cape et ses ailes suivaient, le
           compagnon gardait son ancienne forme jusqu au redemarrage. Un
           compagnon tout neuf restait meme invisible, la liste des styles
           ABSENTS survivant elle aussi. */
        essayer("compagnon", CompagnonFeature::invalidate);
    }

    /**
     * Chacun sous sa propre protection.
     *
     * Une texture qui refuse de se detruire ne doit pas empecher les quatre
     * autres d'etre relues : ce serait transformer un cosmetique manquant en
     * cinq cosmetiques manquants.
     */
    private static void essayer(String quoi, Runnable action) {
        try {
            action.run();
        } catch (Throwable t) {
            EverGreenModsEntrypoint.LOGGER.warn(
                "Cosmetiques : « {} » non relu — {}", quoi, t.toString());
        }
    }
}
