# Ces deux outils ne sont plus utilises

`check-mods.py` et `make-api-stubs.py` viennent de l'arbre 1.8.9, ou ils
rendent un vrai service : ils compilent les sources contre des **declarations
d'API reconstituees**, ce qui donne un controle rapide sans telecharger
Minecraft ni ses mappings.

Ici, ils sont **perimes et ne passent pas**. Lances tels quels, ils signalent
cent trente-neuf erreurs sur du code qui compile parfaitement.

## Pourquoi ils ne sont pas maintenus

Parce qu'ils seraient une **seconde source de verite**.

L'arbre 1.21 se construit contre les vrais mappings Yarn, par Gradle et Loom.
C'est cette construction qui fait autorite : elle voit exactement ce que le
jeu verra. Maintenir en parallele un jeu de stubs voudrait dire redeclarer a
la main chaque classe employee — `ModelPartBuilder`, `TexturedModelData`,
`RenderLayers`, `OrderedRenderCommandQueue`, `KeyInput`... — et recommencer a
chaque version de Minecraft.

Ce double travail ne donnerait aucun signal supplementaire, et il finirait par
en donner un FAUX : le jour ou un stub diverge de la vraie signature, le
controle refuserait du code correct ou accepterait du code casse. C'est
exactement le defaut que ce depot passe son temps a supprimer ailleurs.

## Ce qui les remplace

| Ce qu'on veut savoir | Ce qui le verifie |
|---|---|
| Le code compile-t-il ? | `cd mods-source-1.21 && ./gradlew build` (mappings reels) |
| Les mixins visent-ils des methodes qui existent ? | `tests/mixins-1-21.test.js` — interroge le jar MAPPE par javap, noms **et** types |
| Le jar livre est-il celui de la source ? | `tests/mods-jar-1-21.test.js` — compare classe par classe |
| Les mixins declares sont-ils livres ? | `tests/mods-jar-1-21.test.js` |

Les deux tests tournent dans `npm test`. Le build Gradle, lui, demande le JDK
et le telechargement de Minecraft : il reste manuel, comme pour la 1.8.9.

## Faut-il les supprimer ?

Probablement. Ils sont conserves pour l'instant parce qu'ils documentent une
approche qui MARCHE sur la 1.8.9, et qu'un lecteur qui compare les deux arbres
se demanderait sinon pourquoi l'un a des stubs et l'autre non. La reponse est
ci-dessus.
