# Brancher la connexion Microsoft sur EverGreen Client

Le flux device code est deja entierement code dans `auth.js`. Il ne te manque
qu'un Client ID Azure autorise par Microsoft.

## 1. Creer l'application Azure

1. Va sur https://portal.azure.com
2. Recherche **App registrations** > **New registration**
3. Nom : `EverGreen Client`
4. **Supported account types** : choisis
   *Accounts in any organizational directory (Any Microsoft Entra ID tenant - Multitenant)
   and personal Microsoft accounts (e.g. Skype, Xbox)*
5. Laisse le Redirect URI vide, puis **Register**
6. Sur la page Overview, note :
   - **Application (client) ID**  -> c'est ce que tu colleras dans le launcher
   - **Directory (tenant) ID**    -> demande dans le formulaire d'approbation

## 2. Autoriser le flux appareil

1. Menu de gauche > **Authentication**
2. **Add a platform** > **Mobile and desktop applications**
3. Coche l'URI `https://login.microsoftonline.com/common/oauth2/nativeclient`
4. Plus bas, section **Advanced settings** :
   **Allow public client flows** -> mets sur **Yes** (obligatoire pour le device code)
5. **Save**

## 3. Demander l'autorisation d'utiliser l'API Minecraft

C'est l'etape bloquante, et elle depend uniquement de Microsoft.

1. Va sur https://aka.ms/AppRegInfo
2. Renseigne ton Client ID, ton Tenant ID, et decris ton projet
3. Attends la reponse (delai variable, et un refus est possible :
   Microsoft accorde rarement cet acces a des developpeurs individuels)

Tant que l'application n'est pas approuvee, l'appel a
`api.minecraftservices.com` renverra **403** et le launcher affichera
un message d'erreur explicite le rappelant.

## 4. Configurer le launcher

1. Lance le launcher : `npm start`
2. **Options**
3. Colle ton Client ID dans le champ *Client ID Azure*
4. Passe *Mode de connexion* sur **Microsoft (device code)**
5. **Enregistrer**
6. Reviens a l'accueil et clique sur **Se connecter**

Une fenetre affichera un code a 8-9 caracteres. Ouvre la page indiquee,
saisis le code, connecte-toi avec le compte Microsoft qui possede Minecraft.
Le launcher recupere alors ton vrai pseudo, ton vrai UUID et ton skin.

La session est ensuite conservee : au prochain demarrage, le launcher se
reconnecte automatiquement grace au refresh token, sans redemander de code.

## Note importante sur ton identifiant

L'identifiant `0f782240-d89c-4684-ac2e-23cababb496f` que tu as fourni est un
identifiant Azure (application ou annuaire), **pas** ton UUID Minecraft.
Ce sont deux choses distinctes. Ton vrai UUID Minecraft sera recupere
automatiquement par le launcher une fois la connexion reelle effectuee.
