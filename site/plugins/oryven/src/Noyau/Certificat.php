<?php

namespace Azuriom\Plugin\Oryven\Noyau;

use DateTimeImmutable;
use Throwable;

/**
 * Preuve d'identite par certificat Mojang : portage de core/CertificatMojang.js.
 *
 * Le launcher signe un defi avec la cle privee de son certificat Mojang ; on
 * verifie (1) que Mojang a bien atteste que cette cle appartient a cet UUID,
 * (2) que le demandeur possede la cle privee, puis (3) le profil signe qui
 * lie l'UUID au pseudo.
 *
 * Charge couverte par publicKeySignatureV2 (retrouvee par l'experience le
 * 13/09/2026) : UUID sur 16 octets ++ expiration en millisecondes sur
 * 8 octets gros-boutiens ++ cle publique DER (SPKI), en RSA PKCS#1 v1.5 / SHA-1.
 */
final class Certificat
{
    /* Cles publiques de Mojang (https://api.minecraftservices.com/publickeys),
       relevees le 13/09/2026. Plusieurs : Mojang les fait tourner. */
    public const CLES_CERTIFICAT = [
        'MIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEAylB4B6m5lz7jwrcFz6Fd/fnfUhcvlxsTSn5kIK/2aGG1C3kMy4VjhwlxF6BFUSnfxhNswPjh3ZitkBxEAFY25uzkJFRwHwVA9mdwjashXILtR6OqdLXXFVyUPIURLOSWqGNBtb08EN5fMnG8iFLgEJIBMxs9BvF3s3/FhuHyPKiVTZmXY0WY4ZyYqvoKR+XjaTRPPvBsDa4WI2u1zxXMeHlodT3lnCzVvyOYBLXL6CJgByuOxccJ8hnXfF9yY4F0aeL080Jz/3+EBNG8RO4ByhtBf4Ny8NQ6stWsjfeUIvH7bU/4zCYcYOq4WrInXHqS8qruDmIl7P5XXGcabuzQstPf/h2CRAUpP/PlHXcMlvewjmGU6MfDK+lifScNYwjPxRo4nKTGFZf/0aqHCh/EAsQyLKrOIYRE0lDG3bzBh8ogIMLAugsAfBb6M3mqCqKaTMAf/VAjh5FFJnjS+7bE+bZEV0qwax1CEoPPJL1fIQjOS8zj086gjpGRCtSy9+bTPTfTR/SJ+VUB5G2IeCItkNHpJX2ygojFZ9n5Fnj7R9ZnOM+L8nyIjPu3aePvtcrXlyLhH/hvOfIOjPxOlqW+O5QwSFP4OEcyLAUgDdUgyW36Z5mB285uKW/ighzZsOTevVUG2QwDItObIV6i8RCxFbN2oDHyPaO5j1tTaBNyVt8CAwEAAQ==',
        'MIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEAt4t9NPuu7cktclnaH7eZj0omkLcJHeLz5MKsyJEntHZ0INtuBjSSul3Pp3pBeJN8k3ADdcdBLUN90bcAi7WsQqTx3Ft363q3W7TbM8j2iTEdp/0uVspoRt/DP1tkaWFs/w2WwUv9jbVoBUzfUc4pSTIxRwdjmqjZQfvjwKNDbOx3IhP2H0WXodbISejPi1wBZqNW4m1rnZAXp/EpUguxA8mobCa4vUCBkyFDyXdl69/wUSJHyCPmgcMJ364OlAhIqtwVPShBZObvrK/f0BYk6ShJD3N7TFDatSYsIIdcTKRknaIm91s+EsMrdB9U4Yw+ZJ/pyCB4S3vk8zfDCnb0DWIxYH3/EMzaxl77djmTmMzi/JDITup5z3jfWtRZmrAhU2/+W5IO5hEpo3/bCS9PXIY5xb41Lmp2ZO8dXKtyD66Chchy0W129n8vPl2GIruOdrxsjZAHnneyAb9jm0uaGaphwnEnuecX/qgHY6ZMtayvLLsPst8PO6R1vufMy8WqjK+j7LnC1krL7CPDg0NEhyQTmw5l+NCNjSlvB1juM9V4PARg0bYCOkGXm7ydRCjSSH8CJXZpwnd5cBB5WKAX3KPzutRgMi/LFwNSMZzFuUyXaYOZPpD259yqph1LmGqegEdDriACVU+dVEONFMm8eIuBofe7ljmsAFKW9BINwK0CAwEAAQ==',
    ];

