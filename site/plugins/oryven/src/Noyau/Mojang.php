<?php

namespace Azuriom\Plugin\Oryven\Noyau;

use RuntimeException;

/**
 * Les seuls appels sortants du relais, tous vers des adresses FIXES de
 * Mojang. Aucune URL ne vient d'une requete : le relais ne doit jamais
 * pouvoir etre retourne en relais tout court.
 */
final class Mojang
{
    public const PROFIL = 'https://api.minecraftservices.com/minecraft/profile';
    public const PAR_NOM = 'https://api.mojang.com/users/profiles/minecraft/';

    private const SONDES = [
        'api.minecraftservices.com/profile' => 'https://api.minecraftservices.com/minecraft/profile',
        'api.minecraftservices.com/publickeys' => 'https://api.minecraftservices.com/publickeys',
        'sessionserver.mojang.com' => 'https://sessionserver.mojang.com/session/minecraft/hasJoined?username=x&serverId=0',
        'api.mojang.com' => 'https://api.mojang.com/users/profiles/minecraft/Notch',
    ];

    /** @return array{statut:int, corps:string, type:string} */
    private static function get(string $url, array $entetes = []): array
    {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 8,
            CURLOPT_CONNECTTIMEOUT => 4,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_HTTPHEADER => $entetes,
            CURLOPT_USERAGENT => 'OryvenRelais/1.0',
        ]);
        $corps = curl_exec($ch);
        $statut = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $type = (string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
        $erreur = curl_error($ch);
        curl_close($ch);

        if ($corps === false) {
            throw new RuntimeException('Mojang injoignable : '.$erreur);
        }

        return ['statut' => $statut, 'corps' => (string) $corps, 'type' => $type];
    }

    public static function profil(string $jeton): array
    {
        return self::get(self::PROFIL, ['Authorization: Bearer '.$jeton]);
    }

    public static function parNom(string $pseudo): array
    {
        if (! Regles::estPseudo($pseudo)) {
            return ['statut' => 404, 'corps' => '', 'type' => ''];
        }

        return self::get(self::PAR_NOM.rawurlencode($pseudo));
    }

    public static function sonder(): array
    {
        $r = [];
        foreach (self::SONDES as $nom => $url) {
            $debut = microtime(true);
            try {
                $x = self::get($url);
                $type = strtolower(trim(explode(';', $x['type'])[0])) ?: '?';
                $r[$nom] = ['statut' => $x['statut'], 'type' => $type, 'bloque' => $type === 'text/html',
                    'ms' => (int) round((microtime(true) - $debut) * 1000)];
            } catch (RuntimeException $e) {
                $r[$nom] = ['statut' => 0, 'erreur' => mb_substr($e->getMessage(), 0, 120)];
            }
        }

        return $r;
    }
}
