package fr.evergreen.mods;

import net.fabricmc.fabric.api.client.networking.v1.ClientPlayNetworking;
import net.fabricmc.fabric.api.networking.v1.PayloadTypeRegistry;
import net.minecraft.client.MinecraftClient;
import net.minecraft.network.RegistryByteBuf;
import net.minecraft.network.codec.PacketCodec;
import net.minecraft.network.packet.CustomPayload;
import net.minecraft.util.Identifier;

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
 * qui tient le cout de Cloudflare sous le plan gratuit (voir REFRESH_SEC
 * dans EverGreenPresence : la depense croit au carre du nombre de joueurs).
 *
 * Une aura supporte une minute de retard : elle est permanente. Une emote
 * dure deux secondes ; arrivee une minute plus tard elle ne se joue pas « en
 * retard », elle se joue sur un joueur qui est ailleurs. Ce n'est plus la
 * meme fonction.
 *
 * Le canal de plugin, lui, ne coute rien : le paquet existe dans le
 * protocole, le serveur le relaie aux joueurs proches, et il arrive dans le
 * battement qui suit.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il faut, et ce qui se passe sinon
 * ------------------------------------------------------------------------
 *
 * Il faut que le SERVEUR relaie le canal, c'est-a-dire qu'il fasse tourner
 * EverGreenPlugin. Sinon le paquet part et personne ne le reprend : l'emote
 * reste visible par celui qui la declenche, exactement comme avant.
 *
 * C'est la seule forme honnete : un client ne peut pas faire parler deux
 * joueurs a travers un serveur qui n'a pas accepte de les relayer.
 *
 * ------------------------------------------------------------------------
 * Ce qui differe de l'arbre 1.8.9
 * ------------------------------------------------------------------------
 *
 * Le transport. Ici l'API de Fabric existe et fait le travail — declaration
 * du type de charge, codec, recepteur. L'arbre 1.8.9 n'a aucun module
 * fabric-api utilisable et intercepte le paquet par un mixin.
 *
 * Le reste est identique, y compris la file : `ClientPlayNetworking` livre
 * sur le fil RESEAU, et poser une particule depuis la revient a modifier le
 * monde pendant que le rendu le parcourt.
 */
public final class EmoteReseau {

    /**
     * Le nom du canal. Le meme que dans l'arbre 1.8.9 et dans le plugin.
     *
     * Les trois doivent rester d'accord ; un seul qui derive, et l'emote
     * cesse d'etre partagee sans qu'aucune erreur n'apparaisse nulle part.
     */
    private static final String ESPACE = "evergreen";
    private static final String SUJET = "emote";

    /** Forme du message. Un octet, pour pouvoir en changer sans tout casser. */
    private static final byte VERSION = 1;

    /**
     * Plafond de la file.
     *
     * Elle est remplie par le RESEAU, c'est-a-dire par quelque chose qu'on ne
     * controle pas. Au-dela on jette les plus anciennes : perdre une emote
     * est sans consequence, manquer de memoire ne l'est pas.
     */
    private static final int FILE_MAX = 32;

    private static final Deque<UUID> file = new ArrayDeque<>();

    private EmoteReseau() {
    }

    /* ------------------------------------------------------------------ */
    /* Le type de charge                                                   */
    /* ------------------------------------------------------------------ */

    /**
     * Les octets, tels quels.
     *
     * Un tableau brut plutot qu'un enregistrement typé : le message fait un
     * octet dans un sens et dix-sept dans l'autre, et les deux voyagent sur
     * le meme identifiant. Un codec qui decrirait les champs devrait donc
     * decrire deux formes, et choisir entre elles a la lecture — c'est
     * exactement ce que le premier octet fait deja.
     */
    public record EmotePayload(byte[] data) implements CustomPayload {

        public static final CustomPayload.Id<EmotePayload> ID =
            new CustomPayload.Id<>(Identifier.of(ESPACE, SUJET));

