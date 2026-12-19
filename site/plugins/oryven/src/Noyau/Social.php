<?php

namespace Azuriom\Plugin\Oryven\Noyau;

/**
 * Chat prive entre amis et groupes d'amis.
 *
 * Toute la regle vit ici, cote relais : le launcher n'envoie que des
 * demandes deja verifiees en FORME, et n'a aucun moyen de lire une
 * conversation dont il ne fait pas partie ni d'agrandir un groupe au-dela
 * de son plafond.
 *
 *  - Messages : entre amis ACCEPTES seulement, verifie a chaque envoi et a
 *    chaque lecture (un ami retire ou bloque ne lit plus rien). Texte de 1 a
 *    500 caracteres, sans caractere de controle. 20 messages par minute au
 *    plus par expediteur, en plus de l'ecretage par adresse du relais.
 *  - Groupes : plafond de membres = palier bancaire du CREATEUR (Basic 10,
 *    Gold 25, Black 50), relu dans la Banque a CHAQUE ajout — invitation et
 *    acceptation. Un Basic qui rejoint le groupe d'un Black compte donc dans
 *    la limite 50, et un createur redescendu en Basic garde ses membres mais
 *    n'en ajoute plus tant qu'il depasse 10.
 *
 * Independant de Laravel comme le reste du Noyau : chaque methode rend
 * [statut HTTP, corps].
 */
final class Social
{
    public const TEXTE_MAX = 500;
    public const FIL_MAX = 50;                  // messages rendus par lecture
    public const MESSAGES_MINUTE_MAX = 20;      // par expediteur
    public const CONSERVATION_MESSAGES_MS = 180 * 86400000;

    public const NOM_MAX = 32;
    public const GROUPES_CREES_MAX = 5;         // groupes dont on est createur
    public const GROUPES_MAX = 20;              // groupes dont on est membre
    public const INVITATIONS_RECUES_MAX = 30;   // invitations en attente, par joueur

    /** Plafond de membres (createur compris) selon le palier du createur. */
    public const PLAFONDS = ['basic' => 10, 'gold' => 25, 'black' => 50];

    /** Le petit jeu d'icones propose a la creation. Le launcher a le meme. */
    public const ICONES = ['etoile', 'epee', 'couronne', 'diamant', 'flamme', 'feuille', 'eclair', 'drapeau'];

    /** @var callable(): int */
    private $horloge;

    public function __construct(private Depot $d, callable $horloge, private Banque $banque)
    {
        $this->horloge = $horloge;
    }

    private function maintenant(): int
    {
        return (int) ($this->horloge)();
    }

    /** Les tables, meme description pour MySQL et SQLite. */
    public static function tables(bool $mysql): array
    {
        $id = $mysql
            ? 'id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY'
            : 'id INTEGER PRIMARY KEY AUTOINCREMENT';

        return [
            'messages' => [[
                $id,
                'de_uuid VARCHAR(36) NOT NULL',
                'a_uuid VARCHAR(36) NOT NULL',
                'texte TEXT NOT NULL',
                'cree_ms BIGINT NOT NULL',
                'lu TINYINT NOT NULL DEFAULT 0',
            ], ['de_uuid', 'a_uuid', 'cree_ms']],
            'groupes' => [[
                $id,
                "nom VARCHAR(32) NOT NULL DEFAULT ''",
                "icone VARCHAR(16) NOT NULL DEFAULT 'etoile'",
                'createur_uuid VARCHAR(36) NOT NULL',
                "createur_pseudo VARCHAR(32) NOT NULL DEFAULT ''",
                'cree_ms BIGINT NOT NULL',
            ], ['createur_uuid']],
            'groupe_membres' => [[
                'groupe_id BIGINT NOT NULL',
                'uuid VARCHAR(36) NOT NULL',
                "pseudo VARCHAR(32) NOT NULL DEFAULT ''",
                'rejoint_ms BIGINT NOT NULL',
                'PRIMARY KEY (groupe_id, uuid)',
            ], ['uuid']],
            'groupe_invitations' => [[
                $id,
                'groupe_id BIGINT NOT NULL',
                'invite_uuid VARCHAR(36) NOT NULL',
                "invite_pseudo VARCHAR(32) NOT NULL DEFAULT ''",
                'par_uuid VARCHAR(36) NOT NULL',
                "par_pseudo VARCHAR(32) NOT NULL DEFAULT ''",
                'cree_ms BIGINT NOT NULL',
            ], ['groupe_id', 'invite_uuid']],
        ];
    }

