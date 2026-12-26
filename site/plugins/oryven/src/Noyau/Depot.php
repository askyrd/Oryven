<?php

namespace Azuriom\Plugin\Oryven\Noyau;

use PDO;
use Throwable;

/**
 * Acces a la base Oryven.
 *
 * Volontairement sur PDO brut, et non sur l'ORM d'Azuriom : tout le relais
 * doit pouvoir tourner hors de Laravel, contre une base SQLite en memoire,
 * pour etre teste sur la machine de developpement. La base de production est
 * MySQL ; les rares ecarts de dialecte (cle auto-incrementee, verrou de
 * ligne, insertion-ou-mise-a-jour) sont tous ranges ici, nulle part ailleurs.
 */
final class Depot
{
    public function __construct(private PDO $pdo)
    {
        $this->pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    }

    public function pdo(): PDO
    {
        return $this->pdo;
    }

    public function mysql(): bool
    {
        return $this->pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql';
    }

    public function un(string $sql, array $p = []): ?array
    {
        $st = $this->pdo->prepare($sql);
        $st->execute($p);
        $ligne = $st->fetch(PDO::FETCH_ASSOC);

        return $ligne === false ? null : $ligne;
    }

    public function tous(string $sql, array $p = []): array
    {
        $st = $this->pdo->prepare($sql);
        $st->execute($p);

        return $st->fetchAll(PDO::FETCH_ASSOC);
    }

    public function executer(string $sql, array $p = []): int
    {
        $st = $this->pdo->prepare($sql);
        $st->execute($p);

        return $st->rowCount();
    }

    /** Les tables dont chaque ligne porte un UUID unique (colonne `uid`). */
    private const AVEC_UID = ['ledger', 'transactions', 'cosmetiques', 'invest_ordres', 'invest_actifs', 'joueurs', 'accounts'];

    /** UUID version 4, tire au sort par le serveur. */
    public static function uuid(): string
    {
        $o = random_bytes(16);
        $o[6] = chr((ord($o[6]) & 0x0F) | 0x40);
        $o[8] = chr((ord($o[8]) & 0x3F) | 0x80);
        $h = bin2hex($o);

        return substr($h, 0, 8).'-'.substr($h, 8, 4).'-'.substr($h, 12, 4).'-'.substr($h, 16, 4).'-'.substr($h, 20);
    }

    /** Pose l'UUID d'une ligne nouvelle, sauf si l'appelant en impose un. */
    private static function avecUid(string $table, array $ligne): array
    {
        if (in_array($table, self::AVEC_UID, true)) {
            $ligne['uid'] ??= self::uuid();
            if ($table === 'accounts') {
                $ligne['carte_uid'] ??= self::uuid();
            }
        }

        return $ligne;
    }

    public function inserer(string $table, array $ligne): int
    {
        $ligne = self::avecUid($table, $ligne);
        $cols = array_keys($ligne);
        $sql = 'INSERT INTO '.$table.' ('.implode(', ', $cols).') VALUES ('
            .implode(', ', array_fill(0, count($cols), '?')).')';
        $this->executer($sql, array_values($ligne));

        return (int) $this->pdo->lastInsertId();
    }

    /** INSERT qui ne fait rien si la cle existe deja. Rend vrai si une ligne est nee. */
    public function insererSiAbsent(string $table, array $ligne): bool
    {
        $ligne = self::avecUid($table, $ligne);
        $cols = array_keys($ligne);
        $verbe = $this->mysql() ? 'INSERT IGNORE INTO ' : 'INSERT OR IGNORE INTO ';
        $sql = $verbe.$table.' ('.implode(', ', $cols).') VALUES ('
            .implode(', ', array_fill(0, count($cols), '?')).')';

        return $this->executer($sql, array_values($ligne)) > 0;
    }

