<?php

namespace Azuriom\Plugin\Oryven\Controllers\Admin;

use Azuriom\Http\Controllers\Controller;
use Azuriom\Plugin\Oryven\Noyau\Depot;
use Azuriom\Plugin\Oryven\Noyau\Distribution;
use Azuriom\Plugin\Oryven\Noyau\Gestion;
use Azuriom\Plugin\Oryven\Noyau\Mojang;
use Illuminate\Http\Request;
use InvalidArgumentException;
use Throwable;

class PanneauController extends Controller
{
    public function versions()
    {
        $dist = app(Distribution::class);

        return view('oryven::admin.versions', [
            'versions' => app(Gestion::class)->versions(),
            'publie' => $dist->estPublie(),
            'depot' => $dist->depot(),
            'jetonPose' => $dist->jetonPose(),
            'invitations' => $dist->invitations(30),
            'telechargements' => $dist->telechargements(30),
            'nouvelleInvitation' => session('oryven_invitation'),
            'pagePublique' => route('oryven.telecharger.public'),
        ]);
    }

    private function admin(): string
    {
        return (string) (auth()->user()?->name ?? 'admin');
    }

    private function tracer(string $detail): void
    {
        app(Depot::class)->inserer('actions_admin', [
            'admin' => $this->admin(), 'cible_uuid' => '', 'cible_pseudo' => '',
            'action' => 'launcher', 'detail' => mb_substr($detail, 0, 255), 'motif' => '',
            'cree_le' => gmdate('Y-m-d\TH:i:s\Z'),
        ]);
    }

    /** Publier ou retirer la publication du launcher (la porte publique). */
    public function publication(Request $request)
    {
        $publie = $request->input('publie') === '1';
        app(Distribution::class)->poserPublication($publie);
        $this->tracer($publie ? 'launcher publie' : 'publication du launcher retiree');

        return redirect()->route('oryven.admin.versions.index')->with('success', $publie
            ? 'Launcher publie : tout le monde peut le telecharger depuis la page publique.'
            : 'Publication retiree : seuls les liens d\'invitation valides permettent encore le telechargement.');
    }

    /** Depot des releases et jeton GitHub de lecture (jamais reaffiche). */
    public function github(Request $request)
    {
        $dist = app(Distribution::class);
        try {
            $dist->poserDepot((string) $request->input('depot', ''));
            if ($request->filled('jeton') || $request->boolean('effacer')) {
                $dist->poserJeton($request->boolean('effacer') ? '' : (string) $request->input('jeton'));
            }
        } catch (InvalidArgumentException $e) {
            return back()->with('error', $e->getMessage());
        }
        $this->tracer('reglages GitHub du telechargement modifies');

        return redirect()->route('oryven.admin.versions.index')->with('success', 'Reglages GitHub enregistres.');
    }

    public function creerInvitation(Request $request)
    {
        try {
            $jeton = app(Distribution::class)->creerInvitation((string) $request->input('note', ''),
                (int) $request->input('max', 1), (int) $request->input('heures', 48), $this->admin());
        } catch (InvalidArgumentException $e) {
            return back()->with('error', $e->getMessage())->withInput();
        }
        $this->tracer('invitation creee : '.mb_substr((string) $request->input('note', ''), 0, 64));

        return redirect()->route('oryven.admin.versions.index')
            ->with('oryven_invitation', route('oryven.telecharger.invitation', $jeton));
    }

    public function revoquerInvitation(int $id)
    {
        try {
            app(Distribution::class)->revoquer($id);
        } catch (InvalidArgumentException $e) {
            return back()->with('error', $e->getMessage());
        }
        $this->tracer('invitation #'.$id.' revoquee');

        return redirect()->route('oryven.admin.versions.index')->with('success', 'Invitation revoquee.');
    }

    public function revoquerInvitations()
    {
        $n = app(Distribution::class)->revoquerToutes();
        $this->tracer($n.' invitation(s) revoquee(s)');

        return redirect()->route('oryven.admin.versions.index')->with('success', $n.' invitation(s) revoquee(s).');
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
