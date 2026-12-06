<?php

namespace Azuriom\Plugin\Oryven\Noyau;

/**
 * La connexion Laravel « oryven », vers la base MySQL dediee au launcher.
 *
 * Le mot de passe vient de ORYVEN_DB_PASSWORD dans le .env du site, pose par
 * le proprietaire : il ne figure dans aucun fichier du depot.
 *
 * Utilisee aussi par la migration, qui s'execute a l'ACTIVATION du plugin,
 * donc avant que son fournisseur de services n'ait tourne une seule fois :
 * elle doit pouvoir poser la connexion elle-meme.
 */
final class Connexion
{
    public const NOM = 'oryven';

    public static function configuration(): array
    {
        return [
            'driver' => 'mysql',
            'host' => env('ORYVEN_DB_HOST', env('DB_HOST', 'localhost')),
            'port' => env('ORYVEN_DB_PORT', '3306'),
            'database' => env('ORYVEN_DB_DATABASE', 'Oryven'),
            'username' => env('ORYVEN_DB_USERNAME', 'Oryven'),
            'password' => env('ORYVEN_DB_PASSWORD', ''),
            'charset' => 'utf8mb4',
            'collation' => 'utf8mb4_unicode_ci',
            'prefix' => '',
            'strict' => true,
            'engine' => 'InnoDB',
        ];
    }

    public static function enregistrer(): void
    {
        if (config('database.connections.'.self::NOM) === null) {
            config(['database.connections.'.self::NOM => self::configuration()]);
        }
    }
}
