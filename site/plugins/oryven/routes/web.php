<?php

use Azuriom\Plugin\Oryven\Controllers\TelechargementController;
use Illuminate\Support\Facades\Route;

Route::controller(TelechargementController::class)->group(function () {
    Route::get('/', 'public')->name('public');
    Route::post('/', 'publicTelecharger')->name('public.go');
    Route::get('/{jeton}', 'invitation')->where('jeton', '[A-Za-z0-9_-]{16,64}')->name('invitation');
    Route::post('/{jeton}', 'invitationTelecharger')->where('jeton', '[A-Za-z0-9_-]{16,64}')->name('invitation.go');
});
