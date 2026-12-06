@extends('admin.layouts.admin')

@section('title', 'Relais Oryven Client')

@section('content')
    <div class="row">
        <div class="col-lg-6">
            <div class="card shadow mb-4">
                <div class="card-header"><h3 class="h6 mb-0"><i class="bi bi-database"></i> Base de donnees Oryven</h3></div>
                <div class="card-body">
                    @if($base['ok'])
                        <p class="text-success"><i class="bi bi-check-circle"></i> La base repond.</p>
                        <table class="table table-sm mb-0">
                            @foreach($base['lignes'] as $table => $n)
                                <tr><td>{{ $table }}</td><td class="text-end">{{ $n }}</td></tr>
                            @endforeach
                        </table>
                    @else
                        <p class="text-danger mb-1"><i class="bi bi-x-circle"></i> La base ne repond pas.</p>
                        <p class="small text-muted mb-0">
                            Verifier la ligne <code>ORYVEN_DB_PASSWORD</code> du fichier <code>.env</code> du site.
                            @if($base['erreur']) <br>Erreur : {{ \Illuminate\Support\Str::limit($base['erreur'], 200) }} @endif
                        </p>
                    @endif
                </div>
            </div>

            <div class="card shadow mb-4">
                <div class="card-header"><h3 class="h6 mb-0"><i class="bi bi-link-45deg"></i> Adresse du relais</h3></div>
                <div class="card-body">
                    <p class="mb-1">Le launcher parle a : <code>{{ $origine }}</code></p>
                    <p class="small text-muted mb-0">Verification rapide : <a href="{{ $origine }}/v1/health" target="_blank" rel="noopener">{{ $origine }}/v1/health</a></p>
                </div>
            </div>
        </div>

        <div class="col-lg-6">
            <div class="card shadow mb-4">
                <div class="card-header"><h3 class="h6 mb-0"><i class="bi bi-microsoft"></i> Services Mojang depuis ce serveur</h3></div>
                <div class="card-body">
                    <table class="table table-sm mb-2">
                        @foreach($mojang as $nom => $s)
                            <tr>
                                <td>{{ $nom }}</td>
                                <td>
                                    @if(! empty($s['erreur']))
                                        <span class="text-danger">injoignable</span> <span class="small text-muted">{{ $s['erreur'] }}</span>
                                    @elseif(! empty($s['bloque']))
                                        <span class="text-danger">bloque ({{ $s['statut'] }} HTML)</span>
                                    @else
                                        <span class="text-success">repond</span> <span class="small text-muted">{{ $s['statut'] }} &middot; {{ $s['ms'] }} ms</span>
                                    @endif
                                </td>
                            </tr>
                        @endforeach
                    </table>
                    <p class="small text-muted mb-0">Un 401 en JSON est normal : la sonde n'envoie pas de jeton.</p>
                </div>
            </div>

            <div class="card shadow mb-4">
                <div class="card-header"><h3 class="h6 mb-0"><i class="bi bi-hdd-network"></i> Cle du serveur Minecraft</h3></div>
                <div class="card-body">
                    @if($nouvelleCle)
                        <div class="alert alert-warning">
                            <p class="mb-1"><strong>Nouvelle cle, affichee une seule fois :</strong></p>
                            <code class="user-select-all text-break">{{ $nouvelleCle }}</code>
                            <p class="small mb-0 mt-1">Recopiez-la dans le config.yml du plugin du serveur, puis quittez cette page.</p>
                        </div>
                    @endif
                    <p>Etat : {!! $cleServeur ? '<span class="text-success">cle posee</span>' : '<span class="text-muted">aucune cle</span>' !!}</p>
                    <form method="POST" action="{{ route('oryven.admin.reglages.cle') }}"
                          onsubmit="return confirm('Generer une nouvelle cle ? L\'ancienne cessera de fonctionner.')">
                        @csrf
                        <button class="btn btn-outline-primary" type="submit"><i class="bi bi-arrow-repeat"></i> Generer une nouvelle cle</button>
                    </form>
                </div>
            </div>
        </div>
    </div>
@endsection