    /* ------------------------------------------------------------------ */
    /* Outils                                                              */
    /* ------------------------------------------------------------------ */

    private static function refus(int $code, string $erreur, array $plus = []): array
    {
        return [$code, ['ok' => false, 'error' => $erreur] + $plus];
    }

    /** Identifiant numerique positif, ou null. */
    private static function idNum(mixed $brut): ?int
    {
        $s = is_int($brut) ? (string) $brut : (is_string($brut) ? $brut : '');

        return preg_match('/^[1-9]\d{0,17}$/', $s) ? (int) $s : null;
    }

    /** L'amitie acceptee entre deux joueurs, avec le pseudo de l'autre, ou null. */
    private function amitie(string $moi, string $autre): ?array
    {
        $r = $this->d->un(
            "SELECT * FROM amities WHERE status = 'accepted' AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))",
            [$moi, $autre, $autre, $moi]);
        if ($r === null) {
            return null;
        }

        return ['uuid' => $autre, 'pseudo' => $r['requester_id'] === $moi ? $r['addressee_pseudo'] : $r['requester_pseudo']];
    }

    /** Nettoie un texte libre : controle retire, espaces de bord retires. Null si invalide. */
    private static function texte(mixed $brut, int $max): ?string
    {
        if (! is_string($brut) || ! mb_check_encoding($brut, 'UTF-8')) {
            return null;
        }
        /* Retours a la ligne gardes (un message peut en avoir), tout autre
           caractere de controle retire, y compris les marques de direction
           qui retournent l'affichage d'un pseudo. « § » (U+00A7) aussi : le jeu le lit comme un code de couleur,
           et un message pourrait sinon se faire passer pour une alerte du systeme. Espaces de largeur nulle
           retires : ils permettent des textes invisibles et des pseudos qui se ressemblent. */
        $t = preg_replace('/[\x{0000}-\x{0009}\x{000B}-\x{001F}\x{007F}-\x{00A0}\x{00A7}\x{200B}-\x{200F}\x{2060}\x{FEFF}\x{200E}\x{200F}\x{202A}-\x{202E}\x{2066}-\x{2069}]/u', '', $brut);
        $t = trim(str_replace("\r", '', (string) $t));
        if ($t === '' || mb_strlen($t) > $max) {
            return null;
        }

        return $t;
    }

    /* ------------------------------------------------------------------ */
    /* Chat prive                                                          */
    /* ------------------------------------------------------------------ */

    private static function message(array $m): array
    {
        return [
            'id' => (string) $m['id'],
            'from' => $m['de_uuid'],
            'to' => $m['a_uuid'],
            'text' => $m['texte'],
            'at' => (int) $m['cree_ms'],
            'read' => (int) $m['lu'] === 1,
        ];
    }

    public function envoyer(array $id, array $b): array
    {
        $moi = $id['uuid'];
        $cible = Regles::uuidCanonique($b['to_uuid'] ?? '');
        if ($cible === '' || $cible === $moi) {
            return self::refus(400, 'destinataire_invalide');
        }
        if (! is_string($b['text'] ?? null) || mb_strlen((string) $b['text']) > self::TEXTE_MAX * 2) {
            return self::refus(400, 'texte_invalide', ['max' => self::TEXTE_MAX]);
        }
        $texte = self::texte($b['text'], self::TEXTE_MAX);
        if ($texte === null) {
            return self::refus(400, 'texte_invalide', ['max' => self::TEXTE_MAX]);
        }
        if ($this->amitie($moi, $cible) === null) {
            return self::refus(403, 'pas_ami');
        }
        $t = $this->maintenant();
        $recents = (int) ($this->d->un('SELECT COUNT(*) AS n FROM messages WHERE de_uuid = ? AND cree_ms > ?',
            [$moi, $t - 60000])['n'] ?? 0);
        if ($recents >= self::MESSAGES_MINUTE_MAX) {
            return self::refus(429, 'trop_de_messages');
        }

        $ligne = ['de_uuid' => $moi, 'a_uuid' => $cible, 'texte' => $texte, 'cree_ms' => $t, 'lu' => 0];
        $ligne['id'] = $this->d->inserer('messages', $ligne);

        return [200, ['ok' => true, 'message' => self::message($ligne)]];
    }