    /** Insertion, ou mise a jour des colonnes hors cle si la cle existe. */
    public function remplacer(string $table, array $ligne, array $cles): void
    {
        $cols = array_keys($ligne);
        $autres = array_values(array_diff($cols, $cles));
        $sql = 'INSERT INTO '.$table.' ('.implode(', ', $cols).') VALUES ('
            .implode(', ', array_fill(0, count($cols), '?')).')';

        if ($this->mysql()) {
            $sql .= ' ON DUPLICATE KEY UPDATE '
                .implode(', ', array_map(fn ($c) => $c.' = VALUES('.$c.')', $autres ?: $cles));
        } else {
            $sql .= ' ON CONFLICT('.implode(', ', $cles).') DO UPDATE SET '
                .implode(', ', array_map(fn ($c) => $c.' = excluded.'.$c, $autres ?: $cles));
        }

        $this->executer($sql, array_values($ligne));
    }

    /** Suffixe de verrou de ligne. SQLite verrouille la base entiere a BEGIN IMMEDIATE. */
    public function pourMaj(): string
    {
        return $this->mysql() ? ' FOR UPDATE' : '';
    }

    /**
     * Execute $travail dans une transaction ecrivante.
     *
     * C'est ce qui remplace le verrou de portefeuille du Worker (objet durable
     * puis KV) : sous MySQL, `SELECT ... FOR UPDATE` dans la transaction fait
     * attendre la seconde requete au lieu de la laisser lire un solde perime.
     */
    public function transaction(callable $travail): mixed
    {
        if ($this->mysql()) {
            $this->pdo->beginTransaction();
        } else {
            $this->pdo->exec('BEGIN IMMEDIATE');
        }

        try {
            $r = $travail($this);
            if ($this->mysql()) {
                $this->pdo->commit();
            } else {
                $this->pdo->exec('COMMIT');
            }

            return $r;
        } catch (Throwable $e) {
            try {
                if ($this->mysql()) {
                    $this->pdo->rollBack();
                } else {
                    $this->pdo->exec('ROLLBACK');
                }
            } catch (Throwable) {
                // la transaction est deja perdue ; l'erreur d'origine compte seule
            }
            throw $e;
        }
    }

    public function reglage(string $cle): ?string
    {
        $l = $this->un('SELECT valeur FROM reglages WHERE cle = ?', [$cle]);

        return $l === null ? null : (string) $l['valeur'];
    }

    public function poserReglage(string $cle, string $valeur): void
    {
        $this->remplacer('reglages', ['cle' => $cle, 'valeur' => $valeur], ['cle']);
    }

    /** Les colonnes ajoutees apres la premiere installation, par table. */
    private const COLONNES_AJOUTEES = [
        'presences' => [
            'etat' => "VARCHAR(8) NOT NULL DEFAULT 'jeu'",
            'depuis' => 'BIGINT NOT NULL DEFAULT 0',
        ],
    ];

    private bool $schemaAJour = false;

    private bool $tempsServeurAJour = false;

    /**
     * Met une base deja installee au niveau du code, sans migration a lancer.
     *
     * Le site se met a jour par le WebFTP : aucune commande artisan ne tourne
     * apres un envoi. Une colonne nouvelle est donc ajoutee ici, a la
     * premiere requete qui en a besoin, puis le niveau est note dans les
     * reglages pour ne plus jamais relire la structure.
     */
    public function mettreANiveau(): void
    {
        if ($this->tempsServeurAJour) {
            return;
        }
        if ((int) ($this->reglage('schema') ?? '1') < 9) {
            $this->niveauHuit();
            $this->ajouterTempsServeur();
            $this->poserReglage('schema', '9');
        }
        if ((int) ($this->reglage('schema') ?? '1') < 10) {
            $this->ajouterDgfo();
            $this->poserReglage('schema', '10');
        }
        $this->tempsServeurAJour = true;
    }

