package fr.evergreen.mods.mixin;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.session.Session;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Redirect;

/**
 * Empeche Minecraft d'ecrire le jeton de session dans son journal.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il y avait dans le fichier
 * ------------------------------------------------------------------------
 *
 * A la onzieme ligne de chaque latest.log, en clair :
 *
 *     (Session ID is token:eyJ...:<uuid du compte>)
 *
 * C'est le jeton d'acces Minecraft du joueur. Qui le detient peut se
 * connecter aux serveurs sous son identite, lire son profil et changer son
 * skin, jusqu'a son expiration. Et un latest.log, contrairement a un fichier
 * de configuration, se partage : c'est la premiere chose qu'on demande
 * lorsqu'un jeu plante, et la premiere qu'on colle dans un salon d'aide.
 *
 * Le jeu l'ecrit lui-meme, dans le constructeur de MinecraftClient. Ce n'est
 * ni le launcher ni le mod : c'est un comportement du jeu, inchange de la
 * 1.8.9 a celle-ci — meme classe, meme constructeur, meme appel unique.
 *
 * ------------------------------------------------------------------------
 * Pourquoi un Redirect, et pas autre chose
 * ------------------------------------------------------------------------
 *
 * Trois chemins etaient possibles.
 *
 * Annuler l'appel a LOGGER.info aurait fait disparaitre la ligne entiere.
 * On prefere qu'elle reste : son absence se remarque, et quelqu'un la
 * chercherait. Une ligne presente mais masquee DIT ce qui s'est passe.
 *
 * Un filtre Log4j aurait couvert toutes les lignes d'un coup, y compris
 * celles qu'un autre mod ecrirait. Mais il demande un fichier de
 * configuration pose a cote du jeu, que rien ne garantit d'etre lu — et un
 * garde dont on ne sait pas s'il est actif n'en est pas un.
 *
 * Reste le Redirect, ici : il remplace la VALEUR, a l'endroit precis ou elle
 * part dans la chaine. `getSessionId()` n'est appele qu'une seule fois dans
 * toute la classe — releve au javap sur le jar mappe — et uniquement pour
 * cette ligne. Rien d'autre ne peut donc en patir.
 *
 * `require = 0`, comme tous les mixins de ce paquet : si la cible bouge, le
 * jeton redevient visible dans le journal et rien d'autre ne change. Refuser
 * de demarrer le jeu serait une reponse disproportionnee — et laisserait le
 * joueur sans client du tout.
 */
@Mixin(MinecraftClient.class)
public class JetonJournalMixin {

    /**
     * Ce qui s'ecrit a la place.
     *
     * On garde l'UUID : il est public, il figure deja dans le pseudo affiche
     * partout, et c'est lui qui rend la ligne utile quand on diagnostique
     * « quel compte tournait ». Seul le jeton disparait.
     */
    @Redirect(
        method = "<init>",
        at = @At(value = "INVOKE",
                 target = "Lnet/minecraft/client/session/Session;getSessionId()Ljava/lang/String;"),
        require = 0)
    private String evergreen$masquerJeton(Session session) {
        String uuid = "";
        try {
            /* `getUuidOrNull` et non `getUuid` : la 1.21 rend un UUID, qui
               peut etre absent sur un profil hors ligne incomplet. La 1.8.9,
               elle, rend une chaine — c'est la seule difference entre les
               deux versions de ce fichier. */
            java.util.UUID id = session.getUuidOrNull();
            if (id != null) uuid = id.toString();
        } catch (Throwable ignore) {
            /* Un profil incomplet ne doit pas empecher le jeu de demarrer :
               on rend alors la mention seule. */
        }
        return "token:[masque par EverGreen]:" + uuid;
    }
}