    /**
     * Le fil avec un ami. `after_id` : seulement les plus recents (releve
     * periodique). `before_id` : la page plus ancienne (historique). Sans
     * l'un ni l'autre : les 50 derniers. Marque comme lus les messages RECUS
     * rendus.
     */
    public function fil(array $id, array $b): array
    {
        $moi = $id['uuid'];
        $autre = Regles::uuidCanonique($b['with_uuid'] ?? '');
        if ($autre === '' || $autre === $moi) {
            return self::refus(400, 'destinataire_invalide');
        }
        $ami = $this->amitie($moi, $autre);
        if ($ami === null) {
            return self::refus(403, 'pas_ami');
        }

        $borne = fn (string $k) => (! array_key_exists($k, $b) || $b[$k] === null || $b[$k] === 0 || $b[$k] === '0')
            ? 0 : self::idNum($b[$k]);
        $apres = $borne('after_id');
        $avant = $borne('before_id');
        if ($apres === null || $avant === null) {
            return self::refus(400, 'requete_invalide');
        }

        $sql = 'SELECT * FROM messages WHERE ((de_uuid = ? AND a_uuid = ?) OR (de_uuid = ? AND a_uuid = ?))';
        $p = [$moi, $autre, $autre, $moi];
        if ($apres > 0) {
            $sql .= ' AND id > ?';
            $p[] = $apres;
        }
        if ($avant > 0) {
            $sql .= ' AND id < ?';
            $p[] = $avant;
        }
        /* Toujours les plus RECENTS d'abord pour borner, puis remis dans
           l'ordre de lecture. */
        $lignes = array_reverse($this->d->tous($sql.' ORDER BY id DESC LIMIT '.(self::FIL_MAX + 1), $p));
        $plus = count($lignes) > self::FIL_MAX;
        if ($plus) {
            array_shift($lignes);
        }

        $maxRecu = 0;
        foreach ($lignes as $m) {
            if ($m['a_uuid'] === $moi && (int) $m['lu'] === 0) {
                $maxRecu = max($maxRecu, (int) $m['id']);
            }
        }
        if ($maxRecu > 0) {
            $this->d->executer('UPDATE messages SET lu = 1 WHERE de_uuid = ? AND a_uuid = ? AND lu = 0 AND id <= ?',
                [$autre, $moi, $maxRecu]);
        }

        return [200, [
            'ok' => true,
            'with' => $ami,
            'messages' => array_map(fn ($m) => self::message($m), $lignes),
            'has_more' => $plus && $apres === 0,
        ]];
    }

    /** Messages non lus, par ami, et invitations de groupe en attente. */
    public function nonLus(array $id): array
    {
        $moi = $id['uuid'];
        $lignes = $this->d->tous(
            'SELECT de_uuid, COUNT(*) AS n, MAX(id) AS dernier FROM messages WHERE a_uuid = ? AND lu = 0 GROUP BY de_uuid',
            [$moi]);
        $conv = [];
        $total = 0;
        foreach ($lignes as $l) {
            /* Un ancien ami ne compte plus : ses messages ne se lisent plus. */
            $ami = $this->amitie($moi, (string) $l['de_uuid']);
            if ($ami === null) {
                continue;
            }
            $dernier = $this->d->un('SELECT texte FROM messages WHERE id = ?', [(int) $l['dernier']]);
            $conv[] = [
                'uuid' => $ami['uuid'], 'pseudo' => $ami['pseudo'], 'n' => (int) $l['n'],
                'last_id' => (string) $l['dernier'],
                'preview' => mb_substr((string) ($dernier['texte'] ?? ''), 0, 80),
            ];
            $total += (int) $l['n'];
        }
        $inv = (int) ($this->d->un('SELECT COUNT(*) AS n FROM groupe_invitations WHERE invite_uuid = ?', [$moi])['n'] ?? 0);

        return [200, ['ok' => true, 'conversations' => $conv, 'total' => $total, 'invitations' => $inv]];
    }