    /**
     * Niveau 10 : la DGFO (Noyau/Dgfo.php). Un UUID par operation, par compte,
     * par carte et par cosmetique ; les lignes deja en base en recoivent un.
     * Rejouable : rien n'est ecrase.
     */
    private function ajouterDgfo(): void
    {
        $uid = ['uid' => "VARCHAR(36) NOT NULL DEFAULT ''"];
        $colonnes = array_fill_keys(self::AVEC_UID, $uid);
        $colonnes['ledger']['lien'] = "VARCHAR(36) NOT NULL DEFAULT ''";
        $colonnes['accounts'] += [
            'carte_uid' => "VARCHAR(36) NOT NULL DEFAULT ''",
            'gel_motif' => "VARCHAR(255) NOT NULL DEFAULT ''",
            'gel_le' => 'BIGINT NULL',
        ];
        $manque = false;
        foreach ($colonnes as $table => $cols) {
            /* Table pas encore nee : rien a completer. */
            if (! $this->ajouterColonnes($table, $cols)) {
                $manque = true;

                continue;
            }
            $this->indexer($table, 'uid');
            $this->remplirUuid($table, 'uid');
        }
        $this->creerTables(Dgfo::tables($this->mysql()));
        $this->insererSiAbsent('dgfo_compte', ['id' => 1, 'solde' => 0]);
        if (! $manque) {
            $this->indexer('ledger', 'lien');
            $this->remplirUuid('accounts', 'carte_uid');
            $this->lierAnciennesOperations();
        }
    }

    /** Ajoute les colonnes qui manquent ; faux si la table n'existe pas. */
    private function ajouterColonnes(string $table, array $colonnes): bool
    {
        $existantes = [];
        foreach ($this->tous($this->mysql() ? 'SHOW COLUMNS FROM '.$table : 'PRAGMA table_info('.$table.')') as $c) {
            $existantes[] = strtolower((string) ($c['Field'] ?? $c['name']));
        }
        if ($existantes === []) {
            return false;
        }
        foreach ($colonnes as $nom => $type) {
            if (! in_array($nom, $existantes, true)) {
                $this->pdo->exec('ALTER TABLE '.$table.' ADD COLUMN '.$nom.' '.$type);
            }
        }

        return true;
    }

    private function indexer(string $table, string $col): void
    {
        $nom = 'idx_'.$table.'_'.$col;
        if (! $this->mysql()) {
            $this->pdo->exec('CREATE INDEX IF NOT EXISTS '.$nom.' ON '.$table.' ('.$col.')');
        } elseif ($this->tous('SHOW INDEX FROM '.$table.' WHERE Key_name = ?', [$nom]) === []) {
            $this->pdo->exec('CREATE INDEX '.$nom.' ON '.$table.' ('.$col.')');
        }
    }

    private function remplirUuid(string $table, string $col): void
    {
        if ($this->mysql()) {
            /* Une seule requete, quelle que soit la taille de la table. MD5(sel
               tire au sort + cle de la ligne) mis en forme d'UUID : UUID() dans
               un UPDATE peut rendre la meme valeur a toutes les lignes. */
            $cle = ['joueurs' => 'uuid', 'accounts' => 'uuid', 'cosmetiques' => "CONCAT(uuid, '|', cosmetic_id)"][$table] ?? 'id';
            $this->executer('UPDATE '.$table.' SET '.$col." = INSERT(INSERT(INSERT(INSERT(MD5(CONCAT(?, ".$cle.")), 21, 0, '-'), 17, 0, '-'), 13, 0, '-'), 9, 0, '-') WHERE ".$col." = ''",
                [bin2hex(random_bytes(16)).'|']);

            return;
        }
        foreach ($this->tous('SELECT rowid AS r FROM '.$table.' WHERE '.$col." = ''") as $l) {
            $this->executer('UPDATE '.$table.' SET '.$col.' = ? WHERE rowid = ?', [self::uuid(), $l['r']]);
        }
    }

    /**
     * Les operations d'avant la DGFO : les deux faces d'un virement ou d'un
     * depot partagent un seul UUID, et un achat retrouve son mouvement.
     */
    private function lierAnciennesOperations(): void
    {
        foreach ($this->tous("SELECT id, idempotency_key FROM ledger WHERE idempotency_key LIKE '%:recu' OR idempotency_key LIKE '%:e'") as $l) {
            $base = preg_replace('/:(recu|e)$/', '', (string) $l['idempotency_key']);
            $e = $this->un('SELECT uid FROM ledger WHERE idempotency_key = ?', [$base]);
            if ($e !== null) {
                $this->executer('UPDATE ledger SET uid = ? WHERE id = ?', [$e['uid'], $l['id']]);
            }
        }
        $pris = [];
        foreach ($this->tous("SELECT id, account_uuid, detail FROM ledger WHERE type = 'achat_boutique' AND lien = '' ORDER BY id") as $l) {
            $achats = $this->tous("SELECT uid FROM transactions WHERE uuid = ? AND type = 'purchase' AND description = ? ORDER BY id",
                [$l['account_uuid'], 'achat '.$l['detail']]);
            foreach ($achats as $a) {
                if (! isset($pris[$a['uid']])) {
                    $pris[$a['uid']] = true;
                    $this->executer('UPDATE ledger SET lien = ? WHERE id = ?', [$a['uid'], $l['id']]);
                    break;
                }
            }
        }
    }