    public const CLES_PROFIL = [
        'MIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEAylB4B6m5lz7jwrcFz6Fd/fnfUhcvlxsTSn5kIK/2aGG1C3kMy4VjhwlxF6BFUSnfxhNswPjh3ZitkBxEAFY25uzkJFRwHwVA9mdwjashXILtR6OqdLXXFVyUPIURLOSWqGNBtb08EN5fMnG8iFLgEJIBMxs9BvF3s3/FhuHyPKiVTZmXY0WY4ZyYqvoKR+XjaTRPPvBsDa4WI2u1zxXMeHlodT3lnCzVvyOYBLXL6CJgByuOxccJ8hnXfF9yY4F0aeL080Jz/3+EBNG8RO4ByhtBf4Ny8NQ6stWsjfeUIvH7bU/4zCYcYOq4WrInXHqS8qruDmIl7P5XXGcabuzQstPf/h2CRAUpP/PlHXcMlvewjmGU6MfDK+lifScNYwjPxRo4nKTGFZf/0aqHCh/EAsQyLKrOIYRE0lDG3bzBh8ogIMLAugsAfBb6M3mqCqKaTMAf/VAjh5FFJnjS+7bE+bZEV0qwax1CEoPPJL1fIQjOS8zj086gjpGRCtSy9+bTPTfTR/SJ+VUB5G2IeCItkNHpJX2ygojFZ9n5Fnj7R9ZnOM+L8nyIjPu3aePvtcrXlyLhH/hvOfIOjPxOlqW+O5QwSFP4OEcyLAUgDdUgyW36Z5mB285uKW/ighzZsOTevVUG2QwDItObIV6i8RCxFbN2oDHyPaO5j1tTaBNyVt8CAwEAAQ==',
        'MIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEAra4Y2wu3rWEW7cDTDRRd4IvUD140Y12SaG3k4V3UwT/pDnnX5itOcYiZA0qf4VCpJDp2PifOL+Pr/ph/G9/6ZoIxkBeGENo+S7i9BqizJy9cmZocpyx+RkZaw9+frCGNLuYLrxziNWiXFACJSg2mHACR7+6NkGN8d/16/3PxMnvGSyLT7JKGUgqj1Q3oW7k+NLXR9sw6oRELOcnUvZVa2bcglv8vlcyPqqnBhydLfHI85Z5WnIYZviZ3Bb4dv5Fme726BGOtEY7kz40RfiwjT3xYKYKPJUS3/crPX6eugmWyrWdddKaePrW88bp17Z5NIStlJ5KJJk4coha8O+P7onDqmbHwLqPTeR51njkgZ+DJWT6fz8ku9OWQn6I/FxqN14iYIghDJijmKvEwsI7FJ5X2ttPXEvBYLmpj2j0lQQcUIqH7hkiZ+mCW0GYawJgbAeNAraM9sP+76MyAGITtAsXv1IQmah+7OeDJOToG2Kb1Dl0Va+HiP9MPpcnO7kbn6dqAyhNvRNmHnsUOiEcLhW9Rk7xz87IBV/cGKbUDgxu8cYY0P512DWt5+Jmr8W10FDFdLmkJt1taWxNxApM2CiFPCimk02koyLZDW9nqpWNw6qS/TOYPdz438qEuamtYUJ+u6WhBjK8xAJEAt5k3gDKX+nlTiG3N6se09D62fS8CAwEAAQ==',
    ];