    /* ------------------------------------------------------------------ */
    /* Groupes                                                             */
    /* ------------------------------------------------------------------ */

    /** Plafond de membres du groupe, lu sur le palier ACTUEL du createur. */
    public function plafond(string $createur): int
    {
        return self::PLAFONDS[$this->banque->tierPour($createur)] ?? self::PLAFONDS['basic'];
    }

    private function groupe(mixed $brut): ?array
    {
        $gid = self::idNum($brut);

        return $gid === null ? null : $this->d->un('SELECT * FROM groupes WHERE id = ?', [$gid]);
    }

    private function membre(int $gid, string $uuid): bool
    {
        return $this->d->un('SELECT uuid FROM groupe_membres WHERE groupe_id = ? AND uuid = ?', [$gid, $uuid]) !== null;
    }

    private function nombreMembres(int $gid): int
    {
        return (int) ($this->d->un('SELECT COUNT(*) AS n FROM groupe_membres WHERE groupe_id = ?', [$gid])['n'] ?? 0);
    }

    private function nombreGroupes(string $uuid): int
    {
        return (int) ($this->d->un('SELECT COUNT(*) AS n FROM groupe_membres WHERE uuid = ?', [$uuid])['n'] ?? 0);
    }

    private function vueGroupe(array $g, string $moi): array
    {
        $membres = $this->d->tous('SELECT uuid, pseudo, rejoint_ms FROM groupe_membres WHERE groupe_id = ? ORDER BY rejoint_ms, uuid',
            [(int) $g['id']]);
        $attente = $this->d->tous('SELECT id, invite_uuid, invite_pseudo FROM groupe_invitations WHERE groupe_id = ? ORDER BY id',
            [(int) $g['id']]);

        return [
            'id' => (string) $g['id'],
            'name' => $g['nom'],
            'icon' => $g['icone'],
            'creator_uuid' => $g['createur_uuid'],
            'creator_pseudo' => $g['createur_pseudo'],
            'is_creator' => $g['createur_uuid'] === $moi,
            'max' => $this->plafond($g['createur_uuid']),
            'members' => array_map(fn ($m) => [
                'uuid' => $m['uuid'], 'pseudo' => $m['pseudo'], 'joined' => (int) $m['rejoint_ms'],
                'creator' => $m['uuid'] === $g['createur_uuid'],
            ], $membres),
            'pending' => array_map(fn ($i) => [
                'id' => (string) $i['id'], 'uuid' => $i['invite_uuid'], 'pseudo' => $i['invite_pseudo'],
            ], $attente),
        ];
    }

    public function lister(array $id): array
    {
        $moi = $id['uuid'];
        $groupes = $this->d->tous(
            'SELECT g.* FROM groupes g JOIN groupe_membres m ON m.groupe_id = g.id WHERE m.uuid = ? ORDER BY g.id', [$moi]);
        $inv = $this->d->tous(
            'SELECT i.id, i.par_pseudo, i.cree_ms, g.id AS gid, g.nom, g.icone, g.createur_uuid, g.createur_pseudo '
            .'FROM groupe_invitations i JOIN groupes g ON g.id = i.groupe_id WHERE i.invite_uuid = ? ORDER BY i.id', [$moi]);

        return [200, [
            'ok' => true,
            'groups' => array_map(fn ($g) => $this->vueGroupe($g, $moi), $groupes),
            'invitations' => array_map(fn ($i) => [
                'id' => (string) $i['id'], 'group_id' => (string) $i['gid'], 'name' => $i['nom'], 'icon' => $i['icone'],
                'creator_pseudo' => $i['createur_pseudo'], 'from_pseudo' => $i['par_pseudo'], 'at' => (int) $i['cree_ms'],
                'members' => $this->nombreMembres((int) $i['gid']), 'max' => $this->plafond($i['createur_uuid']),
            ], $inv),
            'icons' => self::ICONES,
        ]];
    }

