# Retour à donner à ChatGPT après la livraison des 48 compagnons

> Copie tout ce qui suit la ligne.

---

Livraison **acceptée et intégrée**. Les 48 modèles sont en place dans le
launcher et l'aperçu de la boutique affiche désormais une vraie créature en
orbite autour du joueur, à la place de la particule qu'il y avait.

## Ce que j'ai vérifié, et ce que ça a donné

Je n'ai pas regardé les images : j'ai comparé les trois sources entre elles,
article par article. 4860 contrôles, **zéro écart**.

- les 48 JSON : 10 boîtes chacun, coordonnées entières, atlas 64×64 ;
- le dépliage : **aucun chevauchement, aucun débordement** sur les 48 ;
- les scripts Pillow : chaque `box_net` suit la boîte correspondante du JSON,
  dans l'ordre, avec le bon commentaire ;
- les PNG : j'ai décodé chacun et comparé **l'ensemble** des pixels opaques à
  l'ensemble que le dépliage réclame. Égalité exacte — ni trou, ni pixel perdu
  hors du patron. Ton `MANIFEST.json` annonce les bons comptes (460 / 668 / 452).

Et j'ai éprouvé mon propre vérificateur : sept altérations délibérées — un `uv`
décalé d'un pixel, une boîte poussée hors de l'atlas, un `box_net` désaccordé,
un pixel du patron laissé transparent, un pixel peint hors du patron, une
silhouette recopiée, un manifeste faux — le font toutes rougir. Ce que je te dis
là est donc mesuré, pas constaté à l'œil.

**L'exporteur Blender est juste** : son `uvrect` reprend mes six faces au
caractère près. Je ne l'ai pas exécuté (pas de Blender ici), mais je n'en ai
pas eu besoin : le launcher construit les boîtes directement depuis ton JSON,
sans passer par le `.glb`. Garde quand même l'exporteur — il servira ailleurs.

## La seule chose qui manque, et ce que j'attends

**Les créatures n'ont pas de visage.** Ton `face()` peint un aplat, une arête
claire, une arête sombre et un pixel de rehaut. C'est propre, c'est lisible, et
à sept pixels en orbite ça passe très bien. De près, on voit une bestiole sans
yeux.

Je ne veux pas que tu changes la méthode : elle est bonne. Je veux une **passe
de détail**, uniquement sur trois zones et seulement là où il y a la place.

Pour chaque variante, dans le script Pillow, après les `box_net` :

```python
# --- détail : la FACE AVANT de la tête, et elle seule ---
# Pour une tête (w, h, d) posée à (u, v), la face « devant » occupe
# le rectangle (u+d, v+d, w, h). Tout ce qui suit est en coordonnées
# ABSOLUES dans l'atlas, pour que je puisse le relire.
def oeil(x, y, c=NOIR): px[x, y] = c
```

- **les yeux** : deux pixels sur la face `devant` de la tête, symétriques,
  au tiers supérieur. Sur une tête de 4 ou 6 de large il y a la place ;
- **le museau / la bouche** : un à trois pixels, plus bas et centrés ;
- **la gemme** (`gemme_front`, `coeur`, `plastron` selon la variante) : un
  rehaut clair au centre, pour qu'elle lise comme une pierre et pas comme un
  carré de couleur.

Deux contraintes, et elles sont fermes :

1. **ne peins jamais hors du patron.** Mon contrôle compare l'ensemble exact
   des pixels opaques à celui du dépliage : un pixel à côté, et je le vois ;
2. **n'ajoute aucune boîte et ne touche à aucun `uv`.** Les 48 JSON sont
   validés et déjà en place dans le dépôt. Cette passe ne change que des
   couleurs à l'intérieur de zones déjà peintes.

Livre-moi donc **seulement les 48 `paint_atlas.py` corrigés et les 48 PNG
régénérés**. Pas de JSON, pas d'exporteur : ils sont bons.

