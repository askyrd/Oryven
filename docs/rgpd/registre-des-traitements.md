# Registre des activités de traitement — Oryven Client

*Article 30 du RGPD. Tenu à jour par l'éditeur. Dernière mise à jour : 6 décembre 2026.*

Ce registre n'est **pas publié** : il est conservé par l'éditeur et présenté à
la CNIL si elle le demande. Depuis 2018, aucune déclaration préalable à la CNIL
n'est nécessaire. Ce registre et les procédures ci-dessous en tiennent lieu.

## Responsable du traitement

| | |
|---|---|
| Responsable | L'éditeur d'Oryven Client, particulier agissant à titre non professionnel |
| Contact | oryvenclient@gmail.com |
| Délégué à la protection des données (DPO) | Non requis : pas d'autorité publique, pas de suivi à grande échelle, pas de données sensibles |
| Analyse d'impact (AIPD) | Non requise : aucun critère de la liste CNIL n'est rempli (pas de profilage, pas de données sensibles, pas de surveillance systématique) |

## Sous-traitants (article 28)

| Sous-traitant | Rôle | Lieu | Contrat |
|---|---|---|---|
| WebStrator — OctoGency SARL, SIREN 844 727 594, 17B rue Jacques Limouzy, 81100 Castres | Hébergement du site, du relais et de la base MySQL Oryven | France | « Accord de sous-traitance » publié sur webstrator.com, accepté avec l'offre d'hébergement |
| Cloudflare *(supprimé le 06/12/2026)* | Ancien relais (Worker), versions 1.24.0 et antérieures du launcher | États-Unis | Conditions Cloudflare |
| Base44 *(supprimé le 06/12/2026)* | Ancienne base de données du launcher. Ses 204 enregistrements, puis l'application, ont été supprimés | États-Unis | Conditions Base44 |

Microsoft, Xbox Live, Mojang, GitHub, Crafatar, Fabric et Maven Central **ne
sont pas des sous-traitants**. Ce sont des services tiers que le launcher
appelle directement depuis le PC du joueur. Ils sont responsables de leurs
propres traitements, et la politique de confidentialité les cite.

## Traitements

### T1 — Licence et accès au launcher

- **Finalité** : vérifier qu'un compte Microsoft possède Minecraft et une licence Oryven avant de lancer le jeu ; appliquer les bannissements.
- **Base légale** : exécution des conditions d'utilisation (art. 6.1.b). Pour la conservation de la trace d'un ban : intérêt légitime (art. 6.1.f).
- **Personnes** : joueurs du launcher.
- **Données** : UUID et pseudo Minecraft ; statut, nom, dates et motif de refus de la licence ; nombre et dates des tentatives ; bannissement (motif, date).
- **Destinataires** : l'éditeur et les administrateurs du site (panneau « Oryven Client ») ; WebStrator (hébergement).
- **Transferts hors UE** : aucun.
- **Durée** : tant que le joueur utilise le launcher. Effacement automatique après 3 ans sans lancement, sauf la trace d'un ban (UUID, motif, date), gardée tant que le ban est en vigueur.

### T2 — Ory Coins, boutique, cosmétiques

- **Finalité** : gérer le solde gratuit, les récompenses de temps de jeu, les codes promotionnels et les cosmétiques possédés.
- **Base légale** : exécution des conditions d'utilisation.
- **Données** : solde ; temps de jeu crédité ; empreintes des codes utilisés ; historique des mouvements ; cosmétiques et date d'acquisition.
- **Durée** : comme T1.

### T3 — Amis et présence en ligne

- **Finalité** : liste d'amis ; voir qui joue, la version et le serveur ; afficher les cosmétiques des autres joueurs Oryven.
- **Base légale** : exécution des conditions d'utilisation.
- **Données** : relations d'amitié et demandes ; présence (pseudo, version, serveur, cosmétiques portés, horodatage).
- **Durée** : amitiés jusqu'à leur retrait ou l'effacement du compte. Présence : 15 minutes.

### T4 — Sécurité du relais

- **Finalité** : limiter les abus (écrêtage), empêcher le rejeu des preuves, journaliser les lancements.
- **Base légale** : intérêt légitime.
- **Données** :
  - empreinte HMAC de l'adresse IP, jamais l'IP en clair ;
  - empreinte du jeton Mojang, mise en cache ;
  - défis déjà utilisés ;
  - journal des lancements : date, résultat, licence au moment du lancement.
- **Durée** :
  - écrêtage : environ 2 minutes ;
  - cache du jeton : 5 minutes ;
  - défis : quelques minutes ;
  - journal des lancements : 12 mois, purgé automatiquement une fois par jour.

### T5 — Comptes du site (Azuriom)

- **Finalité** : comptes du site, actualités, assistance.
- **Base légale** : exécution des conditions d'utilisation ; intérêt légitime pour les journaux de sécurité.
- **Données** :
  - pseudo, e-mail, mot de passe haché ;
  - adresse IP et dates de connexion ;
  - tickets d'assistance.
- **Durée** :
  - compte : jusqu'à sa suppression par l'utilisateur ;
  - journaux de sécurité et tickets : 12 mois au maximum.
  - **À vérifier** : la purge automatique des journaux Azuriom. Sinon, purger à la main une fois par an.

### T6 — Journal d'administration