    /** Niveau 9 : le temps de jeu se compte sur les annonces « sur un serveur ». */
    private function ajouterTempsServeur(): void
    {
        $existantes = [];
        foreach ($this->tous($this->mysql() ? 'SHOW COLUMNS FROM portefeuilles' : 'PRAGMA table_info(portefeuilles)') as $c) {
            $existantes[] = strtolower((string) ($c['Field'] ?? $c['name']));
        }
        /* Aucune colonne : la table n'existe pas encore, rien a completer. */
        if ($existantes === []) {
            return;
        }
        foreach (['serveur_ms' => 'BIGINT NOT NULL DEFAULT 0', 'serveur_vu' => 'BIGINT NULL'] as $nom => $type) {
            if (! in_array($nom, $existantes, true)) {
                $this->pdo->exec('ALTER TABLE portefeuilles ADD COLUMN '.$nom.' '.$type);
            }
        }
    }

    private function niveauHuit(): void
    {
        if ($this->schemaAJour) {
            return;
        }
        $niveau = (int) ($this->reglage('schema') ?? '1');
        if ($niveau >= 8) {
            $this->schemaAJour = true;

            return;
        }
        if ($niveau >= 7) {
            /* Niveau 8 : chat prive et groupes (Noyau/Social.php). */
            $this->ajouterSocial();
            $this->poserReglage('schema', '8');
            $this->schemaAJour = true;

            return;
        }
        if ($niveau >= 6) {
            /* Niveau 7 : invitations et journal des telechargements du launcher. */
            $this->ajouterDistribution();
            $this->ajouterSocial();
            $this->poserReglage('schema', '8');
            $this->schemaAJour = true;

            return;
        }
        if ($niveau >= 5) {
            /* Niveau 6 : les tables d'Invest (la bourse virtuelle). */
            $this->ajouterInvest();
            $this->ajouterDistribution();
            $this->ajouterSocial();
            $this->poserReglage('schema', '8');
            $this->schemaAJour = true;

            return;
        }
        if ($niveau >= 4) {
            /* Niveau 5 : gel, prorata d'Oryven+, table des modules. */
            $this->ajouterColonnesModules();
            $this->ajouterInvest();
            $this->ajouterDistribution();
            $this->ajouterSocial();
            $this->poserReglage('schema', '8');
            $this->schemaAJour = true;

            return;
        }
        if ($niveau >= 3) {
            /* Niveau 4 : colonnes de prorata sur une Banque deja en service. */
            $this->ajouterColonnesProrata();
            $this->ajouterColonnesModules();
            $this->ajouterInvest();
            $this->ajouterDistribution();
            $this->ajouterSocial();
            $this->poserReglage('schema', '8');
            $this->schemaAJour = true;

            return;
        }
        if ($niveau >= 2) {
            /* Niveau 3 : les tables de la Banque, creees sur une base deja en service. */
            $this->creerTables(Banque::tables($this->mysql()));
            $this->ajouterColonnesProrata();
            $this->ajouterColonnesModules();
            $this->ajouterInvest();
            $this->ajouterDistribution();
            $this->ajouterSocial();
            $this->poserReglage('schema', '8');
            $this->schemaAJour = true;

            return;
        }
        foreach (self::COLONNES_AJOUTEES as $table => $colonnes) {
            $existantes = [];
            if ($this->mysql()) {
                foreach ($this->tous('SHOW COLUMNS FROM '.$table) as $c) {
                    $existantes[] = strtolower((string) $c['Field']);
                }
            } else {
                foreach ($this->tous('PRAGMA table_info('.$table.')') as $c) {
                    $existantes[] = strtolower((string) $c['name']);
                }
            }
            foreach ($colonnes as $nom => $type) {
                if (! in_array($nom, $existantes, true)) {
                    $this->pdo->exec('ALTER TABLE '.$table.' ADD COLUMN '.$nom.' '.$type);
                }
            }
        }
        $this->creerTables(Banque::tables($this->mysql()));
        $this->ajouterColonnesProrata();
        $this->ajouterColonnesModules();
        $this->ajouterInvest();
        $this->ajouterDistribution();
        $this->ajouterSocial();
        $this->poserReglage('schema', '8');
        $this->schemaAJour = true;
    }

