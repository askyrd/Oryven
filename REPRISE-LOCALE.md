# Reprise en local — état au 04/11/2026

Tout est poussé sur `master`. Arbre propre, `local == origin`, intégration
continue **verte**, et depuis la reprise en local : suite de tests verte ici
aussi, jars compris.

---

## ✅ C'est fait — rien ne t'attend plus

Le jar 1.21 est reconstruit et installé. `npm test` est **entièrement vert**,
suite complète et jars compris : **4258 assertions**.

Temurin 25.0.5 a été installé le 04/11/2026 (`winget install
EclipseAdoptium.Temurin.25.JDK`), avec ton accord. Le JDK 21 reste en place et
sert toujours la 1.8.9 — **ne le désinstalle pas**.

Les deux arbres se construisent désormais ici :

```bash
# 1.8.9
cd mods-source
export JAVA_HOME="C:/Program Files/Eclipse Adoptium/jdk-21.0.11.10-hotspot"
./gradlew build --offline
cp build/libs/evergreen-mods-1.0.0.jar ../assets/mods/

# 1.21.11
cd mods-source-1.21
export JAVA_HOME="C:/Program Files/Eclipse Adoptium/jdk-25.0.5.8-hotspot"
./gradlew build
cp build/libs/evergreen-mods-mc1.21.11-1.0.0.jar ../assets/mods/

npm run dist     # le joueur lance dist/, pas les sources
```

Après **toute** modification de `mods-source*/`, reconstruire et recopier :
`tests/mods-jar.test.js` et `tests/mods-jar-1-21.test.js` comparent la source
embarquée au disque, précisément pour qu'un jar périmé ne parte jamais en
production.

---

## Le déblocage de la session

**L'arbre 1.21 ne compilait nulle part.** Deux défauts se cachaient l'un
derrière l'autre :

1. son `gradle-wrapper.jar` n'avait jamais été commité — un `.gitignore`
   **imbriqué** (`mods-source-1.21/.gitignore`, ligne 4 : `*.jar`) l'écartait,
   et celui de la racine ne disait rien de tel ;
2. une fois le wrapper là, Gradle a enfin pu parler : `fabric-loom 1.18.2`
   exige un **JDK 25** pour s'exécuter, et le job de CI copiait le JDK 21 de
   la 1.8.9.

Conséquence de ces deux-là : tout le Java écrit dans cet arbre n'était vérifié
qu'au lancement du jeu. C'est la cause racine de **toutes** les divergences
ci-dessous.

Depuis : l'arbre 1.21 compile, la CI le construit, et `settings.gradle`
s'arrête avec un message lisible si le JDK est trop ancien.

---

## Ce qui a été corrigé

### Les mods — apparence

| | 1.8.9 | 1.21.11 |
|---|---|---|
| Passent par l'apparence commune | 31 | **27 → 32** |
| **Texte nu, sans aucun fond** | 0 | **5 → 0** |

`BossBar`, `ItemPhysics`, `Nametag`, `PotionEffects`, `TabEditor` dessinaient
sans fond en 1.21 — invisibles sur la neige, le désert et le ciel — alors que
leurs jumeaux 1.8.9 avaient tous reçu la correction.

Trois écarts de forme comblés : `AutoText` et `Zoom` (libellé sourd + valeur
vive), et surtout **`TabBadge`, qui affichait ses pannes dans la couleur d'un
compteur ordinaire** — on pouvait lire la ligne sans voir qu'elle signalait
une panne. En ambre désormais, comme en 1.8.9.

`HudMod.drawText` est **supprimé** : c'était la voie vers le texte nu, sans
garde sur l'alpha et avec une ombre forcée. Plus aucun appelant dans aucun
arbre. La faute ne compile plus.

### Les mods — tout le HUD était à alpha nul

