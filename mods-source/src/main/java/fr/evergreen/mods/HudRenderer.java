package fr.evergreen.mods;

import fr.evergreen.mods.screen.Echelle;

import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

import java.util.ArrayList;
import java.util.List;

/**
 * Tient la liste des mods actifs et leur distribue rendu et battement.
 *
 * Chaque appel est isole : un mod qui leve une exception est desactive plutot
 * que de faire tomber toute la surcouche. Sans cette isolation, un seul mod
 * fautif noircit l'ecran de jeu a chaque image, et rien n'indique lequel.
 */
public final class HudRenderer {

    private static final List<HudMod> mods = new ArrayList<HudMod>();

    private HudRenderer() {
    }

    public static void registerMod(HudMod mod) {
        mods.add(mod);
    }

    /**
     * Les mods dans l ordre d enregistrement.
     *
     * L ecran de disposition en a besoin : il dessine chaque mod la ou il
     * est et laisse le deplacer. Une COPIE, pour qu un parcours en cours de
     * rendu ne puisse pas etre modifie par l appelant.
     */
    public static List<HudMod> tous() {
        return new ArrayList<HudMod>(mods);
    }

    public static HudMod parId(String id) {
        if (id == null) return null;
        for (int i = 0; i < mods.size(); i++) {
            if (id.equals(mods.get(i).getModId())) return mods.get(i);
        }
        return null;
    }

    public static int count() {
        return mods.size();
    }

    /**
     * Dessine le HUD EverGreen, a SON echelle.
     *
     * ------------------------------------------------------------------------
     * Pourquoi une echelle a nous
     * ------------------------------------------------------------------------
     *
     * Le HUD suivait celle de Minecraft sans rien y ajouter. Sur un grand
     * ecran, ou l'echelle d'interface est volontiers a 3 ou 4, les compteurs
     * devenaient enormes : ils se chevauchaient, couvraient le chat, et il
     * n'y avait rien a faire — baisser l'echelle du JEU aurait rapetisse du
     * meme coup le chat, le tableau des scores et la barre d'objets,
     * c'est-a-dire tout ce qu'on ne voulait pas toucher.
     *
     * On entre donc dans un repere a nous le temps de dessiner, et on en
     * ressort. Ce qui suit — le chat, les barres de vie, tout le HUD du jeu —
     * reste exactement a la taille que le joueur a choisie.
     *
     * L'editeur de disposition applique le MEME facteur : sans cela les blocs
     * seraient a un endroit dans l'editeur et a un autre en partie, ce que cet
     * ecran existe precisement pour eviter.
     */
    public static void renderHud(DrawContext context, RenderTickCounter tickCounter) {
        fr.evergreen.mods.perf.FrameStats.image();
        final float facteur = ModManager.facteurEchelle();
        couler(Echelle.virtuel(context.getScaledWindowWidth(), facteur),
               Echelle.virtuel(context.getScaledWindowHeight(), facteur));
        fr.evergreen.mods.screen.Echelle.entrer(facteur);
        try {
            StyleHud.debutImage();
            for (int i = 0; i < mods.size(); i++) {
                HudMod mod = mods.get(i);
                if (!mod.isEnabled()) continue;
                final long chrono = fr.evergreen.mods.perf.ModProfiler.debut();
                try {
                    mod.render(context, tickCounter);
                    fr.evergreen.mods.perf.ModProfiler.fin(mod.getModId(), chrono);
                } catch (RuntimeException | LinkageError e) {
                    /* LinkageError aussi : une methode du jeu absente de cette
                       version (NoSuchMethodError) n'est pas une Exception, et
                       elle aurait fait tomber le jeu a chaque image. */
                    fail(mod, "rendu", e);
                    i--;
                }
            }
            /* Les notifications du launcher, par-dessus les mods. */
            try {
                NotifsEverGreen.rendre(context, Echelle.virtuel(context.getScaledWindowWidth(), facteur));
            } catch (RuntimeException | LinkageError e) {
                EverGreenModsEntrypoint.LOGGER.warn("Notifications en jeu en echec : " + e);
            }
        } finally {
            /* finally : une exception qui echapperait au filet ci-dessus
               laisserait sinon la matrice empilee, et tout le HUD du jeu
               dessine apres nous serait reduit. */
            fr.evergreen.mods.screen.Echelle.sortir(facteur);
        }
    }

    /** Marge du bord, et bande du bas laissee au chat et a la barre. */
    private static final int MARGE = 6;
    private static final int BANDE_BASSE = 70;

    /** Les cartes du HUD, de haut en bas : chaque ligne est une carte de verre. */
    private static final String[][] CARTES = {
        { "fps", "playtime", "invhud", "memory" },
        { "mediaplayer" },
        { "tabeditor", "togglesprint", "togglesneak", "itemcounter" },
        { "potionhud" },
    };

    private static boolean dansUneCarte(String id) {
        for (String[] c : CARTES) for (String m : c) if (m.equals(id)) return true;
        return false;
    }

