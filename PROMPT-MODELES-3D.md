# Prompt à donner à ChatGPT

> **Ce fichier est l'énoncé tel qu'il a été envoyé.** Deux choses y sont
> fausses, corrigées depuis dans `PROMPT-RETOUR-1.md` et `PROMPT-RETOUR-2.md` —
> on ne les réécrit pas ici, parce que les réponses reçues répondent à ce
> texte-là :
>
> - la convention `uv` était trop vague (précisée dans le retour 1) ;
> - « 4 formes de viseur, propose-m'en 12 » : il y en a **huit** dans l'arbre
>   1.8.9, donc il en manque **huit** (corrigé dans le retour 2).

> Copie tout ce qui suit la ligne, d'un bloc, dans ChatGPT.
> Les contraintes de format ne sont pas décoratives : un modèle qui ne les
> respecte pas ne peut pas être chargé, ni par le launcher ni par le mod.

---

Tu m'aides à produire les cosmétiques d'un launcher Minecraft nommé **EverGreen
Client**. Il y a deux cibles de rendu, et elles n'acceptent pas le même format :

1. **L'aperçu dans la boutique du launcher** — three.js 0.185, dans Electron.
   Il peut charger du `.glb` (GLTFLoader) et il construit déjà ses personnages
   en `BoxGeometry` empilées, à l'échelle du pixel Minecraft.
2. **Le jeu lui-même** — mods Fabric 1.21.11 et LegacyFabric 1.8.9, en Java.
   Minecraft **ne charge pas de glTF**. Les modèles y sont construits en code,
   à partir de boîtes (`ModelPart`), texturées par un atlas PNG.

**Conséquence, et c'est la contrainte la plus importante :** le seul format
utilisable des **deux** côtés est un **modèle voxel décrit comme une liste de
boîtes**. Pas un maillage dense, pas de sculpt, pas de triangles libres.

## Ce que je te demande de produire, pour chaque article

### A. Une spécification voxel, en JSON

```json
{
  "id": "pets.emerald",
  "nom": "Compagnon Émeraude",
  "echelle_pixel": 0.0625,
  "atlas": { "largeur": 64, "hauteur": 64 },
  "boites": [
    { "nom": "corps", "origine": [-3, 0, -2], "taille": [6, 5, 4], "uv": [0, 0] },
    { "nom": "tete",  "origine": [-2, 5, -2], "taille": [4, 4, 4], "uv": [0, 16] }
  ],
  "animation": { "type": "orbite", "rayon": 0.85, "vitesse": 0.16, "oscillation": 0.12 }
}
```

Règles : `origine` et `taille` en **pixels Minecraft entiers** (1 pixel =
1/16 de bloc). Pas plus de **12 boîtes** par article — au-delà, le rendu coûte
trop cher quand vingt joueurs sont à l'écran. `uv` est le coin haut-gauche de
la zone dans l'atlas.

### B. Le script Blender qui construit et exporte le modèle

Du Python `bpy` qui lit le JSON ci-dessus, crée les boîtes, applique les UV, et
exporte **`.glb`** — c'est ce fichier que l'aperçu de la boutique chargera. Un
seul script générique qui traite tous les JSON, pas un script par article.

### C. La texture, en PNG

Un atlas **64×64** (ou 64×32 si cela suffit), en **pixel art net**, sans
anti-aliasing, sans dégradé flou — le jeu l'affiche au plus proche voisin, donc
tout flou devient de la bouillie. Fond transparent.

### D. Des images de présentation

Pour que je voie tout de suite à quoi ça ressemble : une image de concept par
famille, le personnage portant l'article, vue de trois-quarts. Celles-ci n'ont
pas de contrainte technique — elles me servent à juger avant de coder.

## Les articles

Il y a **16 styles**, et chaque famille les décline tous les seize :

`emerald` (Émeraude), `forest` (Forêt), `fire` (Feu), `ice` (Glace), `dragon`
(Dragon), `galaxy` (Galaxie), `crystal` (Cristal), `shadow` (Ombre), `rainbow`
(Arc-en-ciel), `lightning` (Foudre), `neon` (Néon), `nature` (Nature), `sakura`
(Sakura), `mystic` (Mystique), `cyber` (Cyber), `ocean` (Océan)

### Par ordre d'utilité pour moi

| # | Famille | Ce qu'il y a aujourd'hui | Ce que j'attends |
|---|---|---|---|
| 1 | **Compagnons** | une seule particule en orbite | une vraie petite créature qui tourne autour du joueur, 16 styles, **plusieurs variantes par style** |
| 2 | **Ailes** | une texture posée sur un plan, donc plate | une géométrie à volume, deux ailes articulées, 16 styles |
| 3 | **Auréoles** | un anneau de particules | un anneau en relief, avec ornements, 16 styles |
| 4 | **Chapeaux** | texture 64×64 sur un modèle simple | des coiffes plus riches, 16 styles |
| 5 | **Empreintes** | particules au sol | une décalcomanie posée au sol, 16 styles |

Pour les compagnons, les ailes et les auréoles, donne-moi **trois variantes par
style** si tu peux : j'en choisirai une et je garderai les autres pour des
sorties ultérieures.

### Les fonds de launcher : facultatif, et en dernier

Ils **fonctionnent déjà** — le launcher pose un dégradé construit depuis les
deux couleurs du style. Ce ne sont donc pas un manque, et je ne veux pas que tu
commences par là.

Si tu as du temps après le reste : seize **images d'arrière-plan**, PNG
**1920×1200**, sombres et peu contrastées au centre, parce que de l'interface
se superpose dessus et doit rester lisible. Elles remplaceraient les dégradés.

### Ce dont je n'ai PAS besoin

Ces familles sont déjà rendues et me satisfont — ne perds pas de temps dessus :

- les **capes** (100 articles, textures 64×32 déjà dessinées) ;
- les **particules**, **traînées**, **animations** et **effets d'élimination**
  (particules natives du jeu, quinze types distincts, déjà différenciés) ;
- les **étiquettes de pseudo** (une couleur, rien à modéliser) ;
- les **viseurs** (dessin vectoriel en jeu — voir plus bas, mais pas de 3D) ;
- les **fonds de launcher** (dégradés déjà appliqués — facultatif, voir plus haut).

### Un cas particulier : les viseurs

Je n'ai pas besoin de 3D, mais j'ai un problème : **16 articles pour seulement
4 formes** (crochets, cardinaux, anneau, coins). Quatre articles sur cinq ne
diffèrent que par la couleur. Propose-moi **12 formes de viseur
supplémentaires**, chacune décrite comme une liste de segments et d'arcs en
coordonnées relatives au centre, pour que je les dessine en code :

```json
{
  "id": "crosshairs.sakura",
  "segments": [ { "de": [-6, 0], "a": [-2, 0] }, { "de": [2, 0], "a": [6, 0] } ],
  "arcs": [ { "centre": [0, 0], "rayon": 5, "debut": 20, "fin": 160 } ],
  "points": [ [0, -7] ]
}
```

## Comment je veux que tu procèdes

Ne produis pas tout d'un coup. **Commence par un seul article complet** —
`pets.emerald` — avec ses quatre livrables (JSON, script Blender, PNG, image de
présentation). Je te dis si le format convient, et seulement ensuite tu déroules
le reste. Un lot de 300 fichiers au mauvais format ne me sert à rien.

Pour chaque livraison ensuite : une famille à la fois, les 16 styles d'un coup.
