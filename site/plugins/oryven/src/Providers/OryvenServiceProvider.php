<?php

namespace Azuriom\Plugin\Oryven\Providers;

use Azuriom\Extensions\Plugin\BasePluginServiceProvider;
use Azuriom\Models\Permission;
use Azuriom\Plugin\Oryven\Noyau\Catalogue;
use Azuriom\Plugin\Oryven\Noyau\Connexion;
use Azuriom\Plugin\Oryven\Noyau\Depot;
use Azuriom\Plugin\Oryven\Noyau\Distribution;
use Azuriom\Plugin\Oryven\Noyau\Gestion;
use Azuriom\Plugin\Oryven\Noyau\Relais;
use Illuminate\Support\Facades\DB;

class OryvenServiceProvider extends BasePluginServiceProvider
{
    public function register(): void
    {
        Connexion::enregistrer();

        /* Paresseux : rien ne touche la base Oryven tant qu'une page du
           panneau ou une route du relais ne la demande pas. Le reste du site
           ne paie donc rien, et une base injoignable ne le casse pas. */
        $this->app->singleton(Depot::class, fn () => new Depot(DB::connection(Connexion::NOM)->getPdo()));
        $this->app->singleton(Catalogue::class, fn () => new Catalogue(dirname(__DIR__, 2).'/data'));
        $this->app->singleton(Relais::class, fn ($app) => new Relais($app->make(Depot::class), $app->make(Catalogue::class),
            [
                'poivre' => (string) config('app.key'),
                'telechargement' => url('/telecharger'),
                /* Les fichiers de mise a jour du launcher, par lien signe. */
                'lienMaj' => fn (string $nom) => $app->make(Distribution::class)->lienMaj($nom),
            ]));
        /* Le jeton GitHub est chiffre au repos avec la cle du site. */
        $this->app->singleton(Distribution::class, fn ($app) => new Distribution($app->make(Depot::class), [
            'chiffrer' => fn (string $s) => encrypt($s),
            'dechiffrer' => fn (string $s) => (string) decrypt($s),
        ]));
        $this->app->bind(Gestion::class, fn ($app) => new Gestion(
            $app->make(Depot::class), $app->make(Catalogue::class), (string) (auth()->user()?->name ?? 'admin')));
    }

    public function boot(): void
    {
        $this->loadViews();
        $this->loadMigrations();
        $this->registerAdminNavigation();

        /* Le CORS de Laravel couvre tout `api/*` avec l'origine « * ». Le
           relais n'en veut pas : ses clients (Node, Java) l'ignorent, et un
           navigateur ne doit pas pouvoir lire ses reponses depuis un autre
           site. Retire pour ce prefixe seulement : l'API publique
           d'Azuriom (actualites) garde son reglage. */
        if (! $this->app->runningInConsole() && $this->app['request']->is('api/oryven', 'api/oryven/*')) {
            config(['cors.paths' => []]);
        }

        Permission::registerPermissions([
            'oryven.admin' => 'Gerer les joueurs Oryven (licences, bans, Ory Coins, cosmetiques)',
        ]);
    }

    protected function adminNavigation(): array
    {
        return [
            'oryven' => [
                'name' => 'Oryven Client',
                'type' => 'dropdown',
                'icon' => 'bi bi-controller',
                'route' => 'oryven.admin.*',
                'permission' => 'oryven.admin',
                'items' => [
                    'oryven.admin.joueurs.index' => ['name' => 'Joueurs', 'permission' => 'oryven.admin'],
                    'oryven.admin.versions.index' => ['name' => 'Versions du launcher', 'permission' => 'oryven.admin'],
                    'oryven.admin.journal' => ['name' => 'Journal des actions', 'permission' => 'oryven.admin'],
                    'oryven.admin.reglages' => ['name' => 'Relais et reglages', 'permission' => 'oryven.admin'],
                ],
            ],
        ];
    }
}
