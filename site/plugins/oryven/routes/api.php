<?php

use Azuriom\Plugin\Oryven\Controllers\RelaisController;
use Illuminate\Support\Facades\Route;

/* Une seule route : le Relais aiguille lui-meme, avec la table de routes de
   l'ancien Worker. Le launcher n'a que l'origine a changer. */
Route::any('{chemin}', RelaisController::class)->where('chemin', '.*')->name('relais');