    public function creer(array $id, array $b): array
    {
        $moi = $id['uuid'];
        $nom = self::texte($b['name'] ?? null, self::NOM_MAX);
        if ($nom === null || str_contains($nom, "\n")) {
            return self::refus(400, 'nom_invalide', ['max' => self::NOM_MAX]);
        }
        $icone = (string) ($b['icon'] ?? '');
        if (! in_array($icone, self::ICONES, true)) {
            return self::refus(400, 'icone_invalide');
        }

        return $this->d->transaction(function () use ($id, $moi, $nom, $icone) {
            $crees = (int) ($this->d->un('SELECT COUNT(*) AS n FROM groupes WHERE createur_uuid = ?', [$moi])['n'] ?? 0);
            if ($crees >= self::GROUPES_CREES_MAX) {
                return self::refus(409, 'trop_de_groupes_crees', ['max' => self::GROUPES_CREES_MAX]);
            }
            if ($this->nombreGroupes($moi) >= self::GROUPES_MAX) {
                return self::refus(409, 'trop_de_groupes', ['max' => self::GROUPES_MAX]);
            }
            $t = $this->maintenant();
            $g = ['nom' => $nom, 'icone' => $icone, 'createur_uuid' => $moi, 'createur_pseudo' => $id['name'], 'cree_ms' => $t];
            $g['id'] = $this->d->inserer('groupes', $g);
            $this->d->inserer('groupe_membres', ['groupe_id' => $g['id'], 'uuid' => $moi, 'pseudo' => $id['name'], 'rejoint_ms' => $t]);

            return [200, ['ok' => true, 'group' => $this->vueGroupe($g, $moi)]];
        });
    }

    /** Un membre invite un de SES amis acceptes. */
    public function inviter(array $id, array $b): array
    {
        $moi = $id['uuid'];
        $cible = Regles::uuidCanonique($b['target_uuid'] ?? '');
        if ($cible === '' || $cible === $moi) {
            return self::refus(400, 'destinataire_invalide');
        }

        return $this->d->transaction(function () use ($id, $moi, $cible, $b) {
            $g = $this->groupe($b['group_id'] ?? null);
            if ($g === null) {
                return self::refus(404, 'groupe_introuvable');
            }
            $gid = (int) $g['id'];
            /* Verrou sur la ligne du groupe : deux invitations simultanees ne
               depassent pas le plafond ensemble. */
            $this->d->un('SELECT id FROM groupes WHERE id = ?'.$this->d->pourMaj(), [$gid]);
            if (! $this->membre($gid, $moi)) {
                return self::refus(403, 'pas_membre');
            }
            $ami = $this->amitie($moi, $cible);
            if ($ami === null) {
                return self::refus(403, 'pas_ami');
            }
            if ($this->membre($gid, $cible)) {
                return self::refus(409, 'deja_membre');
            }
            if ($this->d->un('SELECT id FROM groupe_invitations WHERE groupe_id = ? AND invite_uuid = ?', [$gid, $cible]) !== null) {
                return self::refus(409, 'deja_invite');
            }
            $recues = (int) ($this->d->un('SELECT COUNT(*) AS n FROM groupe_invitations WHERE invite_uuid = ?', [$cible])['n'] ?? 0);
            if ($recues >= self::INVITATIONS_RECUES_MAX) {
                return self::refus(429, 'trop_d_invitations');
            }
            /* Membres ET invitations en attente : on n'invite pas plus de
               monde que le groupe ne peut en recevoir. */
            $max = $this->plafond($g['createur_uuid']);
            $occupes = $this->nombreMembres($gid)
                + (int) ($this->d->un('SELECT COUNT(*) AS n FROM groupe_invitations WHERE groupe_id = ?', [$gid])['n'] ?? 0);
            if ($occupes >= $max) {
                return self::refus(409, 'groupe_plein', ['max' => $max]);
            }
            $inv = [
                'groupe_id' => $gid, 'invite_uuid' => $cible, 'invite_pseudo' => mb_substr((string) $ami['pseudo'], 0, 32),
                'par_uuid' => $moi, 'par_pseudo' => $id['name'], 'cree_ms' => $this->maintenant(),
            ];
            $inv['id'] = $this->d->inserer('groupe_invitations', $inv);

            return [200, ['ok' => true, 'invitation_id' => (string) $inv['id']]];
        });
    }