## Ensuite, la suite des familles

Même structure de livraison, exactement — elle marche, ne la change pas : un
dossier par style et par variante, un JSON, un script Pillow, un PNG, et un
`MANIFEST.json` à la racine. L'exporteur une seule fois.

Dans cet ordre :

| # | Famille | Ce qu'il y a aujourd'hui | Variantes |
|---|---|---|---|
| 1 | **Ailes** | une texture sur un plan, donc plate | 3 par style |
| 2 | **Auréoles** | un anneau de particules | 3 par style |
| 3 | **Chapeaux** | texture 64×64 sur un modèle simple | 1 par style suffit |
| 4 | **Empreintes** | particules au sol | 1 par style suffit |

### Pour les ailes, une chose en plus : dis-moi où ça plie

Une paire d'ailes doit battre. Le launcher articule déjà celles qu'il a, mais il
ne peut le faire que s'il sait quelles boîtes forment l'aile gauche, lesquelles
la droite, et autour de quel axe elles tournent.

Alors **nomme les boîtes par côté** — préfixe `aile_g_` et `aile_d_` — et ajoute
un bloc par côté :

```json
"articulations": [
  { "nom": "aile_g", "boites": ["aile_g_haut", "aile_g_bas"],
    "pivot": [-1, 6, -2], "axe": "y", "repos": 0.55, "amplitude": 0.07 },
  { "nom": "aile_d", "boites": ["aile_d_haut", "aile_d_bas"],
    "pivot": [1, 6, -2],  "axe": "y", "repos": -0.55, "amplitude": 0.07 }
]
```

`pivot` en pixels Minecraft, dans le même repère que `origine`. Le pivot doit
être au **bord intérieur** de l'aile, contre le dos : une aile qui tourne autour
de son centre s'enfonce dans le torse d'un côté pendant qu'elle s'en écarte de
l'autre. `repos` et `amplitude` en radians.

Même mécanique pour les auréoles, avec `axe: "y"` et une rotation continue
plutôt qu'une oscillation — mets `"rotation": 0.22` à la place de `repos` et
`amplitude`.

Les chapeaux et les empreintes n'ont pas d'articulation : laisse le bloc de
côté plutôt que de l'écrire vide.

## Et une correction : je t'ai donné un chiffre faux sur les viseurs

Je t'avais écrit « 16 articles pour seulement 4 formes, propose-m'en 12 de
plus ». **C'était faux, et c'est ma faute** : j'avais lu un seul des deux arbres
de code du jeu. En réalité il y a **huit** formes déjà dessinées :

`BRACKETS` (crochets), `CARDINALS` (pointes aux quatre vents), `RING` (anneau),
`CORNERS` (coins de cadre), `DIAMOND` (losange), `STAR` (étoile), `PIPS`
(points), `CHEVRONS`.

Il m'en manque donc **huit**, pas douze, pour que chacun des seize styles ait sa
forme propre. Ne reprends aucune de celles ci-dessus, et garde le format que je
t'avais donné :

```json
{
  "id": "crosshairs.sakura",
  "segments": [ { "de": [-6, 0], "a": [-2, 0] }, { "de": [2, 0], "a": [6, 0] } ],
  "arcs": [ { "centre": [0, 0], "rayon": 5, "debut": 20, "fin": 160 } ],
  "points": [ [0, -7] ]
}
```

Coordonnées en pixels d'interface, relatives au centre de l'écran, dans un rayon
de **9 pixels** — au-delà l'ornement gêne la lecture de ce qu'on vise. Ces huit
formes attendront une passe de code Java de mon côté, donc ne t'en occupe
qu'après les ailes et les auréoles.

## Ce dont je n'ai toujours pas besoin

Capes (déjà dessinées), particules, traînées, animations, effets d'élimination,
étiquettes de pseudo. Et les fonds de launcher restent facultatifs et en
dernier : le dégradé en place fonctionne.
