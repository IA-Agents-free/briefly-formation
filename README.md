# Briefly Formation

Portail de formation en français, hébergé sur GitHub Pages. Le membre se connecte directement avec Discord via OAuth2. Apps Script vérifie son identité et son rôle Staff. L’administrateur attribue ensuite directement des formations aux membres. Aucun code privé ni mot de passe à créer. Un profil interne est créé automatiquement lors de la première connexion.

## 1. Préparer Google Sheets et Apps Script

1. Créez une feuille Google Sheets. Copiez son ID depuis l'URL : c'est la valeur entre `/d/` et `/edit`.
2. Ouvrez [script.google.com](https://script.google.com) et créez un projet autonome. Créez-y un fichier `Code.gs` et un fichier HTML nommé `App`, puis copiez le contenu de `apps-script/Code.gs` et `apps-script/App.html`.
3. Déployez d’abord le projet comme application Web (**Déployer → Nouveau déploiement → Application Web**, exécution en tant que vous; accès pour les visiteurs du portail), puis copiez l’URL terminant par `/exec`.
4. Dans le [portail développeur Discord](https://discord.com/developers/applications), créez ou ouvrez l’application Discord. Dans **OAuth2 → General**, ajoutez comme redirect URI l’URL Apps Script suivie de `?oauth=callback` (par exemple `https://script.google.com/macros/s/ID_DU_DEPLOIEMENT/exec?oauth=callback`). Copiez le Client ID et créez/copiez le Client Secret. Aucun bot ni message privé n’est nécessaire.
5. Dans **Paramètres du projet → Propriétés du script**, ajoutez :

   | Propriété | Valeur |
   |---|---|
   | `SPREADSHEET_ID` | ID de votre feuille |
   | `ADMIN_DISCORD_ID` | ID Discord privé et stable du compte `Polo2738jiji`; c’est l’unique compte administrateur |
   | `SESSION_SECRET` | Secret aléatoire d'au moins 32 caractères |
   | `DISCORD_CLIENT_ID` | Client ID de l’application Discord |
   | `DISCORD_CLIENT_SECRET` | Client Secret de l’application Discord |
   | `DISCORD_GUILD_ID` | ID de votre serveur Discord |
   | `DISCORD_STAFF_ROLE_ID` | ID du rôle Staff requis |

   Dans la page OAuth2, les scopes `identify` et `guilds.members.read` sont demandés par le site à la connexion. Le redirect URI doit correspondre exactement à l’URL Apps Script du déploiement. Les propriétés de script restent privées : ne mettez jamais de secret dans le dépôt, `app-config.js` ou le HTML.
6. La personne qui se connecte doit elle-même être membre du serveur et avoir le rôle Staff. Utilisez le mode développeur Discord pour copier l’ID du serveur, du rôle et du compte admin. Le nom affiché `Polo2738jiji` ne suffit pas à attribuer les droits : seul l’ID configuré dans `ADMIN_DISCORD_ID` est administrateur, même si le nom Discord change.
7. Dans l’éditeur Apps Script, cliquez sur **Services → +**, ajoutez **Drive API** (version 3) et acceptez l’activation de l’API si Google le demande. L’application utilise Drive API pour convertir les PPTX en présentations Google Slides privées; `DriveApp` et `SlidesApp` servent à stocker les fichiers et produire les aperçus de diapositives.
8. Sélectionnez `setupBrieflyFormation` dans l’éditeur Apps Script et cliquez **Exécuter**. Accordez les autorisations demandées. Cette étape crée les onglets `Users`, `Requests` (conservé pour migrer les anciennes inscriptions), `Sessions`, `Codes`, `Courses`, `Lessons`, `Progress` et `Assignments`. Les anciennes demandes acceptées sont converties en attributions; les anciennes demandes en attente ne donnent pas d’accès. Le profil admin est créé automatiquement à sa première connexion OAuth.
9. Dans **Gérer les déploiements**, modifiez le déploiement Web existant et publiez une nouvelle version pour conserver la même URL. Si vous créez un déploiement avec une nouvelle URL, mettez à jour le redirect URI Discord et `public/app-config.js`.

À chaque connexion, Discord authentifie le compte puis renvoie à Apps Script son identité et, avec le scope `guilds.members.read`, ses rôles dans le serveur configuré. Si le compte a le rôle Staff requis, une session est créée immédiatement — sans code ni message privé. Le jeton OAuth de l’utilisateur est utilisé uniquement pendant la vérification et n’est pas enregistré. Les sessions ont une durée limitée et seule leur empreinte est conservée dans Sheets. La feuille et le projet Apps Script ne doivent pas être partagés avec les visiteurs du site.

Cette connexion évite les appels bot vers la recherche des membres et ne dépend ni du statut en ligne du bot ni de **Server Members Intent**. Si l’autorisation échoue encore, vérifiez que le redirect URI correspond exactement au déploiement et que l’application demande `identify` et `guilds.members.read`.

## 2. Publier sur GitHub Pages

1. Dans `public/app-config.js`, remplacez la valeur vide de `BRIEFLY_APP_URL` par l'URL de l'application Web Apps Script. Cette URL est publique; elle ne contient pas le jeton du bot ni les autres secrets.
2. Poussez les fichiers du dépôt sur la branche `main`.
3. Dans GitHub, ouvrez **Settings → Pages** et choisissez **GitHub Actions** comme source. Le workflow `.github/workflows/pages.yml` publiera automatiquement le dossier `public` à chaque mise à jour de `main`.
4. Ouvrez l'adresse Pages affichée dans les paramètres du dépôt. L'interface charge l'application Apps Script dans une iframe.

GitHub Pages ne peut pas exécuter Node.js ni un serveur API. C'est pourquoi l'interface avec appels `google.script.run`, l'authentification et les intégrations Discord/Sheets sont fournies par Apps Script; Pages sert uniquement la page publique et le logo.

## Créer et suivre les formations

- Connectez-vous avec le compte Discord dont l’ID correspond à `ADMIN_DISCORD_ID` (le compte de Polo). C’est le seul compte auquel le serveur attribue le rôle admin; les autres membres ne peuvent ni créer ni publier de formation.
- Un membre doit d’abord se connecter au moins une fois avec Discord et avoir le rôle Staff pour apparaître dans la liste de l’administrateur. Dans **Formations**, créez et publiez un parcours, puis sélectionnez le membre et cliquez **Attribuer**. Il n’y a pas de demande d’inscription : l’administrateur donne et peut retirer l’accès directement.
- Dans **Atelier de formation**, créez une formation et ajoutez autant de modules que nécessaire, dans l’ordre souhaité : texte avec mise en forme, vidéo MP4, présentation PPTX convertie en diaporama navigable, ou questionnaire. Un quiz accepte des QCM notés automatiquement et des questions ouvertes; les réponses libres sont visibles par l’administrateur. Une formation peut être enregistrée comme brouillon ou publiée, puis modifiée ou retirée du catalogue.
- Les MP4 et PPTX sont limités à **20 Mo par fichier**. Les fichiers restent privés dans le Drive du propriétaire Apps Script. Le portail les fournit uniquement après vérification de la session et de l’attribution; les diapositives sont rendues une par une. La conversion PPTX peut modifier certains éléments de mise en page ou animations.
- Les formations, attributions et progressions sont communes à tous les visiteurs car elles sont conservées dans la même feuille Sheets et le même Drive. L’application vérifie les modifications toutes les **3 secondes** avec un marqueur léger en cache; elle ne relit les données ni ne met à jour l’interface que lorsqu’un changement est détecté. L’onglet inactif est mis en pause et vérifié dès qu’il redevient visible.

## Développement et limites

Pour essayer le parcours sans Discord, définissez `APP_ENV=development` et `DEV_VERIFICATION_CODES=true` dans les propriétés du script : le code de test sera affiché dans l'interface, sans aucune vérification de rôle. **Ne laissez jamais ce mode actif pour un site public.** En configuration normale, si les paramètres OAuth Discord sont absents, la connexion est désactivée et l'interface l'indique.

Les fichiers de cours sont stockés dans le dossier Drive `Briefly Formation — contenus`, créé automatiquement au premier téléversement. Ils restent privés; ne modifiez pas leurs autorisations Drive manuellement. Cette implémentation stocke les enregistrements JSON dans Sheets et réécrit les onglets lors des changements. `LockService` réduit les collisions, mais Google Sheets / Apps Script ont des limites de quotas et ne sont pas une base transactionnelle adaptée à un trafic élevé ou à une application critique. Vérifiez aussi les règles de déploiement et d'accès Google Workspace de votre compte avant d'ouvrir le site au public.