    /** L'invite accepte (rejoint) ou refuse. */
    public function repondre(array $id, array $b): array
    {
        $moi = $id['uuid'];
        $iid = self::idNum($b['invitation_id'] ?? null);
        $action = (string) ($b['action'] ?? '');
        if ($iid === null || ! in_array($action, ['accept', 'decline'], true)) {
            return self::refus(400, 'requete_invalide');
        }

        return $this->d->transaction(function () use ($id, $moi, $iid, $action) {
            $inv = $this->d->un('SELECT * FROM groupe_invitations WHERE id = ?', [$iid]);
            if ($inv === null) {
                return self::refus(404, 'invitation_introuvable');
            }
            if ($inv['invite_uuid'] !== $moi) {
                return self::refus(403, 'non_autorise');
            }
            $gid = (int) $inv['groupe_id'];
            if ($action === 'decline') {
                $this->d->executer('DELETE FROM groupe_invitations WHERE id = ?', [$iid]);

                return [200, ['ok' => true, 'removed' => true]];
            }
            $g = $this->d->un('SELECT * FROM groupes WHERE id = ?'.$this->d->pourMaj(), [$gid]);
            if ($g === null) {
                $this->d->executer('DELETE FROM groupe_invitations WHERE id = ?', [$iid]);

                return self::refus(404, 'groupe_introuvable');
            }
            if ($this->nombreGroupes($moi) >= self::GROUPES_MAX) {
                return self::refus(409, 'trop_de_groupes', ['max' => self::GROUPES_MAX]);
            }
            /* Le plafond se relit ICI aussi : le createur a pu changer de
               palier, ou d'autres invites ont pu rejoindre entre-temps. */
            $max = $this->plafond($g['createur_uuid']);
            if ($this->nombreMembres($gid) >= $max) {
                return self::refus(409, 'groupe_plein', ['max' => $max]);
            }
            $this->d->executer('DELETE FROM groupe_invitations WHERE id = ?', [$iid]);
            $this->d->insererSiAbsent('groupe_membres', [
                'groupe_id' => $gid, 'uuid' => $moi, 'pseudo' => $id['name'], 'rejoint_ms' => $this->maintenant(),
            ]);

            return [200, ['ok' => true, 'group' => $this->vueGroupe($g, $moi)]];
        });
    }

    /** Quitter. Le createur qui part dissout le groupe : il en porte le plafond. */
    public function quitter(array $id, array $b): array
    {
        $moi = $id['uuid'];
        $g = $this->groupe($b['group_id'] ?? null);
        if ($g === null) {
            return self::refus(404, 'groupe_introuvable');
        }
        $gid = (int) $g['id'];
        if (! $this->membre($gid, $moi)) {
            return self::refus(403, 'pas_membre');
        }
        if ($g['createur_uuid'] === $moi) {
            $this->dissoudre($gid);

            return [200, ['ok' => true, 'dissolved' => true]];
        }
        $this->d->executer('DELETE FROM groupe_membres WHERE groupe_id = ? AND uuid = ?', [$gid, $moi]);

        return [200, ['ok' => true, 'left' => true]];
    }

