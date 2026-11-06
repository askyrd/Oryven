package fr.evergreen.mods;

import net.minecraft.client.MinecraftClient;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.UUID;

/**
 * Le canal par lequel une emote se voit AUTREMENT que chez celui qui la
 * declenche.
 *
 * ------------------------------------------------------------------------
 * Pourquoi un canal de plugin, et pas le relais
 * ------------------------------------------------------------------------
 *
 * Le relais sait deja dire qui porte quoi : CosmeticParticlesMod y lit les
 * auras et les trainees des joueurs autour. Mais il le dit toutes les
 * SOIXANTE secondes — et ce rythme n'est pas un choix de confort, c'est ce
 * qui tient le cout de Cloudflare sous le plan gratuit (voir le commentaire
 * de REFRESH_SEC dans EverGreenPresence : la depense croit au carre du
 * nombre de joueurs).
 *
 * Une aura supporte une minute de retard : elle est permanente, et la voir
 * apparaitre tard ne change rien. Une emote dure deux secondes. Arrivee une
 * minute plus tard, elle ne se joue pas « en retard » — elle se joue sur un
 * joueur qui est ailleurs, en train de faire autre chose. Ce n'est plus la
 * meme fonction.
 *
 * Descendre le rythme du relais pour l'emote couterait le quota quotidien en
 * quelques heures, et casserait du meme coup le badge et les cosmetiques qui
 * passent par le meme chemin.
 *
 * Le canal de plugin, lui, ne coute rien : le paquet existe deja dans le
 * protocole, le serveur le relaie aux joueurs proches, et il arrive dans le
 * battement qui suit.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il faut pour que ca marche, et ce qui se passe sinon
 * ------------------------------------------------------------------------
 *
 * Il faut que le SERVEUR relaie le canal — c'est-a-dire qu'il fasse tourner
 * EverGreenPlugin. Sur un serveur qui ne le fait pas, le paquet part et
 * personne ne le reprend : l'emote reste visible par celui qui la declenche,
 * et par lui seul. Exactement ce qu'elle faisait avant.
 *
 * C'est delibere, et c'est la seule forme honnete : un client ne peut pas
 * faire parler deux joueurs entre eux a travers un serveur qui n'a pas accepte
 * de les relayer. Tout ce qui pretendrait le contraire passerait par le chat
 * ou par un martelement de touches, que les serveurs coupent — a juste titre.
 *
 * ------------------------------------------------------------------------
 * Le fil
 * ------------------------------------------------------------------------
 *
 * Un paquet arrive sur le fil de NETTY, pas sur celui du jeu. Y poser une
 * particule est un plantage differe : le monde se modifie pendant que le
 * rendu le parcourt. Les emotes recues sont donc mises en file, et le mod
 * les sort a son battement, sur le bon fil.
 */
public final class EmoteReseau {

    /**
     * Le nom du canal.
     *
     * Forme MODERNE — « espace:sujet » — bien que cet arbre vise la 1.8.9.
     *
     * La 1.8 n'impose aucune forme : un nom de canal y est une chaine
     * quelconque, et « evergreen:emote » y passe aussi bien que
     * « EverGreen|Emote ». Paper, lui, REFUSE depuis la 1.13 d'enregistrer un
     * canal qui n'a pas deux parties — et c'est un serveur moderne que la
     * plupart des joueurs 1.8.9 rejoignent aujourd'hui, au travers d'un pont
     * de version.
     *
     * Le choix est donc celui qui marche des DEUX cotes. L'ancienne forme
     * n'aurait fonctionne que sur un serveur 1.8 d'epoque, et aurait echoue
     * en silence partout ailleurs : le plugin n'aurait simplement pas pu
     * declarer le canal.
     *
     * Le meme nom est employe par l'arbre 1.21 et par le plugin. Les trois
     * doivent rester d'accord ; un seul qui derive, et l'emote cesse d'etre
     * partagee sans qu'aucune erreur n'apparaisse nulle part.
     */
    public static final String CANAL = "evergreen:emote";

    /** Forme du message. Un octet, pour pouvoir en changer sans tout casser. */
    private static final byte VERSION = 1;

