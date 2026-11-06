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
 * La boutique en jeu existe depuis longtemps, et son commentaire d'en-tete
 * dit sa raison d'etre : « Acheter et equiper sans quitter la partie. C'etait
 * la demande. » Elle marchait a moitie.
 *
 * Un clic sur « equiper » partait bien vers le launcher, qui notait le
 * changement dans sa sauvegarde. L'ecran relisait le catalogue et affichait
 * « Cape equipee ». Et le personnage continuait de porter l'ancienne.
 *
 * Deux coupures, l'une derriere l'autre :
 *
 *   1. Le launcher n'ecrivait `equipped.json` et les `active.png` qu'UNE
 *      fois, juste avant le lancement. Apres cela il tenait sa sauvegarde a
 *      jour et laissait ces fichiers tels quels — le jeu lisait donc des
 *      fichiers que plus personne ne mettait a jour.
 *
 *   2. Meme changes, ils n'auraient rien produit : l'etat equipe est lu une
 *      fois au demarrage du mod, et chaque texture se memorise au premier
 *      acces. Cinq `invalidate()` existaient pour cela, dans cinq classes,
 *      et aucun n'etait appele de nulle part.
 *
 * L'ecran annoncait donc une reussite exacte — le launcher avait bien
 * enregistre — pour un resultat invisible. C'est la forme de defaut la plus
 * couteuse : celle qui affirme que tout va bien.
 *
 * ------------------------------------------------------------------------
 * Pourquoi la DATE du fichier, et pas un signal
 * ------------------------------------------------------------------------
 *
 * On pourrait rafraichir juste apres un equipement en jeu. Cela ne couvrirait
 * qu'un cas sur deux : le joueur peut aussi basculer sur le launcher pendant
 * que la partie tourne, equiper la-bas, et revenir. C'est meme le chemin
 * normal, puisque la vraie boutique — celle qui montre les dessins — est
 * celle du launcher, et que l'ecran en jeu y renvoie explicitement.
 *
 * Regarder la date de `equipped.json` couvre les deux d'un coup, sans que le
 * jeu et le launcher aient a se parler : celui qui ecrit n'a rien a savoir de
 * celui qui lit. Un `stat` par seconde est sans effet mesurable, la ou un
 * rechargement a chaque image couterait une lecture de fichier soixante fois
 * par seconde.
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
            Path base = CosmeticState.cosmeticDir();
            if (base != null) {
                Path fichier = base.resolve("equipped.json");
                if (Files.isReadable(fichier)) {
                    date = Files.getLastModifiedTime(fichier).toMillis();
                    taille = Files.size(fichier);
                }
            }
        } catch (Throwable t) {
            /* Un dossier illisible n'est pas un changement : on garde ce
               qu'on affiche. Sans ce garde, une erreur de lecture
               passagere ferait clignoter les cosmetiques. */
            return;
        }

        /* La DATE et la TAILLE. Deux ecritures rapprochees peuvent porter la
           meme date — la resolution du systeme de fichiers est grossiere sur
           Windows — mais rarement la meme taille. Ensemble, elles ratent
           beaucoup moins de changements que chacune seule. */
        if (date == derniereDate && taille == derniereTaille) return;

        final boolean premiere = derniereDate == -1L;
        derniereDate = date;
        derniereTaille = taille;

        /* Le premier passage ne rafraichit RIEN : le mod vient de charger son
           etat, et tout refaire ne servirait qu'a detruire des textures qu'on
           s'apprete a relire. On se contente de noter ce qu'on a vu. */
        if (premiere) return;

        rafraichir();
    }

    /**
     * Relit tout ce que le launcher ecrit, et oublie toutes les textures.
     *
     * UN seul endroit connait la liste. Elle etait implicitement eparpillee
     * dans cinq classes, et c'est precisement ainsi qu'un cosmetique se
     * retrouve a moitie rafraichi : la cape change, le chapeau reste. Ajouter
     * un emplacement demande desormais une ligne ici, et le compilateur ne la
     * reclamera pas — d'ou le test qui la reclame a sa place.
     */
    private static void rafraichir() {
        EverGreenModsEntrypoint.LOGGER.info(
            "Cosmetiques modifies par le launcher — relecture.");

        /* L'etat equipe et l'index du catalogue : deux fichiers que le
           launcher reecrit tous les deux. */
        essayer("etat equipe", new Runnable() {
            public void run() { CosmeticState.load(); }
        });
        essayer("index du catalogue", new Runnable() {
            public void run() { CosmeticLibrary.invalidate(); }
        });

        /* Les trois textures PORTEES. Celles du catalogue ne bougent pas
           quand on change de piece — ce sont les memes fichiers — et les
           oublier obligerait a relire cent trente-cinq images pour rien. */
        essayer("cape", new Runnable() {
            public void run() { CapeTexture.invalidate(); }
        });
        essayer("chapeau", new Runnable() {
            public void run() { HatTexture.invalidate(); }
        });
        essayer("ailes", new Runnable() {
            public void run() { WingTexture.invalidate(); }
        });

        /* Le compagnon : ses modeles ET sa liste de styles absents.
         *
         * Cette ligne a manque depuis l'arrivee du compagnon. Le symptome
         * est exactement celui que l'en-tete de ce fichier decrit : un
         * cosmetique a moitie rafraichi. Le joueur changeait de compagnon
         * dans le launcher pendant que la partie tournait, la cape, le
         * chapeau et les ailes suivaient, le compagnon gardait son ancienne
         * forme jusqu'au redemarrage du jeu.
         *
         * Pire pour un compagnon tout neuf : `CompagnonRenderer` retient
         * aussi les styles dont il n'a PAS trouve de modele, pour ne pas
         * relire le disque a chaque image. Sans cet oubli, un compagnon
         * installe en cours de partie restait invisible, et rien ne
         * l'expliquait.
         *
         * Le compilateur ne reclamait pas cette ligne, et le test non plus
         * : il portait une liste ecrite a la main, qui ne peut reclamer que
         * ce qu'on y a deja mis. Il derive desormais la liste de l'arbre. */
        essayer("compagnon", new Runnable() {
            public void run() { CompagnonRenderer.invalidate(); }
        });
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
                "Cosmetiques : « " + quoi + " » non relu — " + t);
        }
    }
}
