<?php

namespace Azuriom\Plugin\Oryven\Noyau;

use InvalidArgumentException;
use RuntimeException;

/**
 * Qui peut telecharger le launcher.
 *
 * L'archive vit dans un depot GitHub PRIVE : son lien direct ne mene a rien
 * sans authentification. Le site, lui, detient un jeton de LECTURE et, quand
 * le telechargement est permis, demande a GitHub un lien signe de quelques
 * minutes vers lequel il redirige le navigateur. Le fichier ne transite donc
 * jamais par l'hebergement : zero octet stocke, zero bande passante.
 *
 * Deux portes :
 *   - la porte publique (/telecharger), ouverte seulement quand le launcher
 *     est « publie » ;
 *   - les invitations (/telecharger/{jeton}) : N utilisations (1 par
 *     defaut), une date d'expiration, revocables. Elles marchent meme quand
 *     le launcher n'est pas publie : c'est tout leur interet.
 *
 * Le jeton d'invitation n'est JAMAIS stocke : seule son empreinte SHA-256
 * l'est. Il est montre une fois, a l'administrateur qui le cree.
 * Une utilisation se consomme par un UPDATE conditionnel unique : deux clics
 * simultanes ne peuvent pas depasser le maximum.
 */
final class Distribution
{
    public const DEPOT_DEFAUT = 'askyrd/EverGreen-Client-Releases';
    public const MAX_UTILISATIONS = 20;
    public const MAX_HEURES = 720;

    /** @var callable(): int */
    private $horloge;
    /** @var callable(string): string */
    private $chiffrer;
    /** @var callable(string): string */
    private $dechiffrer;
    /** @var callable(string, array): array{0:int,1:array,2:string} */
    private $http;

    public function __construct(private Depot $d, array $options = [])
    {
        $this->horloge = $options['horloge'] ?? [Jetons::class, 'maintenantMs'];
        $this->chiffrer = $options['chiffrer'] ?? fn (string $s) => $s;
        $this->dechiffrer = $options['dechiffrer'] ?? fn (string $s) => $s;
        $this->http = $options['http'] ?? [self::class, 'requete'];
    }

    public static function tables(bool $mysql): array
    {
        $id = $mysql
            ? 'id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY'
            : 'id INTEGER PRIMARY KEY AUTOINCREMENT';

        return [
            'invitations' => [[
                $id,
                'empreinte CHAR(64) NOT NULL UNIQUE',
                "note VARCHAR(64) NOT NULL DEFAULT ''",
                'max_utilisations INT NOT NULL DEFAULT 1',
                'utilisations INT NOT NULL DEFAULT 0',
                'expire_ms BIGINT NOT NULL',
                'revoque TINYINT NOT NULL DEFAULT 0',
                "cree_par VARCHAR(64) NOT NULL DEFAULT ''",
                'cree_le VARCHAR(25) NOT NULL',
            ], []],
            'telechargements' => [[
                $id,
                'invitation_id BIGINT NULL',
                "source VARCHAR(12) NOT NULL DEFAULT ''",
                "version VARCHAR(32) NOT NULL DEFAULT ''",
                "empreinte_ip CHAR(16) NOT NULL DEFAULT ''",
                'cree_le VARCHAR(25) NOT NULL',
            ], ['invitation_id']],
        ];
    }

    private function maintenant(): int
    {
        return ($this->horloge)();
    }

    private function exiger(bool $condition, string $message): void
    {
        if (! $condition) {
            throw new InvalidArgumentException($message);
        }
    }

    public static function empreinte(string $jeton): string
    {
        return hash('sha256', 'oryven-invitation|'.$jeton);
    }

    /* ------------------------------------------------------------------ */
    /* Publication et reglages                                             */
    /* ------------------------------------------------------------------ */

    public function estPublie(): bool
    {
        $this->d->mettreANiveau();

        return $this->d->reglage('launcher_publie') === '1';
    }

    public function poserPublication(bool $publie): void
    {
        $this->d->mettreANiveau();
        $this->d->poserReglage('launcher_publie', $publie ? '1' : '0');
    }

    public function depot(): string
    {
        $v = (string) $this->d->reglage('github_depot');

        return $v !== '' ? $v : self::DEPOT_DEFAUT;
    }

    public function poserDepot(string $depot): void
    {
        $depot = trim($depot);
        $this->exiger(preg_match('#^[A-Za-z0-9_.-]{1,39}/[A-Za-z0-9_.-]{1,100}$#', $depot) === 1,
            'Depot attendu sous la forme proprietaire/nom.');
        $this->d->poserReglage('github_depot', $depot);
    }

    public function jetonPose(): bool
    {
        return (string) $this->d->reglage('github_jeton') !== '';
    }