        public static final PacketCodec<RegistryByteBuf, EmotePayload> CODEC =
            PacketCodec.of(
                (payload, buf) -> buf.writeBytes(payload.data()),
                buf -> {
                    byte[] out = new byte[buf.readableBytes()];
                    buf.readBytes(out);
                    return new EmotePayload(out);
                });

        @Override
        public CustomPayload.Id<? extends CustomPayload> getId() {
            return ID;
        }
    }

    /**
     * Declare le canal dans les deux sens.
     *
     * Un echec ici ne doit rien emporter : l'emote reste visible chez soi,
     * et c'est tout ce qu'elle faisait avant. Throwable et non Exception —
     * une API absente leve NoSuchMethodError, qui n'en est pas une.
     */
    public static void enregistrer() {
        try {
            PayloadTypeRegistry.playC2S().register(EmotePayload.ID, EmotePayload.CODEC);
            PayloadTypeRegistry.playS2C().register(EmotePayload.ID, EmotePayload.CODEC);

            ClientPlayNetworking.registerGlobalReceiver(EmotePayload.ID,
                (payload, context) -> lire(payload.data()));

            EverGreenModsEntrypoint.LOGGER.info(
                "Canal {}:{} enregistre — les emotes se verront entre joueurs "
                + "sur les serveurs equipes du plugin.", ESPACE, SUJET);

        } catch (Throwable t) {
            EverGreenModsEntrypoint.LOGGER.warn(
                "Canal d'emote non enregistre — elles resteront visibles "
                + "par leur auteur seul.", t);
        }
    }

    /* ------------------------------------------------------------------ */
    /* Emission                                                            */
    /* ------------------------------------------------------------------ */

    /**
     * Annonce au serveur qu'on vient de declencher son emote.
     *
     * On n'envoie PAS le style : les autres clients savent deja ce que ce
     * joueur porte, et ils le tiennent du relais, qui l'a verifie contre le
     * catalogue. Laisser l'emetteur declarer son style reviendrait a laisser
     * n'importe quel client modifie afficher une piece qu'il ne possede pas.
     */
    public static void envoyer() {
        try {
            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.getNetworkHandler() == null) return;
            /* En solo il n'y a personne a prevenir, et le serveur integre n'a
               pas de plugin. */
            if (client.isInSingleplayer()) return;

            ClientPlayNetworking.send(new EmotePayload(new byte[] { VERSION }));

        } catch (Throwable t) {
            /* Un canal refuse par le serveur leve ici. Rien de tout cela ne
               doit interrompre une emote qui, chez soi, se joue bien. */
            EverGreenModsEntrypoint.LOGGER.debug("Emote non annoncee au serveur.");
        }
    }

    /* ------------------------------------------------------------------ */
    /* Reception                                                           */
    /* ------------------------------------------------------------------ */

    /** Appele depuis le fil RESEAU. Ne fait que ranger — voir l'en-tete. */
    private static void lire(byte[] brut) {
        try {
            /* Un octet de version, deux longs d'identifiant. Moins, et le
               message est tronque : on ne lit pas un tampon dont on n'a pas
               verifie qu'il contient ce qu'on va y prendre. */
            if (brut == null || brut.length < 17) return;
            if (brut[0] != VERSION) return;

            long haut = lireLong(brut, 1);
            long bas = lireLong(brut, 9);
            recevoir(new UUID(haut, bas));

        } catch (Throwable t) {
            /* Un message mal forme vient du RESEAU : il ne doit jamais
               remonter jusqu'a la boucle de paquets. */
        }
    }

    /** Gros-boutiste, comme le protocole Minecraft. */
    private static long lireLong(byte[] de, int a) {
        long v = 0;
        for (int i = 0; i < 8; i++) {
            v = (v << 8) | (de[a + i] & 0xFFL);
        }
        return v;
    }

    static synchronized void recevoir(UUID qui) {
        if (qui == null) return;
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
