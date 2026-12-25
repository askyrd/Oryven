@extends('admin.layouts.admin')

@section('title', 'Joueurs Oryven Client')

@section('content')
    @php
        $onglets = ['tous' => 'Tous', 'attente' => 'En attente', 'actifs' => 'Licences actives', 'refuses' => 'Refuses', 'bannis' => 'Bannis'];
    @endphp

    <div class="card shadow mb-4">
        <div class="card-body">
            <p class="text-muted mb-3">
                Tout joueur qui lance le launcher avec son compte Microsoft apparait ici. Il ne peut jouer
                qu'une fois sa licence <strong>accordee</strong> ; un compte <strong>banni</strong> ne peut plus
                lancer le jeu, meme avec une licence.
            </p>

            <ul class="nav nav-pills mb-3">
                @foreach($onglets as $cle => $nom)
                    <li class="nav-item">
                        <a class="nav-link @if($filtre === $cle) active @endif"
                           href="{{ route('oryven.admin.joueurs.index', ['filtre' => $cle, 'q' => $recherche]) }}">
                            {{ $nom }} <span class="badge bg-light text-dark">{{ $compteurs[$cle] ?? 0 }}</span>
                        </a>
                    </li>
                @endforeach
            </ul>

            <div class="row g-2 mb-3">
                <div class="col-md-6">
                    <form method="GET" action="{{ route('oryven.admin.joueurs.index') }}" class="d-flex gap-2">
                        <input type="hidden" name="filtre" value="{{ $filtre }}">
                        <input type="search" name="q" value="{{ $recherche }}" class="form-control" placeholder="Pseudo ou UUID">
                        <button class="btn btn-primary" type="submit"><i class="bi bi-search"></i></button>
                    </form>
                </div>
                <div class="col-md-6">
                    <form method="POST" action="{{ route('oryven.admin.joueurs.ajouter') }}" class="d-flex gap-2">
                        @csrf
                        <input type="text" name="pseudo" value="{{ old('pseudo') }}" class="form-control" placeholder="Ajouter par pseudo Minecraft" maxlength="16" required>
                        <button class="btn btn-success" type="submit"><i class="bi bi-person-plus"></i> Ajouter</button>
                    </form>
                </div>
            </div>

            <div class="table-responsive">
                <table class="table table-hover align-middle">
                    <thead class="table-dark">
                    <tr>
                        <th>Joueur</th>
                        <th>Etat</th>
                        <th>Licence</th>
                        <th class="text-end">Ory Coins</th>
                        <th>Derniere tentative</th>
                        <th class="text-end">Lancements</th>
                    </tr>
                    </thead>
                    <tbody>
                    @forelse($lignes as $l)
                        <tr>
                            <td>
                                <a href="{{ route('oryven.admin.joueurs.show', $l['uuid']) }}">{{ $l['pseudo'] ?: '(sans pseudo)' }}</a>
                                <div class="small text-muted font-monospace">{{ $l['uuid'] }}</div>
                            </td>
                            <td>@include('oryven::admin._etat', ['etat' => $l['etat']])</td>
                            <td>
                                {{ $l['licence'] ?? '-' }}
                                @if((int) ($l['admin'] ?? 0) === 1) <span class="badge bg-info">admin</span> @endif
                                @if(!empty($l['date_expiration'])) <div class="small text-muted">jusqu'au {{ $l['date_expiration'] }}</div> @endif
                            </td>
                            <td class="text-end">{{ number_format($l['coins'], 0, '.', ',') }}</td>
                            <td>{{ $l['derniere_vue'] ? str_replace(['T', 'Z'], [' ', ''], $l['derniere_vue']) : '-' }}</td>
                            <td class="text-end">{{ (int) $l['tentatives'] }}</td>
                        </tr>
                    @empty
                        <tr><td colspan="6" class="text-center text-muted py-4">Aucun joueur.</td></tr>
                    @endforelse
                    </tbody>
                </table>
            </div>

            @if($pages > 1)
                <nav>
                    <ul class="pagination">
                        @for($i = 1; $i <= $pages; $i++)
                            <li class="page-item @if($i === $page) active @endif">
                                <a class="page-link" href="{{ route('oryven.admin.joueurs.index', ['filtre' => $filtre, 'q' => $recherche, 'page' => $i]) }}">{{ $i }}</a>
                            </li>
                        @endfor
                    </ul>
                </nav>
            @endif
        </div>
    </div>
@endsection