    /**
     * Niveau 5 : colonnes du gel et du prorata d'Oryven+ sur `accounts`, plus
     * la table `account_modules`. Rejouable : chaque colonne n'est ajoutee que
     * si elle manque, la table n'est creee que si elle n'existe pas.
     */
    private function ajouterColonnesModules(): void
    {
        $colonnes = [
            'plus_valeur_remb' => 'BIGINT NOT NULL DEFAULT 0',
            'plus_debut_ms' => 'BIGINT NULL',
            'plus_periode_ms' => 'BIGINT NULL',
            'gele' => 'TINYINT NOT NULL DEFAULT 0',
        ];
        $existantes = [];
        if ($this->mysql()) {
            foreach ($this->tous('SHOW COLUMNS FROM accounts') as $c) {
                $existantes[] = strtolower((string) $c['Field']);
            }
        } else {
            foreach ($this->tous('PRAGMA table_info(accounts)') as $c) {
                $existantes[] = strtolower((string) $c['name']);
            }
        }
        foreach ($colonnes as $nom => $type) {
            if (! in_array($nom, $existantes, true)) {
                $this->pdo->exec('ALTER TABLE accounts ADD COLUMN '.$nom.' '.$type);
            }
        }

        $this->creerTables(['account_modules' => Banque::tables($this->mysql())['account_modules']]);
    }

    /**
     * Colonnes de prorata sur `accounts`, puis remplissage des abonnements
     * deja en cours (hypothese : un mois d'engagement, prix de base du tier).
     * Rejouable : chaque colonne n'est ajoutee que si elle manque.
     */
    private function ajouterColonnesProrata(): void
    {
        $colonnes = [
            'tier_valeur_remb' => 'BIGINT NOT NULL DEFAULT 0',
            'tier_debut_ms' => 'BIGINT NULL',
            'tier_periode_ms' => 'BIGINT NULL',
        ];
        $existantes = [];
        if ($this->mysql()) {
            foreach ($this->tous('SHOW COLUMNS FROM accounts') as $c) {
                $existantes[] = strtolower((string) $c['Field']);
            }
        } else {
            foreach ($this->tous('PRAGMA table_info(accounts)') as $c) {
                $existantes[] = strtolower((string) $c['name']);
            }
        }
        foreach ($colonnes as $nom => $type) {
            if (! in_array($nom, $existantes, true)) {
                $this->pdo->exec('ALTER TABLE accounts ADD COLUMN '.$nom.' '.$type);
            }
        }

        /* Remplissage des offres en cours : valeur = prix de base du tier,
           periode = un mois, debut = echeance - un mois. */
        $cfg = Banque::config();
        $periode = (int) $cfg['abonnement_jours'] * Banque::JOUR_MS;
        foreach ($cfg['niveaux'] as $tier => $n) {
            if ($tier === 'basic') {
                continue;
            }
            $this->pdo->prepare(
                'UPDATE accounts SET tier_valeur_remb = ?, tier_periode_ms = ?, tier_debut_ms = tier_expires_at - ? '
                .'WHERE tier = ? AND tier_expires_at IS NOT NULL AND (tier_periode_ms IS NULL OR tier_periode_ms = 0)')
                ->execute([(int) $n['prix'], $periode, $periode, $tier]);
        }
    }

