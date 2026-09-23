# Publier une version du launcher

Trois gestes, dans cet ordre. Les deux premiers ne se font qu'**une seule
fois** ; le troisième se répète à chaque version.

---

## 1. Créer le dépôt public des releases — une seule fois

Le dépôt du code est **privé**, et une release dans un dépôt privé l'est
aussi : son lien de téléchargement exige une authentification GitHub. Donné à
un joueur, il affiche une page 404, pas un fichier.

Crée donc un second dépôt, **public**, qui ne contiendra que des releases :

- **Nom** : `EverGreen-Client-Releases`
- **Visibilité** : publique
- **Contenu** : un `README`, et **rien d'autre**. Aucune ligne du launcher
  n'y sera jamais poussée.

⚠ Le README n'est pas décoratif. Un dépôt **réellement vide** n'a ni commit
ni branche par défaut, et une release a besoin d'une cible : `gh release
create` y échoue. Cocher *Add a README* à la création suffit.

Le nom compte : il est écrit dans `.github/workflows/build.yml`
(`DEPOT_PUBLIC`). Si tu en choisis un autre, change-le là aussi.

---

## 2. Poser le jeton — une seule fois

Le jeton automatique de GitHub ne peut écrire **que** dans le dépôt qui
exécute le workflow. Pour publier ailleurs, il faut un jeton personnel.

1. GitHub → *Settings* → *Developer settings* → *Personal access tokens* →
   *Fine-grained tokens* → **Generate new token**.
2. **Repository access** : seulement `EverGreen-Client-Releases`.
3. **Permissions** : `Contents` → **Read and write**. Rien d'autre.
4. Copie le jeton.
5. Dans le dépôt **privé** (`EverGreen-Client`) → *Settings* → *Secrets and
   variables* → *Actions* → **New repository secret** :
   - **Nom** : `RELEASES_TOKEN`
   - **Valeur** : le jeton

⚠ Ce jeton ne doit jamais être collé ailleurs — ni dans un fichier du dépôt,
ni dans une conversation. Un secret qui s'affiche quelque part est un secret
à régénérer.

Sans ce secret, la publication **s'arrête avec un message explicite** plutôt
que d'échouer à moitié : une étiquette poussée sans release ne se remarque
pas, le tag existe et la page des versions reste vide.

---

## 3. Publier une version — à chaque fois

```bash
git tag v1.24.0
git push origin v1.24.0
```

La CI enchaîne : purge des artefacts périmés, jar des mods, tests, `.exe`,
puis la release dans le dépôt public.

L'adresse à donner aux joueurs, stable d'une version à l'autre :

```
https://github.com/askyrd/EverGreen-Client-Releases/releases/latest
```

---

## 4. Le dire au launcher

Dans le panneau Base44, page **Versions du launcher** → *Publier une
version* :

| Champ | Valeur |
|---|---|
| `version` | `1.24.0` — le même numéro que l'étiquette, sans le `v` |
| adresse de téléchargement | l'adresse ci-dessus |
| `version_minimale` | **vide** — voir plus bas |
| `notes` | ce que la version apporte |

Vérifie ensuite :

```
https://evergreen-license-relay.asevergreenstudio.workers.dev/v1/version
```

⚠ La réponse est **mise en cache cinq minutes** côté relais. Si elle n'a pas
changé tout de suite, ce n'est pas un échec.

---

## Le coupe-circuit

`version_minimale` rend **obsolète** tout launcher en dessous. C'est le seul
levier capable de retirer d'un coup une version dont on découvre qu'elle est
dangereuse.

Il se laisse **vide** en temps normal. Le poser à la version courante
rendrait obsolète jusqu'à celui qui vient d'installer.

---

## Ce que le launcher fait de tout ça

Il **informe**, il n'installe rien : il affiche le numéro, les notes et un
lien. Le joueur décide.

C'est délibéré, et ça doit le rester tant que l'exécutable n'est pas signé —
suivre une adresse dictée par une réponse réseau donnerait la machine de tous
les joueurs à quiconque prendrait le contrôle de cette réponse. Une empreinte
ne prouve que l'intégrité du transfert, jamais l'origine du fichier.
