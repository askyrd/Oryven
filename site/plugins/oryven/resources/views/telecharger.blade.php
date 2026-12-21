@extends('layouts.app')

@section('title', 'Télécharger Oryven Client')

@section('content')
    <div class="container py-5" style="max-width: 640px">
        <div class="card shadow-sm">
            <div class="card-body p-4 text-center">
                <h1 class="h3 mb-3">Oryven Client</h1>

                @if($etat === 'pret')
                    <p class="text-muted mb-4">Version {{ $version }} pour Windows (64 bits).</p>
                    <form method="POST" action="{{ $action }}">
                        @csrf
                        <button type="submit" class="btn btn-primary btn-lg">
                            <i class="bi bi-download"></i> Télécharger le launcher
                        </button>
                    </form>
                    <p class="small text-muted mt-4 mb-0">
                        Après l'installation, connecte-toi avec ton compte Microsoft :
                        l'accès au jeu est accordé par l'équipe Oryven.
                    </p>
                @elseif($etat === 'lancement')
                    <p class="mb-3">Ton téléchargement va commencer.</p>
                    <a href="{{ $lien }}" class="btn btn-primary btn-lg" rel="noreferrer">
                        <i class="bi bi-download"></i> Il ne démarre pas ? Clique ici
                    </a>
                    <p class="small text-muted mt-4 mb-0">
                        Ce lien est valable quelques minutes. Après l'installation, connecte-toi avec ton compte
                        Microsoft : l'accès au jeu est accordé par l'équipe Oryven.
                    </p>
                @elseif($etat === 'invalide')
                    <p class="mb-1">Ce lien de téléchargement n'est plus valable.</p>
                    <p class="small text-muted mb-0">Il a déjà servi, il a expiré ou il a été retiré. Demande un nouveau lien.</p>
                @elseif($etat === 'erreur')
                    <p class="mb-1">Le téléchargement est momentanément indisponible.</p>
                    <p class="small text-muted mb-0">Réessaie dans quelques minutes : ton lien n'a pas été utilisé.</p>
                @else
                    <p class="mb-1">Le launcher n'est pas disponible au téléchargement pour le moment.</p>
                    <p class="small text-muted mb-0">Si tu as reçu un lien d'invitation, ouvre-le directement.</p>
                @endif
            </div>
        </div>
    </div>
@endsection