    /** Le jeton GitHub, chiffre au repos ; jamais relu par le panneau. */
    public function poserJeton(string $jeton): void
    {
        $jeton = trim($jeton);
        $this->exiger($jeton === '' || preg_match('/^[A-Za-z0-9_]{20,255}$/', $jeton) === 1,
            'Ce jeton GitHub n\'a pas la bonne forme (github_pat_... ou ghp_...).');
        $this->d->poserReglage('github_jeton', $jeton === '' ? '' : ($this->chiffrer)($jeton));
    }

    private function jeton(): string
    {
        $c = (string) $this->d->reglage('github_jeton');

        return $c === '' ? '' : ($this->dechiffrer)($c);
    }

    /* ------------------------------------------------------------------ */
    /* Invitations                                                         */
    /* ------------------------------------------------------------------ */

    /** Cree une invitation ; rend le jeton en clair (a montrer UNE fois). */
    public function creerInvitation(string $note, int $max, int $heures, string $admin): string
    {
        $this->d->mettreANiveau();
        $this->exiger($max >= 1 && $max <= self::MAX_UTILISATIONS, 'Entre 1 et '.self::MAX_UTILISATIONS.' telechargements.');
        $this->exiger($heures >= 1 && $heures <= self::MAX_HEURES, 'Duree entre 1 heure et 30 jours.');
        $jeton = rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '=');
        $note = mb_substr(trim(preg_replace('/[\x00-\x1F\x7F]/u', '', $note) ?? ''), 0, 64);
        $t = $this->maintenant();
        $this->d->inserer('invitations', [
            'empreinte' => self::empreinte($jeton), 'note' => $note, 'max_utilisations' => $max, 'utilisations' => 0,
            'expire_ms' => $t + $heures * 3600000, 'revoque' => 0, 'cree_par' => mb_substr($admin, 0, 64),
            'cree_le' => Regles::iso($t),
        ]);

