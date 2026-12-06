@extends('admin.layouts.admin')

@section('title', 'Versions du launcher')

@section('content')
    <div class="card shadow mb-4">
        <div class="card-header"><h3 class="h6 mb-0"><i class="bi bi-cloud-upload"></i> Publier une version</h3></div>
        <div class="card-body">
            <p class="small text-muted">
                La version la plus recente est proposee aux launchers. Une version <em>minimale</em> force la mise a jour
                des launchers plus anciens. Le lien doit pointer vers le fichier de la release (https uniquement).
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