    /**
     * Les tables. Idempotent : rejouable sans rien casser.
     *
     * Chaque table porte la meme description pour les deux moteurs ; seules
     * la cle auto-incrementee et la facon de declarer les index changent.
     */
    public function installerSchema(): void
    {
        $id = $this->mysql()
            ? 'id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY'
            : 'id INTEGER PRIMARY KEY AUTOINCREMENT';

        $tables = [
            'joueurs' => [[
                'uuid VARCHAR(36) NOT NULL PRIMARY KEY',
                "pseudo VARCHAR(32) NOT NULL DEFAULT ''",
                'premiere_vue VARCHAR(25) NULL',
                'derniere_vue VARCHAR(25) NULL',
                'tentatives INT NOT NULL DEFAULT 0',
                'banni TINYINT NOT NULL DEFAULT 0',
                'motif_ban VARCHAR(255) NULL',
                'banni_le VARCHAR(25) NULL',
            ], ['pseudo']],
            'licences' => [[
                'uuid VARCHAR(36) NOT NULL PRIMARY KEY',
                "pseudo VARCHAR(32) NOT NULL DEFAULT ''",
                "licence VARCHAR(64) NOT NULL DEFAULT 'Standard'",
                "statut VARCHAR(16) NOT NULL DEFAULT 'en_attente'",
                'actif TINYINT NOT NULL DEFAULT 0',
                'date_expiration VARCHAR(32) NULL',
                'motif_refus VARCHAR(255) NULL',
                'admin TINYINT NOT NULL DEFAULT 0',
                'derniere_connexion VARCHAR(25) NULL',
                'cree_le VARCHAR(25) NULL',
                'maj_le VARCHAR(25) NULL',
            ], []],
            'portefeuilles' => [[
                'uuid VARCHAR(36) NOT NULL PRIMARY KEY',
                "pseudo VARCHAR(32) NOT NULL DEFAULT ''",
                'coins BIGINT NOT NULL DEFAULT 0',
                'playtime_ms BIGINT NOT NULL DEFAULT 0',
                'last_claim_at BIGINT NULL',
                'codes TEXT NULL',
                /* Temps passe sur un serveur, pas encore verse, et derniere
                   annonce du jeu comptee (voir Relais::compterTempsServeur). */
                'serveur_ms BIGINT NOT NULL DEFAULT 0',
                'serveur_vu BIGINT NULL',
            ], []],
            'transactions' => [[
                $id,
                'uuid VARCHAR(36) NOT NULL',
                "pseudo VARCHAR(32) NOT NULL DEFAULT ''",
                'montant BIGINT NOT NULL',
                'type VARCHAR(16) NOT NULL',
                "description VARCHAR(200) NOT NULL DEFAULT ''",
                "auteur VARCHAR(64) NOT NULL DEFAULT 'relais'",
                'cree_le VARCHAR(25) NOT NULL',
            ], ['uuid']],
            'cosmetiques' => [[
                'uuid VARCHAR(36) NOT NULL',
                'cosmetic_id VARCHAR(64) NOT NULL',
                "pseudo VARCHAR(32) NOT NULL DEFAULT ''",
                "origine VARCHAR(16) NOT NULL DEFAULT 'achat'",
                'acquis_le VARCHAR(25) NOT NULL',
                'PRIMARY KEY (uuid, cosmetic_id)',
            ], []],
            'amities' => [[
                $id,
                'requester_id VARCHAR(36) NOT NULL',
                "requester_pseudo VARCHAR(32) NOT NULL DEFAULT ''",
                'addressee_id VARCHAR(36) NOT NULL',
                "addressee_pseudo VARCHAR(32) NOT NULL DEFAULT ''",
                "status VARCHAR(16) NOT NULL DEFAULT 'pending'",
                'cree_le VARCHAR(25) NOT NULL',
            ], ['requester_id', 'addressee_id']],
            'connexions' => [[
                $id,
                'uuid VARCHAR(36) NOT NULL',
                "pseudo VARCHAR(32) NOT NULL DEFAULT ''",
                'horodatage VARCHAR(25) NOT NULL',
                'resultat VARCHAR(16) NOT NULL',
                "licence_au_moment VARCHAR(64) NOT NULL DEFAULT ''",
            ], ['uuid']],
            'presences' => [[
                'uuid VARCHAR(36) NOT NULL PRIMARY KEY',
                "name VARCHAR(32) NOT NULL DEFAULT ''",
                "version VARCHAR(24) NOT NULL DEFAULT ''",
                "server VARCHAR(255) NOT NULL DEFAULT ''",
                'cos TEXT NULL',
                'seen BIGINT NOT NULL',
                'expire BIGINT NOT NULL',
                "etat VARCHAR(8) NOT NULL DEFAULT 'jeu'",
                'depuis BIGINT NOT NULL DEFAULT 0',
            ], ['expire']],
            'defis_utilises' => [[
                'nonce VARCHAR(48) NOT NULL PRIMARY KEY',
                'expire BIGINT NOT NULL',
            ], []],
            'identites' => [[
                'empreinte CHAR(64) NOT NULL PRIMARY KEY',
                'uuid VARCHAR(36) NOT NULL',
                "name VARCHAR(32) NOT NULL DEFAULT ''",
                'expire BIGINT NOT NULL',
            ], []],
            'debits' => [[
                'cle VARCHAR(96) NOT NULL PRIMARY KEY',
                'compteur INT NOT NULL DEFAULT 0',
                'fenetre BIGINT NOT NULL',
            ], ['fenetre']],
            'versions' => [[
                $id,
                'version VARCHAR(32) NOT NULL',
                "minimum VARCHAR(32) NOT NULL DEFAULT ''",
                "url VARCHAR(500) NOT NULL DEFAULT ''",
                'notes TEXT NULL',
                'publie_le VARCHAR(25) NOT NULL',
            ], []],
            'actions_admin' => [[
                $id,
                'admin VARCHAR(64) NOT NULL',
                "cible_uuid VARCHAR(36) NOT NULL DEFAULT ''",
                "cible_pseudo VARCHAR(32) NOT NULL DEFAULT ''",
                'action VARCHAR(32) NOT NULL',
                "detail VARCHAR(255) NOT NULL DEFAULT ''",
                "motif VARCHAR(255) NOT NULL DEFAULT ''",
                'cree_le VARCHAR(25) NOT NULL',
            ], ['cible_uuid']],
            'reglages' => [[
                'cle VARCHAR(64) NOT NULL PRIMARY KEY',
                'valeur TEXT NULL',
            ], []],
        ];

        $this->creerTables($tables + Banque::tables($this->mysql()) + Invest::tables($this->mysql()) + Distribution::tables($this->mysql()) + Social::tables($this->mysql()));
        $this->ajouterDgfo();
    }

