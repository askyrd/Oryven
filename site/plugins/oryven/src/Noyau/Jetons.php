<?php

namespace Azuriom\Plugin\Oryven\Noyau;

/**
 * Jetons signes du relais, et signature des verdicts d'acces.
 *
 * Meme construction que l'ancien Worker (supprime le 06/12/2026 ; copie de test dans tests/helpers/relais-reference.mjs) :
 *
 *   version . base64url(JSON) . hmac_sha256_hex(secret, version|charge)
 *
 * Trois prefixes, trois usages qui ne peuvent pas se resservir l'un pour
 * l'autre parce que la version fait partie de ce qui est signe :
 *
 *   ss1  session de relais, delivree apres la preuve par certificat ;
 *   pt1  jeton de presence, lu par le mod en jeu ;
 *   d1   defi a signer, qui se porte lui-meme (rien a retenir pour l'emettre).
 */
final class Jetons
{
    public const SESSION = 'ss1';
    public const PRESENCE = 'pt1';
    public const DEFI = 'd1';

    public static function maintenantMs(): int
    {
        return (int) floor(microtime(true) * 1000);
    }

    public static function b64url(string $octets): string
    {
        return rtrim(strtr(base64_encode($octets), '+/', '-_'), '=');
    }

    public static function deB64url(string $s): string|false
    {
        $b = strtr($s, '-_', '+/');
        $b .= str_repeat('=', (4 - strlen($b) % 4) % 4);

        return base64_decode($b, true);
    }

    public static function frapper(string $secret, string $version, array $charge): string
    {
        $c = self::b64url(json_encode($charge, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));

        return $version.'.'.$c.'.'.hash_hmac('sha256', $version.'|'.$c, $secret);
    }

    /**
     * Rend la charge si le jeton est authentique et non perime, null sinon.
     *
     * La signature est verifiee AVANT tout decodage : on ne fait pas tourner
     * un decodeur base64 puis un analyseur JSON sur des octets choisis par
     * l'appelant.
     */
    public static function lire(string $secret, string $version, mixed $jeton, ?int $maintenant = null): ?array
    {
        if ($secret === '' || ! is_string($jeton) || strlen($jeton) > 512) {
            return null;
        }
        $parts = explode('.', $jeton);
        if (count($parts) !== 3) {
            return null;
        }
        [$v, $charge, $sig] = $parts;
        if ($v !== $version
            || ! preg_match('/^[A-Za-z0-9_-]{1,400}$/', $charge)
            || ! preg_match('/^[0-9a-f]{64}$/', $sig)) {
            return null;
        }
        if (! hash_equals(hash_hmac('sha256', $v.'|'.$charge, $secret), $sig)) {
            return null;
        }

        $brut = self::deB64url($charge);
        $d = $brut === false ? null : json_decode($brut, true);
        if (! is_array($d) || ! isset($d['x']) || ! is_int($d['x'])) {
            return null;
        }
        if (! ($d['x'] > ($maintenant ?? self::maintenantMs()))) {
            return null;
        }

        return $d;
    }

    /** Identite portee par un jeton de session ou de presence. */
    public static function identite(string $secret, string $version, mixed $jeton, ?int $maintenant = null): ?array
    {
        $d = self::lire($secret, $version, $jeton, $maintenant);
        if ($d === null || ! is_string($d['u'] ?? null) || ! Regles::estUuid($d['u'])) {
            return null;
        }

        return ['uuid' => $d['u'], 'name' => is_string($d['n'] ?? null) ? $d['n'] : ''];
    }

    public static function frapperDefi(string $secret, int $expireA): string
    {
        return self::frapper($secret, self::DEFI, ['n' => bin2hex(random_bytes(24)), 'x' => $expireA]);
    }

    public static function lireDefi(string $secret, mixed $defi, ?int $maintenant = null): ?array
    {
        $d = self::lire($secret, self::DEFI, $defi, $maintenant);
        if ($d === null || ! is_string($d['n'] ?? null) || ! preg_match('/^[0-9a-f]{48}$/', $d['n'])) {
            return null;
        }

        return ['nonce' => $d['n'], 'expireA' => $d['x']];
    }

    /**
     * Chaine canonique du verdict d'acces, reconstruite a l'identique par le
     * plugin du serveur Minecraft (LicenceGuard.chaineSignee). Un caractere
     * d'ecart et la verification echoue en FERMANT la porte.
     */
    public static function chaineVerdict(string $nonce, string $uuid, bool $licensed, bool $banned, int $emisA): string
    {
        return implode('|', ['v1', $nonce, $uuid, $licensed ? '1' : '0', $banned ? '1' : '0', (string) $emisA]);
    }

    public static function signerVerdict(string $secret, string $nonce, string $uuid, bool $licensed, bool $banned, int $emisA): string
    {
        return hash_hmac('sha256', self::chaineVerdict($nonce, $uuid, $licensed, $banned, $emisA), $secret);
    }
}
