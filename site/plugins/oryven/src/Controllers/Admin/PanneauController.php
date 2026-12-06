<?php

namespace Azuriom\Plugin\Oryven\Controllers\Admin;

use Azuriom\Http\Controllers\Controller;
use Azuriom\Plugin\Oryven\Noyau\Depot;
use Azuriom\Plugin\Oryven\Noyau\Gestion;
use Azuriom\Plugin\Oryven\Noyau\Mojang;
use Illuminate\Http\Request;
use InvalidArgumentException;
use Throwable;

class PanneauController extends Controller
{
    public function versions()
    {
        return view('oryven::admin.versions', ['versions' => app(Gestion::class)->versions()]);
    }

    public function publierVersion(Request $request)
    {
        try {
            app(Gestion::class)->publierVersion((string) $request->input('version', ''), (string) $request->input('minimum', ''),
                (string) $request->input('url', ''), (string) $request->input('notes', ''));
        } catch (InvalidArgumentException $e) {
            return back()->with('error', $e->getMessage())->withInput();
        }

        return redirect()->route('oryven.admin.versions.index')->with('success', 'Version publiee : les launchers la verront sous cinq minutes.');
    }

    public function supprimerVersion(int $id)
    {
        try {
            app(Gestion::class)->supprimerVersion($id);
        } catch (InvalidArgumentException $e) {
            return back()->with('error', $e->getMessage());
        }

        return redirect()->route('oryven.admin.versions.index')->with('success', 'Version retiree.');
    }

    public function journal()
    {
        return view('oryven::admin.journal', ['actions' => app(Gestion::class)->journal(300)]);
    }

    /**
     * L'etat du relais en un coup d'oeil : la base repond-elle, Mojang
     * repond-il depuis ce serveur, la cle de serveur est-elle posee.
     */
    public function reglages()
    {
        $base = ['ok' => false, 'erreur' => null, 'lignes' => []];
        $cleServeur = false;
        try {
            $d = app(Depot::class);
            foreach (['joueurs', 'licences', 'portefeuilles', 'cosmetiques', 'transactions', 'amities', 'connexions'] as $t) {
                $base['lignes'][$t] = (int) ($d->un('SELECT COUNT(*) AS n FROM '.$t)['n'] ?? 0);
            }
            $base['ok'] = true;
            $cleServeur = (string) $d->reglage('cle_serveur') !== '';
        } catch (Throwable $e) {
            $base['erreur'] = $e->getMessage();
        }

        return view('oryven::admin.reglages', [
            'base' => $base,
            'cleServeur' => $cleServeur,
            'nouvelleCle' => session('oryven_nouvelle_cle'),
            'mojang' => Mojang::sonder(),
            'origine' => url('/api/oryven'),
        ]);
    }

    /**
     * Nouvelle cle pour le plugin du serveur Minecraft. Montree UNE fois,
     * a l'administrateur qui l'a demandee, pour qu'il la recopie dans le
     * config.yml du plugin ; elle n'est plus jamais affichee ensuite.
     */
    public function genererCleServeur()
    {
        $cle = bin2hex(random_bytes(32));
        app(Depot::class)->poserReglage('cle_serveur', $cle);
        app(Depot::class)->inserer('actions_admin', [
            'admin' => (string) (auth()->user()?->name ?? 'admin'), 'cible_uuid' => '', 'cible_pseudo' => '',
            'action' => 'cle_serveur', 'detail' => 'nouvelle cle de serveur generee', 'motif' => '',
            'cree_le' => gmdate('Y-m-d\TH:i:s\Z'),
        ]);

        return redirect()->route('oryven.admin.reglages')->with('oryven_nouvelle_cle', $cle);
    }
}
