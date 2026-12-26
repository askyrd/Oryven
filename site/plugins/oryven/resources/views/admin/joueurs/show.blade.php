@extends('admin.layouts.admin')

@php
    $j = $f['joueur'];
    $lic = $f['licence'];
    $w = $f['portefeuille'];
    $possedes = array_column($f['cosmetiques'], 'cosmetic_id');
    $date = fn ($iso) => $iso ? str_replace(['T', 'Z'], [' ', ''], $iso) : '-';
@endphp

@section('title', 'Joueur : '.($j['pseudo'] ?: $j['uuid']))

@section('content')
    <p>
        <a href="{{ route('oryven.admin.joueurs.index') }}"><i class="bi bi-arrow-left"></i> Tous les joueurs</a>
    </p>

    <div class="card shadow mb-4">
        <div class="card-body d-flex flex-wrap gap-4 align-items-center">
            <div>
                <h2 class="h4 mb-1">{{ $j['pseudo'] ?: '(sans pseudo)' }} @include('oryven::admin._etat', ['etat' => $f['etat']])</h2>
                <div class="font-monospace small text-muted">{{ $j['uuid'] }}</div>
            </div>
            <div class="small">
                <div>Premiere tentative : {{ $date($j['premiere_vue']) }}</div>
                <div>Derniere tentative : {{ $date($j['derniere_vue']) }} ({{ (int) $j['tentatives'] }} lancement(s))</div>
                <div>Amis : {{ $f['amis'] }}
                    @if($f['en_ligne']) &middot; <span class="text-success">en ligne</span> ({{ $f['en_ligne']['version'] }}{{ $f['en_ligne']['server'] ? ', '.$f['en_ligne']['server'] : '' }}) @endif
                </div>
            </div>
        </div>
    </div>

    <div class="row">
        {{-- Licence --}}
        <div class="col-lg-6">
            <div class="card shadow mb-4">
                <div class="card-header"><h3 class="h6 mb-0"><i class="bi bi-key"></i> Licence</h3></div>
                <div class="card-body">
                    <div class="d-flex gap-2 mb-3">
                        <form method="POST" action="{{ route('oryven.admin.joueurs.accorder', $j['uuid']) }}">
                            @csrf
                            <button class="btn btn-success" type="submit"><i class="bi bi-check-lg"></i> Accorder</button>
                        </form>
                        <form method="POST" action="{{ route('oryven.admin.joueurs.refuser', $j['uuid']) }}" class="d-flex gap-2">
                            @csrf
                            <input type="text" name="motif" class="form-control" placeholder="Motif du refus (montre au joueur)" maxlength="255">
                            <button class="btn btn-outline-secondary" type="submit">Refuser</button>
                        </form>
                    </div>

                    <form method="POST" action="{{ route('oryven.admin.joueurs.licence', $j['uuid']) }}">
                        @csrf
                        <div class="row g-2">
                            <div class="col-md-6">
                                <label class="form-label">Statut</label>
                                <select name="statut" class="form-select">
                                    @foreach(['acceptee' => 'Acceptee', 'en_attente' => 'En attente', 'refusee' => 'Refusee'] as $v => $n)
                                        <option value="{{ $v }}" @selected(($lic['statut'] ?? 'en_attente') === $v)>{{ $n }}</option>
                                    @endforeach
                                </select>
                            </div>
                            <div class="col-md-6">
                                <label class="form-label">Nom de la licence</label>
                                <input type="text" name="licence" class="form-control" maxlength="64" value="{{ $lic['licence'] ?? 'Standard' }}">
                            </div>
                            <div class="col-md-6">
                                <label class="form-label">Expire le (vide = illimitee)</label>
                                <input type="date" name="date_expiration" class="form-control" value="{{ substr((string) ($lic['date_expiration'] ?? ''), 0, 10) }}">
                            </div>
                            <div class="col-md-6">
                                <label class="form-label">Motif de refus</label>
                                <input type="text" name="motif_refus" class="form-control" maxlength="255" value="{{ $lic['motif_refus'] ?? '' }}">
                            </div>
                            <div class="col-12">
                                <div class="form-check form-switch">
                                    <input class="form-check-input" type="checkbox" role="switch" id="actif" name="actif" value="1" @checked((int) ($lic['actif'] ?? 0) === 1)>
                                    <label class="form-check-label" for="actif">Active</label>
                                </div>
                                <div class="form-check form-switch">
                                    <input class="form-check-input" type="checkbox" role="switch" id="admin" name="admin" value="1" @checked((int) ($lic['admin'] ?? 0) === 1)>
                                    <label class="form-check-label" for="admin">Administrateur (mode hors-ligne du launcher, diagnostic)</label>
                                </div>
                            </div>
                        </div>
                        <button class="btn btn-primary mt-3" type="submit"><i class="bi bi-save"></i> Enregistrer la licence</button>
                    </form>
                    <p class="small text-muted mt-2 mb-0">
                        Une licence ne vaut que si elle est <em>acceptee</em>, <em>active</em> et non expiree.
                        Derniere connexion autorisee : {{ $date($lic['derniere_connexion'] ?? null) }}.
                    </p>
                </div>
            </div>
        </div>

        {{-- Bannissement --}}
        <div class="col-lg-6">
            <div class="card shadow mb-4 @if((int) $j['banni'] === 1) border-danger @endif">
                <div class="card-header"><h3 class="h6 mb-0"><i class="bi bi-slash-circle"></i> Bannissement du compte Microsoft</h3></div>
                <div class="card-body">
                    @if((int) $j['banni'] === 1)
                        <p class="text-danger mb-2">Banni le {{ $date($j['banni_le']) }} : {{ $j['motif_ban'] }}</p>
                        <form method="POST" action="{{ route('oryven.admin.joueurs.debannir', $j['uuid']) }}" class="d-flex gap-2">
                            @csrf
                            <input type="text" name="motif" class="form-control" placeholder="Pourquoi lever le bannissement" maxlength="255">
                            <button class="btn btn-warning" type="submit">Debannir</button>
                        </form>
                    @else
                        <p class="small text-muted">Le launcher refusera de lancer le jeu sur ce compte, meme avec une licence active. Le motif est montre au joueur.</p>
                        <form method="POST" action="{{ route('oryven.admin.joueurs.bannir', $j['uuid']) }}" class="d-flex gap-2"
                              onsubmit="return confirm('Bannir ce compte du launcher ?')">
                            @csrf
                            <input type="text" name="motif" class="form-control" placeholder="Motif (obligatoire)" maxlength="255" required>
                            <button class="btn btn-danger" type="submit"><i class="bi bi-slash-circle"></i> Bannir</button>
                        </form>
                    @endif
                </div>
            </div>

            {{-- Ory Coins --}}
            <div class="card shadow mb-4">
                <div class="card-header"><h3 class="h6 mb-0"><i class="bi bi-coin"></i> Ory Coins</h3></div>
                <div class="card-body">
                    <p class="mb-2">
                        Solde : <strong>{{ number_format((int) ($w['coins'] ?? 0), 0, '.', ',') }}</strong> OC
                        <span class="small text-muted">&middot; temps de jeu credite : {{ intdiv((int) ($w['playtime_ms'] ?? 0), 3600000) }} h</span>
                    </p>
                    <form method="POST" action="{{ route('oryven.admin.joueurs.coins', $j['uuid']) }}" class="row g-2">
                        @csrf
                        <div class="col-sm-3">
                            <select name="sens" class="form-select">
                                <option value="ajouter">Ajouter</option>
                                <option value="retirer">Retirer</option>
                            </select>
                        </div>
                        <div class="col-sm-3">
                            <input type="number" name="montant" class="form-control" min="1" max="100000000" placeholder="Montant" required>
                        </div>
                        <div class="col-sm-4">
                            <input type="text" name="motif" class="form-control" placeholder="Motif (obligatoire)" maxlength="200" required>
                        </div>
                        <div class="col-sm-2">
                            <button class="btn btn-primary w-100" type="submit">OK</button>
                        </div>
                    </form>
                </div>
            </div>

            {{-- DGFO --}}
            <div class="card shadow mb-4">
                <div class="card-header"><h3 class="h6 mb-0"><i class="bi bi-bank"></i> DGFO : permissions</h3></div>
                <div class="card-body">
                    <p class="small text-muted">Ouvre la section DGFO du launcher a ce joueur. Aucune case cochee : la section n'existe pas pour lui. Chaque permission est verifiee par le serveur a chaque demande.</p>
                    <form method="POST" action="{{ route('oryven.admin.joueurs.dgfo', $j['uuid']) }}">
                        @csrf
                        @foreach([
                            'DGFO_VIEW' => 'Consulter les joueurs, comptes et operations (ajoutee d\'office avec les autres)',
                            'DGFO_TRANSACTIONS' => 'Detail des virements, achats et abonnements',
                            'DGFO_FREEZE' => 'Geler et degeler un compte',
                            'DGFO_WITHDRAW' => 'Retirer des Ory Coins',
                            'DGFO_COSMETICS' => 'Consulter et retirer des cosmetiques',
                            'DGFO_INVEST' => 'Detail des investissements et des actifs',
                            'DGFO_ADMIN' => 'Toutes les permissions, et le journal de tous les agents',
                        ] as $perm => $role)
                            <div class="form-check">
                                <input class="form-check-input" type="checkbox" id="{{ $perm }}" name="permissions[]" value="{{ $perm }}" @checked(in_array($perm, $f['dgfo'], true))>
                                <label class="form-check-label" for="{{ $perm }}"><code>{{ $perm }}</code> <span class="small text-muted">{{ $role }}</span></label>
                            </div>
                        @endforeach
                        <div class="d-flex gap-2 mt-3">
                            <input type="text" name="motif" class="form-control" placeholder="Note (facultatif)" maxlength="200">
                            <button class="btn btn-primary" type="submit">Enregistrer</button>
                        </div>
                    </form>
                </div>
            </div>

            {{-- Gel du compte banque --}}
            <div class="card shadow mb-4 @if(!empty($f['gele'])) border-warning @endif">
                <div class="card-header"><h3 class="h6 mb-0"><i class="bi bi-snow"></i> Compte banque</h3></div>
                <div class="card-body">
                    @if(!empty($f['gele']))
                        <p class="text-warning mb-2">Compte GELE : aucun envoi, reception, epargne ni abonnement n'est accepte.</p>
                        <form method="POST" action="{{ route('oryven.admin.joueurs.degeler', $j['uuid']) }}" class="d-flex gap-2">
                            @csrf
                            <input type="text" name="motif" class="form-control" placeholder="Pourquoi degeler" maxlength="255">
                            <button class="btn btn-warning" type="submit">Degeler</button>
                        </form>
                    @else
                        <p class="small text-muted">Gele, le compte ne peut plus bouger d'argent en banque (le launcher continue de se lancer : ce n'est pas un bannissement).</p>
                        <form method="POST" action="{{ route('oryven.admin.joueurs.geler', $j['uuid']) }}" class="d-flex gap-2"
                              onsubmit="return confirm('Geler le compte banque de ce joueur ?')">
                            @csrf
                            <input type="text" name="motif" class="form-control" placeholder="Motif (obligatoire)" maxlength="255" required>
                            <button class="btn btn-outline-warning" type="submit"><i class="bi bi-snow"></i> Geler</button>
                        </form>
                    @endif
                    @if(!empty($f['banque_modules']))
                        <hr>
                        <p class="small mb-1">Modules actifs :</p>
                        <ul class="small mb-0">
                            @foreach($f['banque_modules'] as $mod)
                                <li>{{ $mod['module'] }} &middot; expire le {{ $date(\Azuriom\Plugin\Oryven\Noyau\Regles::iso((int) $mod['expires_at'])) }}</li>
                            @endforeach
                        </ul>
                    @endif
                </div>
            </div>
        </div>
    </div>

    {{-- Cosmetiques --}}
    <div class="card shadow mb-4">
        <div class="card-header"><h3 class="h6 mb-0"><i class="bi bi-stars"></i> Cosmetiques ({{ count($f['cosmetiques']) }})</h3></div>
        <div class="card-body">
            <form method="POST" action="{{ route('oryven.admin.joueurs.cosmetiques.donner', $j['uuid']) }}" class="row g-2 mb-3">
                @csrf
                <div class="col-md-6">
                    <select name="cosmetic_id" class="form-select" required>
                        <option value="">Choisir un cosmetique a donner...</option>
                        @foreach($catalogue as $p)
                            @if(! in_array($p['id'], $possedes, true))
                                <option value="{{ $p['id'] }}">{{ $p['slot'] }} &middot; {{ $p['name'] }} ({{ $p['price'] }} OC)</option>
                            @endif
                        @endforeach
                    </select>
                </div>
                <div class="col-md-4">
                    <input type="text" name="motif" class="form-control" placeholder="Motif" maxlength="255">
                </div>
                <div class="col-md-2">
                    <button class="btn btn-success w-100" type="submit"><i class="bi bi-gift"></i> Donner</button>
                </div>
            </form>

            @if($f['cosmetiques'])
                <table class="table table-sm align-middle">
                    <thead><tr><th>Piece</th><th>Emplacement</th><th>Origine</th><th>Depuis</th><th></th></tr></thead>
                    <tbody>
                    @foreach($f['cosmetiques'] as $c)
                        <tr>
                            <td>{{ $c['nom'] }} <span class="small text-muted font-monospace">{{ $c['cosmetic_id'] }}</span></td>
                            <td>{{ $c['emplacement'] }}</td>
                            <td>{{ $c['origine'] }}</td>
                            <td>{{ $date($c['acquis_le']) }}</td>
                            <td class="text-end">
                                <form method="POST" action="{{ route('oryven.admin.joueurs.cosmetiques.retirer', $j['uuid']) }}"
                                      onsubmit="return confirm('Retirer ce cosmetique ?')">
                                    @csrf
                                    <input type="hidden" name="cosmetic_id" value="{{ $c['cosmetic_id'] }}">
                                    <button class="btn btn-sm btn-outline-danger" type="submit"><i class="bi bi-x-lg"></i> Retirer</button>
                                </form>
                            </td>
                        </tr>
                    @endforeach
                    </tbody>
                </table>
            @else
                <p class="text-muted mb-0">Aucun cosmetique.</p>
            @endif
        </div>
    </div>

    {{-- Demandes RGPD : acces, puis effacement --}}
    <div class="card shadow mb-4 border-danger">
        <div class="card-header"><h3 class="h6 mb-0 text-danger"><i class="bi bi-shield-lock"></i> Demandes RGPD</h3></div>
        <div class="card-body">
            <form method="POST" action="{{ route('oryven.admin.joueurs.exporter', $j['uuid']) }}" class="mb-3">
                @csrf
                <button class="btn btn-outline-primary" type="submit"><i class="bi bi-download"></i> Exporter toutes ses donnees (JSON)</button>
                <span class="small text-muted ms-2">Pour une demande d'acces ou de portabilite : envoie ce fichier au joueur.</span>
            </form>
            <hr>
            <p class="small text-muted">
                Efface la licence, les Ory Coins et leur historique, les cosmetiques, les amis, les lancements et la presence.
                Irreversible. Verifie d'abord que la demande vient bien du titulaire du compte.
                @if((int) $j['banni'] === 1)
                    <br><strong>Ce joueur est banni :</strong> son UUID, le motif et la date du ban seront conserves, pour qu'il ne puisse pas revenir en demandant l'effacement.
                @endif
            </p>
            <form method="POST" action="{{ route('oryven.admin.joueurs.effacer', $j['uuid']) }}" class="d-flex gap-2"
                  onsubmit="return confirm('Effacer DEFINITIVEMENT toutes les donnees de ce joueur ? Cette action est irreversible.')">
                @csrf
                <input type="text" name="motif" class="form-control" placeholder="Ex. : demande par e-mail du 06/12/2026" maxlength="255">
                <button class="btn btn-danger text-nowrap" type="submit"><i class="bi bi-trash"></i> Tout effacer</button>
            </form>
        </div>
    </div>

    <div class="row">
        <div class="col-lg-6">
            <div class="card shadow mb-4">
                <div class="card-header"><h3 class="h6 mb-0">Mouvements d'Ory Coins</h3></div>
                <div class="card-body p-0">
                    <table class="table table-sm mb-0">
                        <tbody>
                        @forelse($f['transactions'] as $t)
                            <tr>
                                <td class="small">{{ $date($t['cree_le']) }}</td>
                                <td class="text-end {{ (int) $t['montant'] >= 0 ? 'text-success' : 'text-danger' }}">{{ sprintf('%+d', (int) $t['montant']) }}</td>
                                <td class="small">{{ $t['description'] }}</td>
                                <td class="small text-muted">{{ $t['auteur'] }}</td>
                            </tr>
                        @empty
                            <tr><td class="text-muted p-3">Aucun mouvement.</td></tr>
                        @endforelse
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
        <div class="col-lg-6">
            <div class="card shadow mb-4">
                <div class="card-header"><h3 class="h6 mb-0">Lancements du launcher</h3></div>
                <div class="card-body p-0">
                    <table class="table table-sm mb-0">
                        <tbody>
                        @forelse($f['connexions'] as $c)
                            <tr>
                                <td class="small">{{ $date($c['horodatage']) }}</td>
                                <td>{{ $c['resultat'] === 'autorise' ? 'autorise' : 'refuse' }}</td>
                                <td class="small text-muted">{{ $c['licence_au_moment'] }}</td>
                            </tr>
                        @empty
                            <tr><td class="text-muted p-3">Aucun lancement.</td></tr>
                        @endforelse
                        </tbody>
                    </table>
                </div>
            </div>
            <div class="card shadow mb-4">
                <div class="card-header"><h3 class="h6 mb-0">Actions d'administration</h3></div>
                <div class="card-body p-0">
                    <table class="table table-sm mb-0">
                        <tbody>
                        @forelse($f['actions'] as $a)
                            <tr>
                                <td class="small">{{ $date($a['cree_le']) }}</td>
                                <td class="small">{{ $a['admin'] }}</td>
                                <td class="small">{{ $a['detail'] }}@if($a['motif']) &middot; <em>{{ $a['motif'] }}</em>@endif</td>
                            </tr>
                        @empty
                            <tr><td class="text-muted p-3">Aucune action.</td></tr>
                        @endforelse
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    </div>
@endsection