    /* Marge d'horloge : un certificat tout juste expire chez nous mais encore
       valide chez le joueur ne doit pas produire un refus incomprehensible. */
    public const TOLERANCE_MS = 60000;

    /* Age maximal du profil signe presente avec la preuve. Large expres
       (le launcher le demande a la seconde) : un cache de Mojang ou une
       horloge decalee ne doivent jamais bloquer une connexion. */
    public const PROFIL_AGE_MAX_MS = 86400000;

    /** Corps DER d'une cle PEM, quel que soit l'en-tete annonce. */
    public static function derDepuisPem(string $pem): string|false
    {
        $corps = preg_replace('/\s+/', '', preg_replace('/-----(BEGIN|END)[^-]*-----/', '', $pem));
        if ($corps === '') {
            return false;
        }

        return base64_decode($corps, true);
    }

    public static function pemDepuisDer(string $der): string
    {
        return "-----BEGIN PUBLIC KEY-----\n".chunk_split(base64_encode($der), 64, "\n")."-----END PUBLIC KEY-----\n";
    }

    public static function uuidEnOctets(string $uuid): ?string
    {
        $hex = strtolower(str_replace('-', '', $uuid));

        return preg_match('/^[0-9a-f]{32}$/', $hex) ? hex2bin($hex) : null;
    }

    /** Millisecondes d'une date ISO, a la milliseconde pres (Mojang donne des microsecondes). */
    public static function msDepuisIso(mixed $iso): ?int
    {
        if (! is_string($iso) || ! preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/', $iso)) {
            return null;
        }
        try {
            $d = new DateTimeImmutable($iso);
        } catch (Throwable) {
            return null;
        }

        return (int) $d->format('U') * 1000 + intdiv((int) $d->format('u'), 1000);
    }

    public static function chargeSigneeV2(string $uuid, int $expireMs, string $der): ?string
    {
        $u = self::uuidEnOctets($uuid);

        return $u === null ? null : $u.pack('J', $expireMs).$der;
    }

    private static function verifie(string $donnees, string $signature, string $pem, int $algo): bool
    {
        $cle = @openssl_pkey_get_public($pem);
        if ($cle === false) {
            return false;
        }

        return @openssl_verify($donnees, $signature, $cle, $algo) === 1;
    }

    /** @return array{ok:bool, uuid?:string, motif?:string} */
    public static function verifierPreuve(array $p, array $clesMojang, int $maintenant): array
    {
        foreach (['uuid', 'publicKey', 'signatureMojang', 'defi', 'signatureDefi'] as $champ) {
            if (! is_string($p[$champ] ?? null) || $p[$champ] === '') {
                return ['ok' => false, 'motif' => 'preuve_incomplete'];
            }
        }
        if (self::uuidEnOctets($p['uuid']) === null) {
            return ['ok' => false, 'motif' => 'uuid_invalide'];
        }

        $expire = self::msDepuisIso($p['expiresAt'] ?? null);
        if ($expire === null) {
            return ['ok' => false, 'motif' => 'expiration_illisible'];
        }
        if ($expire + self::TOLERANCE_MS < $maintenant) {
            return ['ok' => false, 'motif' => 'certificat_expire'];
        }

        $der = self::derDepuisPem($p['publicKey']);
        if ($der === false || $der === '') {
            return ['ok' => false, 'motif' => 'cle_illisible'];
        }

        $charge = self::chargeSigneeV2($p['uuid'], $expire, $der);
        $sigMojang = base64_decode(preg_replace('/\s+/', '', $p['signatureMojang']), true);

        $attestee = false;
        if ($sigMojang !== false) {
            foreach ($clesMojang as $b64) {
                $derMojang = base64_decode($b64, true);
                if ($derMojang !== false && self::verifie($charge, $sigMojang, self::pemDepuisDer($derMojang), OPENSSL_ALGO_SHA1)) {
                    $attestee = true;
                    break;
                }
            }
        }
        if (! $attestee) {
            return ['ok' => false, 'motif' => 'signature_mojang_invalide'];
        }

        $pemJoueur = self::pemDepuisDer($der);
        if (@openssl_pkey_get_public($pemJoueur) === false) {
            return ['ok' => false, 'motif' => 'cle_joueur_inexploitable'];
        }

        $sigDefi = base64_decode(preg_replace('/\s+/', '', $p['signatureDefi']), true);
        if ($sigDefi === false || ! self::verifie($p['defi'], $sigDefi, $pemJoueur, OPENSSL_ALGO_SHA256)) {
            return ['ok' => false, 'motif' => 'defi_mal_signe'];
        }

        return ['ok' => true, 'uuid' => strtolower($p['uuid'])];
    }