`HudMod` part de `0xE9F0EB`, les mods posent `Draw.LICHEN & 0xFFFFFF` — en
retirant l'alpha **exprès** — et `ModManager` borne à `0xFFFFFF`. Une telle
valeur vaut « alpha = 0 », c'est-à-dire invisible.

En 1.8.9 le `FontRenderer` de cette version rattrape tout seul
(`if ((color & 0xFC000000) == 0) color |= 0xFF000000;`). C'est pour ça que
personne ne l'a jamais vu. Rien ne garantit ce rattrapage en 1.21 — **et
personne n'avait jamais exécuté cet arbre**. `Draw.opaque()` garantit
l'opacité au point de passage, avec le seuil de Mojang, de sorte qu'un fondu
réel traverse intact.

### Les mods — quatre parcouraient le monde à chaque image

`render()` tourne au rythme de l'affichage (cent fois par seconde, parfois
plus), `tick()` à vingt.

- `NametagMod` parcourait **tous** les joueurs du monde, allouait une liste
  et la triait — à chaque image. Sur un serveur peuplé : ~10 000 calculs de
  distance et 200 tris par seconde.
- `ItemPhysicsMod` balayait les entités objets d'un volume.
- `PotionEffectsMod` copiait et triait la liste des effets.
- `BossBarMod` lisait les barres du jeu par réflexion.

Le coût ne se voit nulle part dans le code : il se voit dans le compteur
d'images, qui est le mod phare du client. Les quatre jumeaux 1.8.9 avaient la
correction ; les quatre de la 1.21 gardaient un `tick()` **vide**.

`BossBarMod` recopie maintenant la table du jeu au lieu de la parcourir en
place — celle du jeu peut changer entre deux images, et la parcourir pendant
qu'elle est modifiée lève une exception au milieu du rendu.

### Les mods — trois réglages ne faisaient rien

Le défaut que `core/ModsParVersion.js` nomme lui-même : *« une case qui ne
fait rien est le pire des trois états possibles »*.

- `CosmeticParticlesMod` (1.8.9) — « Voir ceux des autres joueurs » :
  déclarée, jamais lue.
- `CosmeticParticlesMod` (1.8.9) — « Portée », curseur de 8 à 48 blocs,
  tandis que la boucle comparait à la constante.
- `CosmeticKillEffectMod` (1.8.9) — idem. **La 1.21 lisait déjà l'option
  au même endroit** : la dérive va dans les deux sens.

La 1.21 n'offrait pas du tout les deux réglages de particules, alors que son
code décore bien les autres joueurs : la fonction était là, le contrôle
manquait.

### Le menu EverGreen en partie

Le bug que tu décrivais — « ça me fait quitter le serveur ». Corrigé dans les
deux arbres : `shouldPauseGame()` suit désormais l'état de la partie,
Échap rend la main, et « Quitter » devient « Retour au jeu » en partie.

### Le relais — un jeton impossible sortait sur le réseau

Le répartiteur traitait tout ce qui ne commence pas par `ss1.` comme un jeton
d'accès **Mojang** : un `pt1.…` partait donc interroger Mojang. Trois
conséquences :

1. n'importe qui pouvait faire émettre une requête sortante à ton Worker ;
2. le refus **dépendait de l'amont** — Mojang injoignable donnait « 503,
   réessayez plus tard » pour un jeton qui ne peut jamais être valide ;
3. le test qui gardait ce cas passait **pour une autre raison que celle qu'il
   annonçait** : son 401 venait du verdict de Mojang, pas d'un garde.

Rejeté sur la forme désormais, et le test **compte les sorties réseau**.

### Le launcher

Les dix écrans ont été ouverts et photographiés
(`node tools/apercu-launcher.js <dossier>` — Chromium, sans Electron).

- **Trois actualités sur six étaient fausses** sur l'écran d'accueil :
  « client verrouillé sur 1.8.9 » (il porte deux versions), « 32 mods …
  cape, badge, menu-titre, chat restent grisés » (45 et 46 mods, et ces
  quatre-là marchent), « 36 modules » (46). La deuxième annonçait comme
  cassées quatre fonctions qui fonctionnent.
