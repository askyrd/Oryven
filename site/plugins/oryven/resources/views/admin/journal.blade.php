@extends('admin.layouts.admin')

@section('title', 'Journal des actions')

@section('content')
    <div class="card shadow mb-4">
        <div class="card-body p-0">
            <table class="table table-sm mb-0 align-middle">
                <thead class="table-dark"><tr><th>Date</th><th>Administrateur</th><th>Joueur</th><th>Action</th><th>Detail</th><th>Motif</th></tr></thead>
                <tbody>
                @forelse($actions as $a)
                    <tr>
                        <td class="small text-nowrap">{{ str_replace(['T', 'Z'], [' ', ''], (string) $a['cree_le']) }}</td>
                        <td>{{ $a['admin'] }}</td>
                        <td>
                            @if($a['cible_uuid'])
                                <a href="{{ route('oryven.admin.joueurs.show', $a['cible_uuid']) }}">{{ $a['cible_pseudo'] ?: $a['cible_uuid'] }}</a>
                            @else
                                -
                            @endif
                        </td>
                        <td><span class="badge bg-secondary">{{ $a['action'] }}</span></td>
                        <td class="small">{{ $a['detail'] }}</td>
                        <td class="small"><em>{{ $a['motif'] }}</em></td>
                    </tr>
                @empty
                    <tr><td colspan="6" class="text-center text-muted py-4">Aucune action pour l'instant.</td></tr>
                @endforelse
                </tbody>
            </table>
        </div>
    </div>
@endsection