    /**
     * Le pseudo, que le certificat ne couvre pas, via la propriete « textures »
     * signee par Mojang. Public : ne vaut que pour l'UUID deja prouve.
     *
     * @return array{ok:bool, name?:string, motif?:string}
     */
    public static function verifierProfilSigne(mixed $profil, string $uuidProuve, array $clesProfil, ?int $maintenant = null): array
    {
        $maintenant ??= Jetons::maintenantMs();
        if (! is_array($profil) || ! is_string($profil['value'] ?? null) || ! is_string($profil['signature'] ?? null)
            || $profil['value'] === '' || $profil['signature'] === '') {
            return ['ok' => false, 'motif' => 'profil_incomplet'];
        }

        $sig = base64_decode($profil['signature'], true);
        $valide = false;
        if ($sig !== false) {
            foreach ($clesProfil as $b64) {
                $der = base64_decode($b64, true);
                if ($der !== false && self::verifie($profil['value'], $sig, self::pemDepuisDer($der), OPENSSL_ALGO_SHA1)) {
                    $valide = true;
                    break;
                }
            }
        }
        if (! $valide) {
            return ['ok' => false, 'motif' => 'signature_profil_invalide'];
        }

        $brut = base64_decode($profil['value'], true);
        $doc = $brut === false ? null : json_decode($brut, true);
        if (! is_array($doc)) {
            return ['ok' => false, 'motif' => 'profil_illisible'];
        }

        $idProfil = strtolower(str_replace('-', '', (string) ($doc['profileId'] ?? '')));
        $idProuve = strtolower(str_replace('-', '', $uuidProuve));
        if ($idProfil === '' || $idProfil !== $idProuve) {
            return ['ok' => false, 'motif' => 'profil_d_un_autre_compte'];
        }

        /* Fraicheur. La signature de Mojang ne perime jamais : un blob
           « textures » garde d'avant un renommage rendait l'ANCIEN pseudo,
           peut-etre repris depuis par un autre joueur, et la session portait
           son nom (demandes d'ami, presence, registre du panneau). Le
           launcher demande le profil juste avant la preuve (auth.js) : son
           horodatage a quelques secondes. Attaque du 07/12/2026. */
        $horodatage = $doc['timestamp'] ?? null;
        if (! is_int($horodatage) && ! (is_float($horodatage) && is_finite($horodatage))) {
            return ['ok' => false, 'motif' => 'profil_sans_date'];
        }
        if ($horodatage < $maintenant - self::PROFIL_AGE_MAX_MS || $horodatage > $maintenant + 5 * self::TOLERANCE_MS) {
            return ['ok' => false, 'motif' => 'profil_perime'];
        }

        $nom = mb_substr((string) ($doc['profileName'] ?? ''), 0, 32);
        if ($nom === '') {
            return ['ok' => false, 'motif' => 'pseudo_absent'];
        }

        return ['ok' => true, 'name' => $nom];
    }
}