    /**
     * Plafond de la file.
     *
     * Elle est remplie par le RESEAU, c'est-a-dire par quelque chose qu'on
     * ne controle pas. Un serveur bavard — ou hostile — pourrait sinon la
     * faire grossir jusqu'a ce que la memoire manque, et le jeu tomberait
     * sur une panne dont la cause serait introuvable.
     *
     * Trente-deux emotes en attente, c'est deja plus que ce qu'un ecran peut
     * montrer. Au-dela on jette les plus anciennes : perdre une emote est
     * sans consequence, s'arreter de jouer ne l'est pas.
     */
    private static final int FILE_MAX = 32;

    private static final Deque<UUID> file = new ArrayDeque<UUID>();

    private EmoteReseau() {
    }

    /* ------------------------------------------------------------------ */
    /* Emission                                                            */
    /* ------------------------------------------------------------------ */

    /**
     * Annonce au serveur qu'on vient de declencher son emote.
     *
     * On n'envoie PAS le style : le serveur le relaie tel quel, et les autres
     * clients savent deja ce que ce joueur porte — ils le tiennent du relais,
     * qui l'a verifie contre le catalogue. Laisser l'emetteur declarer son
     * style reviendrait a laisser n'importe quel client modifie afficher une
     * piece qu'il ne possede pas.
     *
     * Rien ne remonte si le serveur ne relaie pas : il n'y a pas de reponse a
     * attendre, et un canal inconnu est simplement ignore.
     */
    public static void envoyer() {
        try {
            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.getNetworkHandler() == null) return;
            /* En solo, il n'y a personne a prevenir — et le serveur integre
               n'a pas de plugin. */
            if (client.isInSingleplayer()) return;

            net.minecraft.util.PacketByteBuf corps =
                new net.minecraft.util.PacketByteBuf(io.netty.buffer.Unpooled.buffer());
            corps.writeByte(VERSION);

            client.getNetworkHandler().sendPacket(
                new net.minecraft.network.packet.c2s.play.CustomPayloadC2SPacket(CANAL, corps));

        } catch (Throwable t) {
            /* Un canal refuse, une connexion coupee, une API absente : rien
               de tout cela ne doit interrompre une emote qui, chez soi, se
               joue parfaitement. */
            EverGreenModsEntrypoint.LOGGER.warn("Emote non annoncee au serveur.");
        }
    }

    /* ------------------------------------------------------------------ */
    /* Reception                                                           */
    /* ------------------------------------------------------------------ */

    /**
     * Appele depuis le fil RESEAU par le mixin du canal.
     *
     * Ne fait que ranger : aucune lecture du monde, aucune particule. Voir
     * l'en-tete pour la raison.
     */
    public static synchronized void recevoir(byte version, UUID qui) {
        if (version != VERSION || qui == null) return;
        /* Le mod peut etre eteint, et le remplissage ne le regardait pas.
         *
         * La file se remplissait pendant tout le temps ou il l'etait —
         * jusqu'a FILE_MAX — et le rallumer rejouait d'un coup tout ce qui
         * s'y etait accumule : une salve d'emotes que personne n'avait
         * demandee, de joueurs parfois partis depuis longtemps.
         *
         * `oublier()` existait exactement pour cela. Son commentaire disait
         * « a la deconnexion : ces emotes ne concernent plus personne », et
         * aucun appel ne la nommait nulle part. Une methode d'oubli que
         * personne n'appelle est pire que son absence : elle fait croire
         * que le menage a lieu.
         *
         * Le garde est ici, et pas dans le mixin : les deux arbres ont deux
         * chemins de reception differents et un seul `recevoir`. */
        if (!ModManager.isModEnabled("cosmeticemote")) { oublier(); return; }
        if (file.size() >= FILE_MAX) file.pollFirst();
        file.addLast(qui);
    }

    /**
     * Sort une emote de la file, ou null s'il n'y en a plus.
     *
     * A appeler depuis le battement du jeu, en boucle jusqu'au null.
     */
    public static synchronized UUID prochaine() {
        return file.pollFirst();
    }

    /** Vide la file. A la deconnexion : ces emotes ne concernent plus personne. */
    private static synchronized void oublier() {
        file.clear();
    }
}
