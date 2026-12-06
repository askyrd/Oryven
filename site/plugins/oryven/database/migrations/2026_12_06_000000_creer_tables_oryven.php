<?php

use Azuriom\Plugin\Oryven\Noyau\Connexion;
use Azuriom\Plugin\Oryven\Noyau\Depot;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/* La migration tourne a l'activation du plugin, quand ses classes ne sont
   peut-etre pas encore autochargees : on les charge par leur chemin. */
require_once __DIR__.'/../../src/Noyau/Connexion.php';
require_once __DIR__.'/../../src/Noyau/Depot.php';

return new class extends Migration
{
    /**
     * Les tables vivent dans la base « Oryven », pas dans celle du site.
     * Sans ORYVEN_DB_PASSWORD dans le .env, la connexion echoue ici, et
     * Azuriom laisse le plugin desactive : rien n'est a moitie installe.
     */
    public function up(): void
    {
        Connexion::enregistrer();
        (new Depot(DB::connection(Connexion::NOM)->getPdo()))->installerSchema();
    }

    /** Les donnees des joueurs ne sont jamais effacees par un retour arriere. */
    public function down(): void
    {
    }
};