    private function dissoudre(int $gid): void
    {
        $this->d->transaction(function () use ($gid) {
            $this->d->executer('DELETE FROM groupe_invitations WHERE groupe_id = ?', [$gid]);
            $this->d->executer('DELETE FROM groupe_membres WHERE groupe_id = ?', [$gid]);
            $this->d->executer('DELETE FROM groupes WHERE id = ?', [$gid]);
        });
    }

    /** Gestion par le createur : renommer, changer l'icone, expulser, annuler une invitation, dissoudre. */
    public function gerer(array $id, array $b): array
    {
        $moi = $id['uuid'];
        $g = $this->groupe($b['group_id'] ?? null);
        if ($g === null) {
            return self::refus(404, 'groupe_introuvable');
        }
        $gid = (int) $g['id'];
        if ($g['createur_uuid'] !== $moi) {
            return self::refus(403, 'reserve_createur');
        }
        switch ((string) ($b['action'] ?? '')) {
            case 'rename':
                $nom = self::texte($b['name'] ?? null, self::NOM_MAX);
                if ($nom === null || str_contains($nom, "\n")) {
                    return self::refus(400, 'nom_invalide', ['max' => self::NOM_MAX]);
                }
                $icone = array_key_exists('icon', $b) ? (string) $b['icon'] : $g['icone'];
                if (! in_array($icone, self::ICONES, true)) {
                    return self::refus(400, 'icone_invalide');
                }
                $this->d->executer('UPDATE groupes SET nom = ?, icone = ? WHERE id = ?', [$nom, $icone, $gid]);
                break;
            case 'kick':
                $cible = Regles::uuidCanonique($b['target_uuid'] ?? '');
                if ($cible === '' || $cible === $moi) {
                    return self::refus(400, 'destinataire_invalide');
                }
                if (! $this->membre($gid, $cible)) {
                    return self::refus(404, 'pas_membre');
                }
                $this->d->executer('DELETE FROM groupe_membres WHERE groupe_id = ? AND uuid = ?', [$gid, $cible]);
                break;
            case 'cancel_invite':
                $iid = self::idNum($b['invitation_id'] ?? null);
                if ($iid === null || $this->d->executer('DELETE FROM groupe_invitations WHERE id = ? AND groupe_id = ?', [$iid, $gid]) === 0) {
                    return self::refus(404, 'invitation_introuvable');
                }
                break;
            case 'dissolve':
                $this->dissoudre($gid);

                return [200, ['ok' => true, 'dissolved' => true]];
            default:
                return self::refus(400, 'action_inconnue');
        }

        return [200, ['ok' => true, 'group' => $this->vueGroupe($this->d->un('SELECT * FROM groupes WHERE id = ?', [$gid]), $moi)]];
    }

    /* ------------------------------------------------------------------ */
    /* Menage et effacement                                                */
    /* ------------------------------------------------------------------ */

    /** Messages de plus de 180 jours. Appele par le menage occasionnel du relais. */
    public static function purger(Depot $d, int $t): void
    {
        $d->executer('DELETE FROM messages WHERE cree_ms < ?', [$t - self::CONSERVATION_MESSAGES_MS]);
    }

    /** Effacement des donnees d'un joueur (RGPD) : ses messages, ses groupes, ses invitations. */
    public static function effacer(Depot $d, string $uuid): void
    {
        $d->executer('DELETE FROM messages WHERE de_uuid = ? OR a_uuid = ?', [$uuid, $uuid]);
        foreach ($d->tous('SELECT id FROM groupes WHERE createur_uuid = ?', [$uuid]) as $g) {
            $d->executer('DELETE FROM groupe_invitations WHERE groupe_id = ?', [(int) $g['id']]);
            $d->executer('DELETE FROM groupe_membres WHERE groupe_id = ?', [(int) $g['id']]);
            $d->executer('DELETE FROM groupes WHERE id = ?', [(int) $g['id']]);
        }
        $d->executer('DELETE FROM groupe_membres WHERE uuid = ?', [$uuid]);
        $d->executer('DELETE FROM groupe_invitations WHERE invite_uuid = ? OR par_uuid = ?', [$uuid, $uuid]);
    }
}