- **Finalité** : tracer qui a fait quoi dans le panneau (licences, bans, coins, cosmétiques, exports, effacements).
- **Base légale** : intérêt légitime (responsabilité, art. 5.2).
- **Données** : administrateur ; UUID et pseudo du joueur ciblé ; action ; motif.
- **Durée** : conservé. Le pseudo est retiré quand le compte du joueur est effacé.

### T7 — Demandes d'exercice des droits

- **Finalité** : répondre aux demandes d'accès, de rectification, d'effacement, d'opposition et de portabilité.
- **Base légale** : obligation légale (art. 6.1.c).
- **Données** : e-mail du demandeur, pseudo, échanges.
- **Durée** : 5 ans après la réponse, pour prouver qu'elle a été donnée (recommandation CNIL). Les garder dans un dossier de la boîte oryvenclient@gmail.com.

## Mesures de sécurité (article 32)

- **Chiffrement** : HTTPS imposé avec HSTS. Le jeton Microsoft est chiffré sur le PC du joueur et n'est jamais transmis en clair au relais.
- **Isolement** : la base MySQL Oryven n'accepte que les connexions depuis le serveur lui-même. Son mot de passe est uniquement dans le `.env` du site.
- **Minimisation** : les IP ne sont jamais stockées en clair, seulement leur empreinte. Aucun mot de passe Microsoft n'est stocké.
- **Accès** : le panneau est réservé aux administrateurs (permission `oryven.admin`). Chaque action est tracée (T6).
- **Robustesse** : les coins et les achats passent par des transactions verrouillées. Les preuves Mojang sont vérifiées par signature. Les verdicts envoyés au serveur Minecraft sont signés.
- **Relais** (renforcé le 06/12/2026) :
  - aucun en-tête CORS : un site tiers ouvert dans un navigateur ne peut ni lire ses réponses ni l'appeler avec un jeton ;
  - requêtes de plus de 64 Ko et en-têtes de plus de 4 Ko refusés ;
  - erreurs internes écrites dans le journal du serveur, jamais renvoyées au client ;
  - jetons signés avec un secret qui combine la base et la clé `APP_KEY` du `.env`. Une copie de la base seule ne permet pas de forger une session.
- **Tests** : `site/plugins/oryven/tests/relais.test.php` et `npm test`.

## Procédure : demande d'un joueur

1. **Vérifier l'identité.** La demande doit venir de l'e-mail du compte du site, ou le joueur doit prouver qu'il possède le compte Minecraft. Exemple : il écrit un mot donné dans le chat d'un serveur où l'équipe est présente.
2. **Accès ou portabilité** : panneau « Oryven Client », fiche du joueur, **Exporter toutes ses données (JSON)**. Envoyer le fichier au joueur.
3. **Effacement** : fiche du joueur, **Tout effacer**, avec un motif comme « demande par e-mail du JJ/MM/AAAA ». S'il a un compte sur le site : Utilisateurs, puis Supprimer.
4. **Rectification** : corriger le champ concerné dans la fiche.
5. **Répondre** sous **un mois**. Ce délai peut être porté à trois mois si la demande est complexe, à condition de prévenir le joueur dans le premier mois.
6. Archiver l'échange (T7).

## Procédure : violation de données

Exemples : fuite de la base, accès non autorisé au panneau, mot de passe de la base divulgué.

1. **Contenir** :
   - changer le mot de passe de la base Oryven, puis `ORYVEN_DB_PASSWORD` dans le `.env` ;
   - changer les mots de passe administrateur ;
   - générer une nouvelle clé de serveur dans le panneau, puis la reporter dans le `config.yml` du plugin.
2. **Évaluer** : quelles données, combien de joueurs, quel risque pour eux.
3. **Notifier la CNIL dans les 72 heures** sur notifications.cnil.fr, sauf si la violation ne présente aucun risque pour les personnes.
4. **Informer les joueurs** si le risque est élevé : actualité sur le site, message Discord.
5. **Consigner** chaque violation ci-dessous, même celles qui ne sont pas notifiées (art. 33.5).

### Journal des violations

| Date | Nature | Données et personnes concernées | Mesures | Notifiée à la CNIL |
|---|---|---|---|---|
| 06/12/2026 | Mot de passe de la base Oryven visible dans une capture d'écran partagée pendant l'installation | Aucune donnée consultée ; base fermée aux connexions extérieures | Mot de passe changé le jour même | Non : aucun risque pour les personnes |

## Arrêt des anciens prestataires

Le 6 décembre 2026, les données Base44 ont été recopiées dans la base Oryven, et le launcher utilise désormais le relais du site.

L'éditeur est le seul utilisateur du launcher. Aucune ancienne version n'est donc à maintenir.

1. ~~Supprimer toutes les données de l'application Base44~~. Fait le 06/12/2026 : 204 enregistrements dans 10 tables, revérifiés vides. La copie locale de l'export a aussi été effacée.
2. ~~Supprimer le Worker Cloudflare `evergreen-license-relay`~~. Fait le 06/12/2026, avec ses secrets, son objet durable et l'espace KV `PRESENCE` ; son adresse renvoie l'erreur 1042. Le code a quitté le projet : il n'en reste qu'une copie qui sert de faux serveur aux tests (`tests/helpers/relais-reference.mjs`).
3. ~~Supprimer l'application Base44 elle-même~~. Fait le 06/12/2026 : l'API ne répond plus.
4. ~~Mettre à jour la politique de confidentialité~~. Fait le 06/12/2026 : la section « Anciennes versions du launcher » annonce la suppression. Cloudflare et Base44 ne figurent plus dans ce registre qu'à titre d'historique.
