@php
    $etiquettes = [
        'active' => ['success', 'Licence active'],
        'pending' => ['warning', 'En attente'],
        'refused' => ['secondary', 'Refusee'],
        'expired' => ['secondary', 'Expiree'],
        'banned' => ['danger', 'Banni'],
    ];
    [$couleur, $texte] = $etiquettes[$etat] ?? ['light', $etat];
@endphp
<span class="badge bg-{{ $couleur }}">{{ $texte }}</span>
