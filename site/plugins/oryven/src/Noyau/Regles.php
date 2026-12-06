<?php

namespace Azuriom\Plugin\Oryven\Noyau;

/**
 * Les regles de droit : licence valide, expiration, formes acceptees.
 *
 * Un seul endroit, volontairement. Le relais (launcher et serveur) et le
 * panneau d'administration lisent tous ici ; deux copies d'une regle de
 * securite finissent toujours par diverger.
 */
final class Regles
{
    public static function estUuid(mixed $u): bool
    {
        return is_string($u) && preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $u) === 1;
    }

    /** UUID canonique avec tirets, en minuscules ; chaine vide si illisible. */
    public static function uuidCanonique(mixed $brut): string
    {
        $s = strtolower(str_replace('-', '', (string) $brut));
        if (! preg_match('/^[0-9a-f]{32}$/', $s)) {
            return '';
        }

        return substr($s, 0, 8).'-'.substr($s, 8, 4).'-'.substr($s, 12, 4).'-'.substr($s, 16, 4).'-'.substr($s, 20);
    }

    public static function estPseudo(mixed $p): bool
    {
        return is_string($p) && preg_match('/^[A-Za-z0-9_]{3,16}$/', $p) === 1;
    }

    /**
     * Vide = sans limite. Date nue = valable jusqu'a la fin de ce jour (UTC).
     * Une valeur illisible est EXPIREE : face a une donnee douteuse, le refus
     * est le seul cote sur duquel se tromper (le Worker l'avait appris a ses
     * depens : une saisie malformee y valait licence perpetuelle).
     */
    public static function estExpiree(?string $date, ?int $maintenantMs = null): bool
    {
        $brut = trim((string) $date);
        if ($brut === '') {
            return false;
        }
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $brut)) {
            $t = strtotime($brut.'T23:59:59Z');
        } elseif (preg_match('/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/', $brut)) {
            $t = strtotime($brut);
        } else {
            return true;
        }
        if ($t === false) {
            return true;
        }

        return $t * 1000 < ($maintenantMs ?? Jetons::maintenantMs());
    }

    public static function statutLicence(?array $l): string
    {
        if ($l === null) {
            return 'en_attente';
        }
        $s = (string) ($l['statut'] ?? '');
        if (in_array($s, ['acceptee', 'en_attente', 'refusee'], true)) {
            return $s;
        }

        return ((int) ($l['actif'] ?? 0)) === 1 ? 'acceptee' : 'en_attente';
    }

    public static function licenceValide(?array $l, ?int $maintenantMs = null): bool
    {
        return $l !== null
            && self::statutLicence($l) === 'acceptee'
            && (int) ($l['actif'] ?? 0) === 1
            && ! self::estExpiree($l['date_expiration'] ?? null, $maintenantMs);
    }

    /** Le motif presente au launcher : active, pending, refused, expired. */
    public static function etatLicence(?array $l, ?int $maintenantMs = null): string
    {
        if (self::licenceValide($l, $maintenantMs)) {
            return 'active';
        }
        if ($l === null) {
            return 'pending';
        }
        if (self::statutLicence($l) === 'refusee') {
            return 'refused';
        }
        if (self::estExpiree($l['date_expiration'] ?? null, $maintenantMs)) {
            return 'expired';
        }

        return 'pending';
    }

    public static function iso(?int $ms = null): string
    {
        $s = intdiv($ms ?? Jetons::maintenantMs(), 1000);

        return gmdate('Y-m-d\TH:i:s\Z', $s);
    }
}