- **La liste « Taille de la fenêtre » s'affichait vide** dès que la config
  portait une valeur inconnue — puis « Enregistrer » écrivait une chaîne
  vide par-dessus le réglage. Filtré dans `main.js` (`TAILLES_FENETRE`, même
  patron que `STATUTS_PRESENCE` juste au-dessus).

Audits mécaniques, **sains** : 86 contrôles sur 86 câblés, 9 clés de
configuration sur 9 réellement relues, 10 boutons de rail pour 10 sections,
zéro collision de position par défaut parmi les 30/31 mods qui posent du
texte, zéro mod inerte.

---

## Mes propres erreurs, cette session

Elles sont documentées dans chaque fichier concerné, parce qu'elles se
reproduiront autrement :

1. **Mon test d'apparence a laissé passer sa propre mutation.** La règle
   était « texte nu ET pas de style » ; `TabEditorMod` remis au `drawText`
   gardait sa seconde ligne stylée, donc échappait au contrôle — alors qu'un
   mod qui **mélange** les deux est exactement le cas à attraper.
2. **Mon motif de performance accusait `PotionHudMod`**, qui lit seulement la
   *taille* d'une collection. J'ai resserré **le motif**, pas le code.
3. **Mon audit des réglages a accusé trois mods innocents** (lus par un
   mixin) puis `ItemTooltipMod` (clés résolues en **variable**). Le test
   s'abstient désormais devant une lecture dynamique.
4. **Mon test des actualités a accusé la phrase qui le satisfait le mieux** :
   « ne sont **plus** grisés » contient « gris ».
5. **Un test de réglages est passé à vide** — écrit avec `codeSeul()`, qui
   vide les chaînes, il examinait zéro clé. Attrapé par son propre garde
   `declares >= 60`.

La règle qui en sort : un faux positif pousse à « corriger » du code juste,
ce qui est pire que de ne rien vérifier.

---

## Ce que je n'ai PAS fait

- **Les réglages des ailes** (`ECHELLE = 0.040f`, `translate(0,0,0.14f)`,
  `battement = 18f + 12f*sin`) attendent toujours ta validation **en jeu**.
  Aucun test ne peut juger ça.
- ~~Le déploiement du worker~~ — **fait le 06/11/2026**, version
  `d8ed873c`. Vérifié en production : un jeton `pt1.*` est refusé **401 en
  0,15 s sans sortie réseau**, là où un autre jeton part interroger Mojang
  (503, jusqu'à 1,3 s). Le refus ne dépend plus de l'amont.

  Note au passage : `wrangler whoami` répondait « not authenticated » — une
  note affirmait le contraire. Toujours vérifier avant de promettre un
  déploiement.
- **Six écrans du launcher** ont été photographiés mais pas examinés en
  détail (shaders, serveurs, amis, skins, journal, sécurité).
- **Les raccourcis 1.8.9 ne sont pas réassignables** : `Keyboard.KEY_C` pour
  le zoom, `Alt gauche` pour le regard libre, en dur. C'est une contrainte
  documentée de LegacyFabric, pas un défaut — mais un conflit avec tes
  propres touches serait silencieux.

---

## Chiffres

| | |
|---|---|
| Commits poussés | 9 |
| Fichiers modifiés | 34 (+1479 / −136) |
| Suite de tests | **110 fichiers verts, 4050 assertions** |
| Échec restant | 1 — le jar 1.21 à reconstruire (ci-dessus) |
| Tests ajoutés | `hud-apparence-deux-arbres`, `reglages-sans-lecteur`, `actualites-exactes` |
| Outil ajouté | `tools/apercu-launcher.js` |

Chaque correction est vérifiée **par mutation** : le défaut est remis, et le
test doit rougir. Les mutations qui n'ont rien muté sont signalées comme
telles plutôt que comptées comme des succès.
