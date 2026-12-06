<?php

namespace Azuriom\Plugin\Oryven\Providers;

use Azuriom\Extensions\Plugin\BaseRouteServiceProvider;
use Illuminate\Support\Facades\Route;

class RouteServiceProvider extends BaseRouteServiceProvider
{
    public function loadRoutes(): void
    {
        Route::middleware(['admin-access', 'can:oryven.admin'])
            ->prefix('admin/'.$this->plugin->id)
            ->name($this->plugin->id.'.admin.')
            ->group(plugin_path($this->plugin->id.'/routes/admin.php'));

        /* Le relais : ni session, ni cookie, ni jeton CSRF. L'identite passe
           par l'en-tete Authorization, jamais par un cookie. Pas de CORS non
           plus (voir OryvenServiceProvider::boot) : aucun site tiers ne lit
           ses reponses depuis un navigateur. */
        Route::prefix('api/'.$this->plugin->id)
            ->name($this->plugin->id.'.api.')
            ->group(plugin_path($this->plugin->id.'/routes/api.php'));
    }
}
