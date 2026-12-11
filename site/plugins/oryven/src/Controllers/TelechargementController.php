<?php

namespace Azuriom\Plugin\Oryven\Controllers;

use Azuriom\Http\Controllers\Controller;
use Azuriom\Plugin\Oryven\Noyau\Distribution;
use Illuminate\Http\Request;
use Throwable;

/**
 * Les pages publiques du telechargement du launcher.
 *
 * GET montre la page, ne consomme rien ; seul le POST du bouton
 * « Telecharger » consomme une utilisation, puis redirige vers un lien GitHub
 * signe de quelques minutes. Le navigateur qui a consomme l'invitation garde
 * 30 minutes pour relancer un telechargement coupe, sans en consommer une
 * autre.
 */
class TelechargementController extends Controller
{
    private const REPRISE_S = 1800;

    private function page(string $etat, array $donnees = [])
    {
        return response()->view('oryven::telecharger', ['etat' => $etat] + $donnees, $etat === 'erreur' ? 503 : 200)
            ->header('X-Robots-Tag', 'noindex, nofollow')
            ->header('Referrer-Policy', 'no-referrer')
            ->header('Cache-Control', 'no-store');
    }

    private function version(Distribution $d): ?array
    {
        $v = $d->versionActuelle();

        return $v !== null && (string) $v['url'] !== '' ? $v : null;
    }

    public function public()
    {
        $d = app(Distribution::class);
        $v = $this->version($d);
        if (! $d->estPublie() || $v === null) {
            return $this->page('ferme');
        }

        return $this->page('pret', ['version' => $v['version'], 'action' => route('oryven.telecharger.public.go')]);
    }

    public function publicTelecharger(Request $request)
    {
        $d = app(Distribution::class);
        $v = $this->version($d);
        if (! $d->estPublie() || $v === null) {
            return $this->page('ferme');
        }
        try {
            $lien = $d->lienTemporaire((string) $v['url']);
        } catch (Throwable $e) {
            report($e);

            return $this->page('erreur');
        }
        $d->journaliser('public', null, (string) $v['version'], (string) $request->ip());

        return $this->lancer($lien);
    }

    public function invitation(Request $request, string $jeton)
    {
        $d = app(Distribution::class);
        $v = $this->version($d);
        if ($v === null) {
            return $this->page('ferme');
        }
        if ($d->invitationValide($jeton) === null && ! $this->repriseOuverte($request, $jeton)) {
            return $this->page('invalide');
        }

        return $this->page('pret', ['version' => $v['version'], 'action' => route('oryven.telecharger.invitation.go', $jeton)]);
    }

    public function invitationTelecharger(Request $request, string $jeton)
    {
        $d = app(Distribution::class);
        $v = $this->version($d);
        if ($v === null) {
            return $this->page('ferme');
        }
        $reprise = $this->repriseOuverte($request, $jeton);
        $invitation = $d->invitationValide($jeton);
        if ($invitation === null && ! $reprise) {
            return $this->page('invalide');
        }
        /* Le lien signe d'abord : si GitHub refuse, l'invitation n'est pas perdue. */
        try {
            $lien = $d->lienTemporaire((string) $v['url']);
        } catch (Throwable $e) {
            report($e);

            return $this->page('erreur');
        }
        if (! $reprise) {
            if (! $d->consommer($jeton)) {
                return $this->page('invalide');
            }
            $request->session()->put($this->cleReprise($jeton), time() + self::REPRISE_S);
            $d->journaliser('invitation', (int) $invitation['id'], (string) $v['version'], (string) $request->ip());
        }

        return $this->lancer($lien);
    }

    /**
     * Pas de redirection : la CSP du site (form-action 'self') interdit a un
     * formulaire de rediriger vers un autre domaine, et Chrome bloquait le
     * saut vers GitHub en silence. Une page qui lance le telechargement par
     * l'en-tete Refresh (navigation, hors form-action), avec un lien de
     * secours, n'est pas concernee.
     */
    private function lancer(string $lien)
    {
        return $this->page('lancement', ['lien' => $lien])->header('Refresh', '1; url='.$lien);
    }

    private function cleReprise(string $jeton): string
    {
        return 'oryven_reprise.'.substr(Distribution::empreinte($jeton), 0, 32);
    }

    private function repriseOuverte(Request $request, string $jeton): bool
    {
        return (int) $request->session()->get($this->cleReprise($jeton), 0) > time();
    }
}