    /**
     * Place les mods que le joueur n a jamais deplaces, a chaque image.
     *
     * Les positions par defaut etaient ecrites a la main, tous les quinze
     * pixels, comme si chaque mod tenait sur une ligne. Faux de plusieurs :
     * un effet de potion par ligne, une piece d armure par ligne, un joueur
     * proche par ligne. Dix effets actifs couvraient cent cinquante pixels,
     * passaient par-dessus les quatre mods ranges dessous, puis par-dessus
     * le chat.
     *
     * Un rangement FIXE n aurait pas suffi : ces hauteurs changent en cours
     * de partie — un effet qui s eteint, une piece qui casse. On recalcule
     * donc le flot a chaque image, ce qui coute une addition par mod.
     *
     * Ceux que le joueur a places gardent leur place : un rangement qui
     * deplacerait un bloc choisi a la main serait le contraire d un service.
     */
    private static void couler(int largeurVue, int hauteurVue) {
        int colonneX = MARGE;
        int curseurY = MARGE;
        int largeurColonne = 0;
        final int bas = hauteurVue - BANDE_BASSE;

        /* Les CARTES : ces mods s'empilent bord a bord, dans cet ordre, en haut a
           gauche — StyleHud en fait un seul panneau de verre par groupe, comme
           les cartes iOS. Leur place ne se retient pas : un rangement a la main
           les separerait de leur carte. */
        for (int g = 0; g < CARTES.length; g++) {
            int dansLaCarte = 0;
            for (int k = 0; k < CARTES[g].length; k++) {
                HudMod mod = parId(CARTES[g][k]);
                if (mod == null || !mod.isEnabled() || !mod.dessine()) continue;
                /* Place a la main : il quitte la carte. Sauf le coin 6,6 d'un ancien enregistrement,
                   qui n'est pas un choix : le mod y resterait derriere la carte. On lit la position
                   ENREGISTREE, pas la courante, que ce rangement modifie a chaque image. */
                if (ModManager.positionRetenue(mod.getModId())
                    && !ModManager.retenueAuCoin(mod.getModId())) continue;
                mod.setPosition(colonneX, curseurY);
                curseurY += Math.max(StyleHud.hauteurLigne(), mod.hauteur());
                largeurColonne = Math.max(largeurColonne, Math.max(40, mod.largeur()));
                dansLaCarte++;
            }
            if (dansLaCarte > 0) curseurY += MARGE;
        }

        for (int i = 0; i < mods.size(); i++) {
            HudMod mod = mods.get(i);
            if (!mod.isEnabled()) continue;
            if (!mod.dessine() || !mod.rangeable()) continue;
            if (dansUneCarte(mod.getModId())) continue;
            if (ModManager.positionRetenue(mod.getModId())
                && !ModManager.retenueAuCoin(mod.getModId())) continue;

            int h = Math.max(10, mod.hauteur());
            if (curseurY + h > bas && curseurY > MARGE) {
                colonneX += largeurColonne + MARGE;
                curseurY = MARGE;
                largeurColonne = 0;
            }
            if (colonneX > largeurVue - 40) break;   // plus de place

            mod.setPosition(colonneX, curseurY);
            curseurY += h + MARGE;
            largeurColonne = Math.max(largeurColonne, Math.max(40, mod.largeur()));
        }
    }

    public static void tickHud() {
        /* Les cosmetiques AVANT les mods.
         *
         * C'est le seul battement du mod sur le fil du client, donc la seule
         * place d'ou l'on puisse detruire une texture sans risquer de le
         * faire pendant que le rendu la parcourt.
         *
         * Sur CET arbre, ce battement vient de ClientTickMixin, sur
         * MinecraftClient.tick() — faute d'evenement de battement pour
         * LegacyFabric — donc vingt fois par seconde, menu-titre compris.
         * Cosmetiques.verifier() s'espace de lui-meme : sans cela, on
         * interrogerait le disque vingt fois par seconde pour un fichier
         * qui change une fois par partie. Avec lui, l'appel sort au bout de
         * deux comparaisons. */
        Cosmetiques.verifier();

        for (int i = 0; i < mods.size(); i++) {
            HudMod mod = mods.get(i);
            if (!mod.isEnabled()) {
                try { mod.tickEteint(); } catch (RuntimeException | LinkageError ignore) { }
                continue;
            }
            final long chronoTick = fr.evergreen.mods.perf.ModProfiler.debut();
            try {
                mod.tick();
                fr.evergreen.mods.perf.ModProfiler.fin(mod.getModId(), chronoTick);
            } catch (RuntimeException | LinkageError e) {
                fail(mod, "battement", e);
                i--;
            }
        }
    }

    /**
     * Retire definitivement un mod fautif.
     *
     * Le journal ne recevra qu'une ligne : une exception au rendu se
     * reproduirait soixante fois par seconde et rendrait le fichier de log
     * inexploitable en quelques secondes.
     */
    private static void fail(HudMod mod, String phase, Throwable e) {
        EverGreenModsEntrypoint.LOGGER.error(
            "Mod '" + mod.getModId() + "' desactive apres une erreur de " + phase + ".", e);
        mods.remove(mod);
    }
}
