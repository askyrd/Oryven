<?php

namespace Azuriom\Plugin\Oryven\Controllers\Admin;

use Azuriom\Http\Controllers\Controller;
use Azuriom\Plugin\Oryven\Noyau\Catalogue;
use Azuriom\Plugin\Oryven\Noyau\Gestion;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use InvalidArgumentException;

class JoueursController extends Controller
{
    private function gestion(): Gestion
    {
        return app(Gestion::class);
    }

    /** Execute une action du panneau et revient sur la fiche avec un message. */
    private function agir(string $uuid, callable $action, string $succes): RedirectResponse
    {
        try {
            $action($this->gestion());
        } catch (InvalidArgumentException $e) {
            return back()->with('error', $e->getMessage())->withInput();
        }

        return redirect()->route('oryven.admin.joueurs.show', strtolower($uuid))->with('success', $succes);
    }

    public function index(Request $request)
    {
        $filtre = (string) $request->query('filtre', 'tous');
        $recherche = (string) $request->query('q', '');
        $page = max(1, (int) $request->query('page', 1));
        $g = $this->gestion();
        $resultat = $g->lister($filtre, $recherche, $page);

        return view('oryven::admin.joueurs.index', [
            'lignes' => $resultat['lignes'],
            'total' => $resultat['total'],
            'compteurs' => $g->compteurs(),
            'filtre' => $filtre,
            'recherche' => $recherche,
            'page' => $page,
            'pages' => max(1, (int) ceil($resultat['total'] / 50)),
        ]);
    }

    public function ajouter(Request $request)
    {
        try {
            $uuid = $this->gestion()->ajouterParPseudo((string) $request->input('pseudo', ''));
        } catch (InvalidArgumentException $e) {
            return back()->with('error', $e->getMessage())->withInput();
        }

        return redirect()->route('oryven.admin.joueurs.show', $uuid)->with('success', 'Joueur ajoute.');
    }

    public function show(string $uuid)
    {
        $fiche = $this->gestion()->fiche($uuid);
        abort_if($fiche === null, 404);

        $catalogue = app(Catalogue::class)->tout();
        uasort($catalogue, fn ($a, $b) => [$a['slot'], $a['name']] <=> [$b['slot'], $b['name']]);

        return view('oryven::admin.joueurs.show', ['f' => $fiche, 'catalogue' => $catalogue]);
    }

    public function accorder(Request $request, string $uuid)
    {
        return $this->agir($uuid, fn (Gestion $g) => $g->accorder($uuid, (string) $request->input('motif', '')),
            'Licence accordee : le joueur peut lancer le jeu.');
    }

    public function refuser(Request $request, string $uuid)
    {
        return $this->agir($uuid, fn (Gestion $g) => $g->refuser($uuid, (string) $request->input('motif', '')),
            'Licence refusee.');
    }

    public function licence(Request $request, string $uuid)
    {
        return $this->agir($uuid, fn (Gestion $g) => $g->reglerLicence($uuid, [
            'statut' => $request->input('statut'),
            'actif' => $request->boolean('actif'),
            'licence' => $request->input('licence'),
            'date_expiration' => $request->input('date_expiration'),
            'motif_refus' => $request->input('motif_refus'),
            'admin' => $request->boolean('admin'),
        ], (string) $request->input('motif', '')), 'Licence enregistree.');
    }

    public function bannir(Request $request, string $uuid)
    {
        return $this->agir($uuid, fn (Gestion $g) => $g->bannir($uuid, (string) $request->input('motif', '')),
            'Compte banni : le launcher refusera de lancer le jeu.');
    }

    public function debannir(Request $request, string $uuid)
    {
        return $this->agir($uuid, fn (Gestion $g) => $g->debannir($uuid, (string) $request->input('motif', '')),
            'Bannissement leve.');
    }

    public function geler(Request $request, string $uuid)
    {
        return $this->agir($uuid, fn (Gestion $g) => $g->geler($uuid, (string) $request->input('motif', '')),
            'Compte banque gele : toute operation est refusee.');
    }

    public function degeler(Request $request, string $uuid)
    {
        return $this->agir($uuid, fn (Gestion $g) => $g->degeler($uuid, (string) $request->input('motif', '')),
            'Compte banque degele.');
    }

    /** Permissions DGFO : la seule porte par laquelle elles s'accordent. */
    public function dgfo(Request $request, string $uuid)
    {
        $choisies = array_filter((array) $request->input('permissions', []), 'is_string');

        return $this->agir($uuid, fn (Gestion $g) => $g->reglerDgfo($uuid, $choisies, (string) $request->input('motif', '')),
            $choisies ? 'Permissions DGFO enregistrees.' : 'Acces DGFO retire.');
    }

    /** Telecharge toutes les donnees du joueur en JSON (demande d'acces RGPD). */
    public function exporter(string $uuid)
    {
        try {
            $donnees = $this->gestion()->exporter($uuid);
        } catch (InvalidArgumentException $e) {
            return back()->with('error', $e->getMessage());
        }
        $nom = 'oryven-donnees-'.preg_replace('/[^A-Za-z0-9_]/', '', (string) ($donnees['joueur']['pseudo'] ?: 'joueur')).'.json';

        return response()->streamDownload(function () use ($donnees) {
            echo json_encode($donnees, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        }, $nom, ['Content-Type' => 'application/json; charset=utf-8']);
    }

    public function effacer(Request $request, string $uuid)
    {
        try {
            $trace = $this->gestion()->effacer($uuid, (string) $request->input('motif', ''));
        } catch (InvalidArgumentException $e) {
            return back()->with('error', $e->getMessage());
        }

        if ($trace) {
            return redirect()->route('oryven.admin.joueurs.show', strtolower($uuid))
                ->with('success', 'Donnees effacees. Seule la trace du bannissement (UUID, motif, date) est conservee.');
        }

        return redirect()->route('oryven.admin.joueurs.index')->with('success', 'Toutes les donnees du joueur ont ete effacees.');
    }

    public function coins(Request $request, string $uuid)
    {
        $montant = (int) $request->input('montant', 0);
        if ($request->input('sens') === 'retirer') {
            $montant = -abs($montant);
        } else {
            $montant = abs($montant);
        }

        return $this->agir($uuid, fn (Gestion $g) => $g->ajusterCoins($uuid, $montant, (string) $request->input('motif', '')),
            ($montant >= 0 ? 'Ory Coins ajoutes.' : 'Ory Coins retires.'));
    }

    public function donnerCosmetique(Request $request, string $uuid)
    {
        return $this->agir($uuid, fn (Gestion $g) => $g->donnerCosmetique($uuid, (string) $request->input('cosmetic_id', ''),
            (string) $request->input('motif', '')), 'Cosmetique donne.');
    }

    public function retirerCosmetique(Request $request, string $uuid)
    {
        return $this->agir($uuid, fn (Gestion $g) => $g->retirerCosmetique($uuid, (string) $request->input('cosmetic_id', ''),
            (string) $request->input('motif', '')), 'Cosmetique retire.');
    }
}
