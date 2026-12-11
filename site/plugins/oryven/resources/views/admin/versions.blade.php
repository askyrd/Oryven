@extends('admin.layouts.admin')

@section('title', 'Versions du launcher')

@section('content')
    <div class="row">
        <div class="col-lg-6">
            <div class="card shadow mb-4">
                <div class="card-header"><h3 class="h6 mb-0"><i class="bi bi-broadcast"></i> Publication du launcher</h3></div>
                <div class="card-body">
                    @if($publie)
                        <p class="mb-2"><span class="badge bg-success">Publie</span> Tout le monde peut telecharger le launcher depuis
                            <a href="{{ $pagePublique }}" target="_blank" rel="noopener">{{ $pagePublique }}</a>.</p>
                    @else
                        <p class="mb-2"><span class="badge bg-secondary">Non publie</span> La page publique est fermee :
                            seuls les liens d'invitation valides permettent de telecharger.</p>
                    @endif
                    <form method="POST" action="{{ route('oryven.admin.versions.publication') }}"
                          onsubmit="return confirm('{{ $publie ? 'Retirer la publication ? Plus personne ne pourra telecharger sans invitation.' : 'Publier le launcher ? Tout le monde pourra le telecharger.' }}')">
                        @csrf
                        <input type="hidden" name="publie" value="{{ $publie ? '0' : '1' }}">
                        @if($publie)
                            <button class="btn btn-outline-danger" type="submit"><i class="bi bi-eye-slash"></i> Enlever la publication</button>
                        @else
                            <button class="btn btn-success" type="submit"><i class="bi bi-broadcast"></i> Publier le launcher</button>
                        @endif
                    </form>
                    <p class="small text-muted mt-3 mb-0">Dans tous les cas, un joueur ne peut jouer qu'une fois sa licence accordee.</p>
                </div>
            </div>

            <div class="card shadow mb-4">
                <div class="card-header"><h3 class="h6 mb-0"><i class="bi bi-github"></i> Depot prive des releases</h3></div>
                <div class="card-body">
                    <p class="small text-muted">
                        Le site demande a GitHub un lien signe de quelques minutes : le fichier ne passe pas par l'hebergement.
                        Il faut un jeton <em>fine-grained</em> limite a ce depot, permission <code>Contents : Read-only</code>.
                    </p>
                    <p class="mb-2">Jeton : {!! $jetonPose ? '<span class="text-success">pose</span>' : '<span class="text-danger">aucun &mdash; le telechargement echouera</span>' !!}</p>
                    <form method="POST" action="{{ route('oryven.admin.versions.github') }}" class="row g-2" autocomplete="off">
                        @csrf
                        <div class="col-12">
                            <label class="form-label">Depot</label>
                            <input type="text" name="depot" class="form-control" value="{{ $depot }}" required>
                        </div>
                        <div class="col-12">
                            <label class="form-label">Nouveau jeton (laisser vide pour garder l'actuel)</label>
                            <input type="password" name="jeton" class="form-control" placeholder="github_pat_..." autocomplete="new-password">
                        </div>
                        <div class="col-12">
                            <button class="btn btn-primary" type="submit"><i class="bi bi-save"></i> Enregistrer</button>
                        </div>
                    </form>
                </div>
            </div>
        </div>

        <div class="col-lg-6">
            <div class="card shadow mb-4">
                <div class="card-header"><h3 class="h6 mb-0"><i class="bi bi-envelope-paper"></i> Liens d'invitation</h3></div>
                <div class="card-body">
                    @if($nouvelleInvitation)
                        <div class="alert alert-warning">
                            <p class="mb-1"><strong>Lien cree, affiche une seule fois :</strong></p>
                            <code class="user-select-all text-break">{{ $nouvelleInvitation }}</code>
                            <p class="small mb-0 mt-1">Envoie-le a la personne invitee. Il marche meme si le launcher n'est pas publie.</p>
                        </div>
                    @endif
                    <form method="POST" action="{{ route('oryven.admin.versions.invitations.creer') }}" class="row g-2">
                        @csrf
                        <div class="col-md-5">
                            <label class="form-label">Pour qui</label>
                            <input type="text" name="note" class="form-control" maxlength="64" placeholder="ex. mon pote" value="{{ old('note') }}">
                        </div>
                        <div class="col-md-3">
                            <label class="form-label">Telechargements</label>
                            <input type="number" name="max" class="form-control" min="1" max="20" value="{{ old('max', 1) }}">
                        </div>
                        <div class="col-md-4">
                            <label class="form-label">Valable</label>
                            <select name="heures" class="form-select">
                                <option value="24">24 heures</option>
                                <option value="48" selected>48 heures</option>
                                <option value="168">7 jours</option>
                                <option value="720">30 jours</option>
                            </select>
                        </div>
                        <div class="col-12">
                            <button class="btn btn-primary" type="submit"><i class="bi bi-link-45deg"></i> Creer un lien d'invitation</button>
                        </div>
                    </form>

                    <table class="table table-sm align-middle mt-3 mb-2">
                        <thead><tr><th>Pour</th><th>Utilise</th><th>Expire</th><th>Etat</th><th></th></tr></thead>
                        <tbody>
                        @forelse($invitations as $i)
                            <tr>
                                <td>{{ $i['note'] !== '' ? $i['note'] : '#'.$i['id'] }}</td>
                                <td>{{ $i['utilisations'] }} / {{ $i['max_utilisations'] }}</td>
                                <td class="small">{{ gmdate('d/m H:i', intdiv((int) $i['expire_ms'], 1000)) }} UTC</td>
                                <td>
                                    @if($i['etat'] === 'active')<span class="badge bg-success">active</span>
                                    @elseif($i['etat'] === 'utilisee')<span class="badge bg-info">utilisee</span>
                                    @elseif($i['etat'] === 'expiree')<span class="badge bg-secondary">expiree</span>
                                    @else<span class="badge bg-danger">revoquee</span>@endif
                                </td>
                                <td class="text-end">
                                    @if($i['etat'] === 'active')
                                        <form method="POST" action="{{ route('oryven.admin.versions.invitations.revoquer', $i['id']) }}">
                                            @csrf
                                            <button class="btn btn-sm btn-outline-danger" type="submit" title="Revoquer"><i class="bi bi-x-lg"></i></button>
                                        </form>
                                    @endif
                                </td>
                            </tr>
                        @empty
                            <tr><td colspan="5" class="text-center text-muted">Aucune invitation.</td></tr>
                        @endforelse
                        </tbody>
                    </table>
                    <form method="POST" action="{{ route('oryven.admin.versions.invitations.revoquer-tout') }}"
                          onsubmit="return confirm('Revoquer tous les liens encore actifs ?')">
                        @csrf
                        <button class="btn btn-sm btn-outline-danger" type="submit">Revoquer tous les liens</button>
                    </form>
                </div>
            </div>

            <div class="card shadow mb-4">
                <div class="card-header"><h3 class="h6 mb-0"><i class="bi bi-download"></i> Derniers telechargements</h3></div>
                <div class="card-body p-0">
                    <table class="table table-sm mb-0">
                        <thead><tr><th>Quand (UTC)</th><th>Par</th><th>Version</th></tr></thead>
                        <tbody>
                        @forelse($telechargements as $t)
                            <tr>
                                <td class="small">{{ str_replace(['T', 'Z'], [' ', ''], (string) $t['cree_le']) }}</td>
                                <td>{{ $t['source'] === 'public' ? 'page publique' : 'invitation '.($t['note'] ?: '#'.$t['invitation_id']) }}</td>
                                <td>{{ $t['version'] }}</td>
                            </tr>
                        @empty
                            <tr><td colspan="3" class="text-center text-muted py-3">Aucun telechargement.</td></tr>
                        @endforelse
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    </div>

    <div class="card shadow mb-4">
        <div class="card-header"><h3 class="h6 mb-0"><i class="bi bi-cloud-upload"></i> Publier une version</h3></div>
        <div class="card-body">
            <p class="small text-muted">
                La version la plus recente est proposee aux launchers. Une version <em>minimale</em> force la mise a jour
                des launchers plus anciens. Le lien doit pointer vers le fichier de la release GitHub (https uniquement) : le site ne le montre jamais, il en tire un lien signe.
            </p>
            <form method="POST" action="{{ route('oryven.admin.versions.publier') }}" class="row g-2">
                @csrf
                <div class="col-md-2">
                    <label class="form-label">Version</label>
                    <input type="text" name="version" class="form-control" placeholder="1.25.0" value="{{ old('version') }}" required>
                </div>
                <div class="col-md-2">
                    <label class="form-label">Minimale</label>
                    <input type="text" name="minimum" class="form-control" placeholder="(vide)" value="{{ old('minimum') }}">
                </div>
                <div class="col-md-8">
                    <label class="form-label">Lien de telechargement</label>
                    <input type="url" name="url" class="form-control" placeholder="https://..." value="{{ old('url') }}">
                </div>
                <div class="col-12">
                    <label class="form-label">Notes de version</label>
                    <textarea name="notes" class="form-control" rows="3" maxlength="2000">{{ old('notes') }}</textarea>
                </div>
                <div class="col-12">
                    <button class="btn btn-primary" type="submit"><i class="bi bi-cloud-upload"></i> Publier</button>
                </div>
            </form>
        </div>
    </div>

    <div class="card shadow mb-4">
        <div class="card-body p-0">
            <table class="table mb-0 align-middle">
                <thead class="table-dark"><tr><th>Version</th><th>Minimale</th><th>Publiee le</th><th>Lien</th><th>Notes</th><th></th></tr></thead>
                <tbody>
                @forelse($versions as $v)
                    <tr>
                        <td><strong>{{ $v['version'] }}</strong> @if($loop->first)<span class="badge bg-success">actuelle</span>@endif</td>
                        <td>{{ $v['minimum'] ?: '-' }}</td>
                        <td class="small">{{ str_replace(['T', 'Z'], [' ', ''], (string) $v['publie_le']) }}</td>
                        <td class="small text-break">{{ $v['url'] ?: '-' }}</td>
                        <td class="small" style="white-space: pre-line">{{ $v['notes'] }}</td>
                        <td class="text-end">
                            <form method="POST" action="{{ route('oryven.admin.versions.supprimer', $v['id']) }}"
                                  onsubmit="return confirm('Retirer cette version ?')">
                                @csrf
                                <button class="btn btn-sm btn-outline-danger" type="submit"><i class="bi bi-trash"></i></button>
                            </form>
                        </td>
                    </tr>
                @empty
                    <tr><td colspan="6" class="text-center text-muted py-4">Aucune version publiee.</td></tr>
                @endforelse
                </tbody>
            </table>
        </div>
    </div>
@endsection
