<?php

namespace Azuriom\Plugin\Oryven\Controllers;

use Azuriom\Http\Controllers\Controller;
use Azuriom\Plugin\Oryven\Noyau\Relais;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Throwable;

class RelaisController extends Controller
{
    /**
     * Aucun en-tete CORS, volontairement. Le launcher, le mod et le plugin du
     * serveur parlent au relais depuis Node ou Java, qui ignorent le CORS.
     * Seuls les navigateurs le respectent : sans autorisation, une page web
     * piegee ne peut ni lire une reponse du relais ni y envoyer de requete
     * authentifiee (la pre-verification echoue).
     */
    private const ENTETES = [
        'Cache-Control' => 'no-store',
        'X-Content-Type-Options' => 'nosniff',
        'X-Frame-Options' => 'DENY',
        'Referrer-Policy' => 'no-referrer',
        'Content-Security-Policy' => "default-src 'none'; frame-ancestors 'none'",
        'Cross-Origin-Resource-Policy' => 'same-origin',
    ];

    /** Une preuve par certificat pese quelques Ko ; rien de legitime n'approche 64 Ko. */
    public const CORPS_MAX = 65536;

    /** Taille maximale d'un en-tete transmis au relais. */
    public const ENTETE_MAX = 4096;

    public function __invoke(Request $request, string $chemin = ''): JsonResponse|Response
    {
        if ($request->isMethod('OPTIONS')) {
            return response('', 204, self::ENTETES);
        }

        $annonce = (int) $request->headers->get('content-length', '0');
        if ($annonce > self::CORPS_MAX) {
            return $this->repondre(413, ['ok' => false, 'error' => 'trop_volumineux']);
        }
        $corps = (string) $request->getContent();
        if (strlen($corps) > self::CORPS_MAX) {
            return $this->repondre(413, ['ok' => false, 'error' => 'trop_volumineux']);
        }

        $entetes = [];
        foreach (['authorization', 'x-evergreen-presence', 'x-evergreen-server-key'] as $nom) {
            $valeur = (string) $request->headers->get($nom, '');
            if (strlen($valeur) > self::ENTETE_MAX) {
                return $this->repondre(431, ['ok' => false, 'error' => 'entete_trop_long']);
            }
            $entetes[$nom] = $valeur;
        }

        try {
            [$statut, $donnees] = app(Relais::class)->traiter(
                $request->method(), '/'.ltrim($chemin, '/'), $entetes, $corps, (string) $request->ip());
        } catch (Throwable $e) {
            /* La base Oryven injoignable (mot de passe absent du .env, MySQL
               arrete) arrive ici, avant meme le Relais. Le detail part dans
               le journal du site, jamais dans la reponse. */
            report($e);
            [$statut, $donnees] = [502, ['ok' => false, 'error' => 'backend_unreachable']];
        }

        return $this->repondre($statut, $donnees);
    }

    private function repondre(int $statut, array|object $donnees): JsonResponse
    {
        return response()->json($donnees, $statut, self::ENTETES, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    }
}