        return $jeton;
    }

    public function invitations(int $limite = 50): array
    {
        $this->d->mettreANiveau();
        $t = $this->maintenant();
        $lignes = $this->d->tous('SELECT id, note, max_utilisations, utilisations, expire_ms, revoque, cree_par, cree_le'
            .' FROM invitations ORDER BY id DESC LIMIT '.max(1, min(200, $limite)));
        foreach ($lignes as &$l) {
            $l['etat'] = (int) $l['revoque'] === 1 ? 'revoquee'
                : ((int) $l['utilisations'] >= (int) $l['max_utilisations'] ? 'utilisee'
                : ((int) $l['expire_ms'] <= $t ? 'expiree' : 'active'));
        }

        return $lignes;
    }

    public function revoquer(int $id): void
    {
        $this->d->mettreANiveau();
        $this->exiger($this->d->un('SELECT id FROM invitations WHERE id = ?', [$id]) !== null, 'Invitation introuvable.');
        $this->d->executer('UPDATE invitations SET revoque = 1 WHERE id = ?', [$id]);
    }

    public function revoquerToutes(): int
    {
        $this->d->mettreANiveau();

        return $this->d->executer('UPDATE invitations SET revoque = 1 WHERE revoque = 0');
    }

    /** L'invitation si elle peut encore servir, sinon null. Ne consomme rien. */
    public function invitationValide(string $jeton): ?array
    {
        if (preg_match('/^[A-Za-z0-9_-]{16,64}$/', $jeton) !== 1) {
            return null;
        }
        $this->d->mettreANiveau();

        return $this->d->un('SELECT * FROM invitations WHERE empreinte = ? AND revoque = 0 AND expire_ms > ?'
            .' AND utilisations < max_utilisations', [self::empreinte($jeton), $this->maintenant()]);
    }

    /** Consomme une utilisation, atomiquement. Faux si l'invitation ne sert plus. */
    public function consommer(string $jeton): bool
    {
        return $this->d->executer('UPDATE invitations SET utilisations = utilisations + 1 WHERE empreinte = ?'
            .' AND revoque = 0 AND expire_ms > ? AND utilisations < max_utilisations',
            [self::empreinte($jeton), $this->maintenant()]) === 1;
    }

    public function journaliser(string $source, ?int $invitationId, string $version, string $ip): void
    {
        $this->d->inserer('telechargements', [
            'invitation_id' => $invitationId, 'source' => mb_substr($source, 0, 12), 'version' => mb_substr($version, 0, 32),
            'empreinte_ip' => substr(hash('sha256', 'oryven-ip|'.$ip), 0, 16), 'cree_le' => Regles::iso($this->maintenant()),
        ]);
    }

    public function telechargements(int $limite = 50): array
    {
        $this->d->mettreANiveau();

        return $this->d->tous('SELECT t.*, i.note FROM telechargements t LEFT JOIN invitations i ON i.id = t.invitation_id'
            .' ORDER BY t.id DESC LIMIT '.max(1, min(500, $limite)));
    }

    /* ------------------------------------------------------------------ */
    /* Le lien de telechargement                                           */
    /* ------------------------------------------------------------------ */

    /** La derniere version publiee dans le panneau, ou null. */
    public function versionActuelle(): ?array
    {
        return $this->d->un('SELECT * FROM versions ORDER BY publie_le DESC, id DESC LIMIT 1');
    }

    /**
     * Le lien a donner au navigateur pour l'URL enregistree dans la version.
     *
     * Une release GitHub du depot configure est resolue en lien signe de
     * quelques minutes (depot prive). Tout autre lien https est rendu tel
     * quel. Leve RuntimeException si GitHub refuse ou ne repond pas.
     */
    public function lienTemporaire(string $url): string
    {
        $depot = preg_quote($this->depot(), '#');
        if (preg_match('#^https://github\.com/'.$depot.'/releases/download/([^/]+)/([^/?\#]+)$#i', $url, $m) !== 1) {
            $this->exiger(str_starts_with($url, 'https://'), 'Lien de telechargement invalide.');

            return $url;
        }
        $jeton = $this->jeton();
        if ($jeton === '') {
            throw new RuntimeException('aucun jeton GitHub pose dans le panneau');
        }
        $tag = rawurldecode($m[1]);
        $nom = rawurldecode($m[2]);
        $entetes = ['Authorization: Bearer '.$jeton, 'Accept: application/vnd.github+json', 'X-GitHub-Api-Version: 2022-11-28'];
        [$statut, , $corps] = ($this->http)('https://api.github.com/repos/'.$this->depot().'/releases/tags/'.rawurlencode($tag), $entetes);
        if ($statut !== 200) {
            throw new RuntimeException('release '.$tag.' introuvable (HTTP '.$statut.')');
        }
        $release = json_decode($corps, true);
        $asset = null;
        foreach ((array) ($release['assets'] ?? []) as $a) {
            if (($a['name'] ?? null) === $nom) {
                $asset = $a;
                break;
            }
        }
        if ($asset === null || ! isset($asset['url'])) {
            throw new RuntimeException('fichier '.$nom.' absent de la release '.$tag);
        }
        $entetes[1] = 'Accept: application/octet-stream';
        [$statut, $reponse] = ($this->http)((string) $asset['url'], $entetes);
        $lieu = (string) ($reponse['location'] ?? '');
        if (($statut !== 302 && $statut !== 301 && $statut !== 307) || ! str_starts_with($lieu, 'https://')) {
            throw new RuntimeException('GitHub n\'a pas donne de lien signe (HTTP '.$statut.')');
        }

        return $lieu;
    }

    /* ------------------------------------------------------------------ */
    /* Les fichiers de mise a jour du launcher                             */
    /* ------------------------------------------------------------------ */

    /** Ce que le launcher peut demander, et le nom de chaque fichier dans la release. */
    private const FICHIERS_MAJ = [
        'manifeste' => 'update-manifest.json',
        'signature' => 'update-manifest.sig',
        'charge' => 'update-payload.bin',
    ];

    /**
     * Le lien signe (quelques minutes) d'un fichier de mise a jour de la DERNIERE
     * version publiee. Rend [version, lien]. Leve RuntimeException si rien n'est
     * publie ou si GitHub refuse : le launcher joue alors avec sa version actuelle.
     *
     * Seuls les trois noms ci-dessus sont servis : le launcher ne choisit jamais
     * un chemin, donc ne peut pas faire resoudre un autre fichier du depot.
     */
    public function lienMaj(string $nom): array
    {
        $fichier = self::FICHIERS_MAJ[$nom] ?? null;
        if ($fichier === null) {
            throw new InvalidArgumentException('Fichier de mise a jour inconnu.');
        }
        $v = $this->versionActuelle();
        if ($v === null || preg_match('/^\d{1,4}\.\d{1,4}\.\d{1,4}$/', (string) $v['version']) !== 1) {
            throw new RuntimeException('aucune version publiee');
        }
        $url = 'https://github.com/'.$this->depot().'/releases/download/v'.$v['version'].'/'.$fichier;

        return [(string) $v['version'], $this->lienTemporaire($url)];
    }

    /**
     * GET sans suivre les redirections. Rend [statut, en-tetes (minuscules), corps].
     *
     * @return array{0:int,1:array<string,string>,2:string}
     */
    public static function requete(string $url, array $entetes): array
    {
        $recus = [];
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_TIMEOUT => 10,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_HTTPHEADER => array_merge($entetes, ['User-Agent: Oryven-Relais']),
            CURLOPT_HEADERFUNCTION => function ($ch, string $ligne) use (&$recus) {
                $p = strpos($ligne, ':');
                if ($p !== false) {
                    $recus[strtolower(trim(substr($ligne, 0, $p)))] = trim(substr($ligne, $p + 1));
                }

                return strlen($ligne);
            },
        ]);
        $corps = curl_exec($ch);
        $statut = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        return [$statut, $recus, is_string($corps) ? $corps : ''];
    }
}