    /** Les tables du chat prive et des groupes. Idempotent. */
    private function ajouterSocial(): void
    {
        $this->creerTables(Social::tables($this->mysql()));
    }

    /** Les tables de la distribution du launcher. Idempotent. */
    private function ajouterDistribution(): void
    {
        $this->creerTables(Distribution::tables($this->mysql()));
    }

    /** Les tables d'Invest, creees sur une base deja en service. Idempotent. */
    private function ajouterInvest(): void
    {
        $this->creerTables(Invest::tables($this->mysql()));
    }

    /** CREATE TABLE IF NOT EXISTS pour chaque table, avec ses index. */
    private function creerTables(array $tables): void
    {
        foreach ($tables as $nom => [$colonnes, $index]) {
            if ($this->mysql()) {
                foreach ($index as $col) {
                    $colonnes[] = 'INDEX idx_'.$nom.'_'.$col.' ('.$col.')';
                }
                $this->pdo->exec('CREATE TABLE IF NOT EXISTS '.$nom.' ('.implode(', ', $colonnes)
                    .') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
            } else {
                $this->pdo->exec('CREATE TABLE IF NOT EXISTS '.$nom.' ('.implode(', ', $colonnes).')');
                foreach ($index as $col) {
                    $this->pdo->exec('CREATE INDEX IF NOT EXISTS idx_'.$nom.'_'.$col.' ON '.$nom.' ('.$col.')');
                }
            }
        }
    }
}
