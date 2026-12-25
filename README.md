# Briefly Formation

Portail de formation en français, hébergé sur GitHub Pages. La connexion se fait uniquement avec l'identifiant Discord : Apps Script vérifie le rôle Staff puis le bot envoie un code en message privé. Après vérification du code, le membre accède à son espace. Aucun formulaire de création de compte, nom d'utilisateur ou mot de passe n'est demandé. Un profil interne est créé automatiquement lors de la première connexion réussie pour associer ses demandes dans Google Sheets.

## 1. Préparer Google Sheets et Apps Script

1. Créez une feuille Google Sheets. Copiez son ID depuis l'URL : c'est la valeur entre `/d/` et `/edit`.
2. Ouvrez [script.google.com](https://script.google.com) et créez un projet autonome. Créez-y un fichier `Code.gs` et un fichier HTML nommé `App`, puis copiez le contenu de `apps-script/Code.gs` et `apps-script/App.html`.
3. Dans **Paramètres du projet → Propriétés du script**, ajoutez :

   | Propriété | Valeur |
   |---|---|
   | `SPREADSHEET_ID` | ID de votre feuille |
   | `ADMIN_DISCORD_ID` | Identifiant Discord du compte qui doit recevoir les droits administrateur |
   | `SESSION_SECRET` | Secret aléatoire d'au moins 32 caractères |
   | `DISCORD_BOT_TOKEN` | Jeton du bot Discord |
   | `DISCORD_GUILD_ID` | ID de votre serveur Discord |
   | `DISCORD_STAFF_ROLE_ID` | ID du rôle Staff requis |

   Les propriétés de script sont privées côté serveur. Ne mettez jamais ces valeurs dans le dépôt, dans `app-config.js` ou dans le code HTML. L'admin doit aussi avoir le rôle Staff requis pour se connecter; ses droits admin viennent de `ADMIN_DISCORD_ID`.
4. Sélectionnez `setupBrieflyFormation` dans l'éditeur Apps Script et cliquez **Exécuter**. Accordez les autorisations demandées. Cette étape crée les onglets `Users`, `Requests`, `Sessions` et `Codes`. Le profil admin est créé automatiquement lors de sa première connexion Discord vérifiée.
5. Créez un bot dans le portail développeur Discord et invitez-le sur votre serveur avec les autorisations nécessaires. Activez l'intention privilégiée **Server Members Intent**. Il doit pouvoir consulter les membres, créer un message privé et envoyer des messages. Utilisez le mode développeur Discord pour copier les IDs du serveur et du rôle Staff.
6. Dans Apps Script, cliquez **Déployer → Nouveau déploiement → Application Web**. Choisissez **Exécuter en tant que : Moi** et l'accès requis pour vos utilisateurs (généralement **Tout le monde**), puis déployez. Copiez l'URL de l'application Web qui se termine par `/exec`.

À chaque connexion, le rôle est contrôlé côté serveur avant l'envoi du code. Les codes expirent après 10 minutes, sont à usage unique et sont supprimés après cinq essais incorrects. Les tentatives de demande de code et de connexion sont limitées. Les sessions ont une durée limitée et seule leur empreinte est conservée dans Sheets. La feuille et le projet Apps Script ne doivent pas être partagés avec les visiteurs du site.

## 2. Publier sur GitHub Pages

1. Dans `public/app-config.js`, remplacez la valeur vide de `BRIEFLY_APP_URL` par l'URL de l'application Web Apps Script. Cette URL est publique; elle ne contient pas le jeton du bot ni les autres secrets.
2. Poussez les fichiers du dépôt sur la branche `main`.
3. Dans GitHub, ouvrez **Settings → Pages** et choisissez **GitHub Actions** comme source. Le workflow `.github/workflows/pages.yml` publiera automatiquement le dossier `public` à chaque mise à jour de `main`.
4. Ouvrez l'adresse Pages affichée dans les paramètres du dépôt. L'interface charge l'application Apps Script dans une iframe.

GitHub Pages ne peut pas exécuter Node.js ni un serveur API. C'est pourquoi l'interface avec appels `google.script.run`, l'authentification et les intégrations Discord/Sheets sont fournies par Apps Script; Pages sert uniquement la page publique et le logo.

## Développement et limites

Pour essayer le parcours sans Discord, définissez `APP_ENV=development` et `DEV_VERIFICATION_CODES=true` dans les propriétés du script : le code de test sera affiché dans l'interface, sans aucune vérification de rôle. **Ne laissez jamais ce mode actif pour un site public.** En configuration normale, si les paramètres Discord sont absents, la connexion est désactivée et l'interface l'indique.

Cette implémentation stocke les enregistrements JSON dans Sheets et réécrit les onglets lors des changements. `LockService` réduit les collisions, mais Google Sheets / Apps Script ont des limites de quotas et ne sont pas une base transactionnelle adaptée à un trafic élevé ou à une application critique. Vérifiez aussi les règles de déploiement et d'accès Google Workspace de votre compte avant d'ouvrir le site au public.
