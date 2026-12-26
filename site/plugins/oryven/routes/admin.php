<?php

use Azuriom\Plugin\Oryven\Controllers\Admin\JoueursController;
use Azuriom\Plugin\Oryven\Controllers\Admin\PanneauController;
use Illuminate\Support\Facades\Route;

Route::get('/', [JoueursController::class, 'index'])->name('index');

Route::prefix('joueurs')->name('joueurs.')->controller(JoueursController::class)->group(function () {
    Route::get('/', 'index')->name('index');
    Route::post('/', 'ajouter')->name('ajouter');
    Route::get('/{uuid}', 'show')->name('show');
    Route::post('/{uuid}/accorder', 'accorder')->name('accorder');
    Route::post('/{uuid}/refuser', 'refuser')->name('refuser');
    Route::post('/{uuid}/licence', 'licence')->name('licence');
    Route::post('/{uuid}/bannir', 'bannir')->name('bannir');
    Route::post('/{uuid}/debannir', 'debannir')->name('debannir');
    Route::post('/{uuid}/geler', 'geler')->name('geler');
    Route::post('/{uuid}/degeler', 'degeler')->name('degeler');
    Route::post('/{uuid}/dgfo', 'dgfo')->name('dgfo');
    Route::post('/{uuid}/coins', 'coins')->name('coins');
    Route::post('/{uuid}/effacer', 'effacer')->name('effacer');
    Route::post('/{uuid}/exporter', 'exporter')->name('exporter');
    Route::post('/{uuid}/cosmetiques', 'donnerCosmetique')->name('cosmetiques.donner');
    Route::post('/{uuid}/cosmetiques/retirer', 'retirerCosmetique')->name('cosmetiques.retirer');
});

Route::controller(PanneauController::class)->group(function () {
    Route::get('/versions', 'versions')->name('versions.index');
    Route::post('/versions', 'publierVersion')->name('versions.publier');
    Route::post('/versions/{id}/supprimer', 'supprimerVersion')->name('versions.supprimer');
    Route::post('/versions/publication', 'publication')->name('versions.publication');
    Route::post('/versions/github', 'github')->name('versions.github');
    Route::post('/versions/invitations', 'creerInvitation')->name('versions.invitations.creer');
    Route::post('/versions/invitations/revoquer-tout', 'revoquerInvitations')->name('versions.invitations.revoquer-tout');
    Route::post('/versions/invitations/{id}/revoquer', 'revoquerInvitation')->name('versions.invitations.revoquer');
    Route::get('/journal', 'journal')->name('journal');
    Route::get('/reglages', 'reglages')->name('reglages');
    Route::post('/reglages/cle-serveur', 'genererCleServeur')->name('reglages.cle');
});
