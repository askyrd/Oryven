<?php

namespace Azuriom\Plugin\Oryven\Noyau;

/**
 * Catalogue des cosmetiques et empreintes des codes promo.
 *
 * Les deux fichiers de data/ sont DERIVES du launcher par
 * tools/exporter-catalogue-relais.js : on ne les edite pas a la main.
 */
final class Catalogue
{
    /** @var array<string, array> */
    private array $parId = [];

    /** @var array<string, array> */
    private array $promos = [];

    public function __construct(string $dossierData)
    {
        $items = json_decode((string) @file_get_contents($dossierData.'/catalogue.json'), true) ?: [];
        foreach ($items as $it) {
            if (is_array($it) && is_string($it['id'] ?? null)) {
                $this->parId[$it['id']] = $it;
            }
        }

        $p = json_decode((string) @file_get_contents($dossierData.'/promo-hashes.json'), true) ?: [];
        foreach (($p['entries'] ?? []) as $e) {
            if (is_array($e) && is_string($e['hash'] ?? null)) {
                $this->promos[strtolower($e['hash'])] = $e;
            }
        }
    }

    public function piece(string $id): ?array
    {
        return $this->parId[$id] ?? null;
    }

    /** @return array<string, array> */
    public function tout(): array
    {
        return $this->parId;
    }

    public function promo(string $empreinte): ?array
    {
        return $this->promos[strtolower($empreinte)] ?? null;
    }
}
