package fr.evergreen.mods.screen;

import fr.evergreen.mods.EverGreenModsEntrypoint;
import net.minecraft.client.MinecraftClient;
import org.lwjgl.input.Keyboard;

/**
 * Ouvre l'ecran de reglages EverGreen EN PLEINE PARTIE, par une touche.
 *
 * ------------------------------------------------------------------------
 * Pourquoi une touche, et pas le menu de pause
 * ------------------------------------------------------------------------
 *
 * Ajouter une entree au menu Echap demanderait d'injecter dans
 * GameMenuScreen. C'est la methode habituelle, et c'est celle que ce projet
 * ecarte partout : un mixin qui rate sa cible n'empeche pas le mod de
 * marcher, il empeche MINECRAFT de demarrer. Pour une commodite d'acces,
 * c'est un prix hors de proportion.
 *
 * Une touche lue au battement n'a pas ce defaut. Si cette classe echoue,
 * la touche ne fait rien et le reste du jeu continue — la difference entre
 * une fonction absente et un jeu qui ne se lance pas.
 *
 * ------------------------------------------------------------------------
 * Pourquoi une touche FIXE, non rebindable
 * ------------------------------------------------------------------------
 *
 * Comme partout ailleurs dans ce portage (voir ZoomMod, FreelookMod,
 * AutoTextMod) : fabric-key-binding-api-v1 n'a pas de republication
 * utilisable pour la 1.8.9 — ses classes referencent un intermediary
 * perime. Les vraies KeyBinding de Minecraft seraient une option, mais
 * elles s'enregistrent au demarrage et ce projet ne compile pas contre les
 * vraies classes du jeu : on resterait a deviner une signature.
 *
 * MAJ DROITE est retenue parce qu'elle n'est liee a rien en 1.8.9 : ni dans
 * les touches par defaut de Minecraft, ni dans les autres mods de ce
 * paquet, dont les touches sont soit des lettres (C pour le zoom), soit ALT
 * gauche (vue libre), soit le pave numerique (messages).
 *
 * ------------------------------------------------------------------------
 * Front montant, pas etat courant
 * ------------------------------------------------------------------------
 *
 * Cette methode est appelee a chaque battement, soit vingt fois par
 * seconde. Tester « la touche est enfoncee » ouvrirait donc l'ecran vingt
 * fois pendant qu'on appuie — et comme l'ecran s'ouvre par-dessus lui-meme,
 * le joueur se retrouverait avec une pile d'ecrans a fermer un par un.
 *
 * On n'agit donc qu'au passage de relachee a enfoncee.
 */
public final class RaccourciReglages {

    /** MAJ DROITE. Voir l'en-tete pour le choix. */
    private static final int TOUCHE = Keyboard.KEY_RSHIFT;

    private static boolean enfonceeAvant = false;

    private RaccourciReglages() {
    }

    public static void onTick() {
        try {
            boolean enfoncee = Keyboard.isKeyDown(TOUCHE);
            boolean front = enfoncee && !enfonceeAvant;
            enfonceeAvant = enfoncee;
            if (!front) return;

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null) return;

            /* Rien a faire hors partie : le menu EverGreen a deja son bouton
               « Mods », et ouvrir l'ecran par-dessus le menu-titre ferait un
               second chemin vers la meme chose. */
            if (client.player == null) return;

            /* Un ecran est deja ouvert : le joueur tape peut-etre dans une
               zone de texte, ou consulte deja les reglages. S'imposer
               par-dessus serait une surprise, jamais un service. */
            if (client.currentScreen != null) return;

            client.setScreen(new EverGreenModsScreen(null));

        } catch (Throwable t) {
            /* Throwable et non Exception : une classe absente leve une
               Error, et elle ne doit pas remonter dans la boucle de
               battement de Minecraft — ce qui figerait le jeu pour une
               commodite d'acces. */
            EverGreenModsEntrypoint.LOGGER.warn(
                "Raccourci de reglages indisponible : " + t);
        }
    }
}
