# Supervision de Couveuse Automatique ESP32 avec React et MQTT

## Structure du projet

Le firmware et le logiciel sont séparés : chacun a son dossier, ses outils et ses dépendances.

```
firmware/    Firmware ESP32 (PlatformIO) : platformio.ini, src/, include/, host_tests/, certs/
software/    Logiciel : site web Cloud (React/Vite), serveur API (server/, api/),
             application Android (android/, Capacitor), logiciel Desktop (electron/), simulateur (scripts/)
docs/        Architecture et guides d'utilisation
```

- Firmware : `cd firmware && pio run -t upload` ; tests du cœur : `firmware/host_tests/run.sh`.
- Logiciel : `cd software && npm install && npm run dev` (voir `software/API-DEPLOYMENT.md`).
- VS Code : ouvrez `couveuse.code-workspace` (PlatformIO détecte le projet `firmware/`).

Le firmware ESP32 rejoint votre Wi-Fi et un broker MQTT TLS. L’application React utilise MQTT sur WebSocket sécurisé (WSS) et communique avec le backend de la couveuse.

## Interface de couveuse

L’application utilise le backend configuré par `VITE_API_URL` pour l’authentification et les données de couveuse. Le mode de démonstration est désactivé par défaut (`VITE_USE_MOCKS=false`) : sans backend disponible, les données ne sont pas remplacées par des valeurs fictives.

L’inscription et la connexion passent par le backend réel. Les mesures réelles nécessitent que ce backend soit configuré et alimenté par l’équipement ; le mode démo ne constitue pas une source de données.

## 1. Préparer le broker

Créez un broker MQTT qui fournit :

- une connexion MQTT TLS pour l’ESP32 (port généralement `8883`) ;
- une connexion MQTT sur WebSocket sécurisé pour le navigateur (URL `wss://...`) ;
- un certificat CA racine pour vérifier le certificat TLS côté ESP32 ;
- des utilisateurs et ACL distincts pour le firmware et le navigateur.

Utilisez le topic `esp32-devkit-v1/status`. Autorisez l’utilisateur de la carte à publier sur ce topic. L’utilisateur web doit pouvoir s’abonner à `esp32-devkit-v1/status`.

**Important :** les identifiants `VITE_MQTT_*` de l’application web sont intégrés aux fichiers JavaScript et visibles par les visiteurs. Pour ce prototype, utilisez un compte dédié à faible privilège, limité à ces topics et à cette carte ; ne mettez jamais un compte administrateur ou des identifiants réutilisés dans l’application. Pour un déploiement public durable, placez l’authentification derrière un backend.

## 2. Configurer et téléverser l’ESP32

1. Copiez `firmware/include/secrets.example.h` sous le nom `firmware/include/secrets.h`.
2. Renseignez l’hôte et le port MQTT, les identifiants du compte de la carte, et le certificat CA racine PEM du broker. Les identifiants Wi-Fi peuvent être saisis sur le TFT.
3. Compilez et téléversez avec PlatformIO depuis le dossier `firmware/` (`pio run -t upload`).
4. Ouvrez le moniteur série à `115200` bauds pour vérifier la connexion.

`firmware/include/secrets.h` est ignoré par Git. Ne le publiez pas. Le firmware refuse une connexion MQTT si la CA n’est pas renseignée ; la vérification TLS reste activée.

## 3. Lancer ou publier l’application React

Dans `web`, copiez `.env.example` vers `.env.local`, puis renseignez l’URL du backend (`VITE_API_URL`), l’URL MQTT WSS et les identifiants du compte web. L’URL MQTT WSS est généralement fournie par votre service MQTT. Gardez `VITE_USE_MOCKS=false` pour ne pas afficher de données de démonstration.

Connectez-vous avec un compte géré par le backend. Les mesures et fonctions de gestion de la couveuse nécessitent que ce backend fournisse les routes API utilisées par l’application. La page « Matrice MAX7219 » publie le chiffre choisi par MQTT.

```powershell
cd software
npm install
npm run dev
```

Pour créer la version statique :

```powershell
npm run build
```

## 4. Mettre le site en ligne avec Vercel

### Avec GitHub (déploiement automatique)

1. Envoyez le projet sur un dépôt GitHub et importez ce dépôt dans Vercel.
2. Dans les réglages du projet Vercel, choisissez `web` comme **Root Directory**. Vercel détecte Vite ; la commande de build est `npm run build` et le dossier de sortie `dist`.
3. Ajoutez `VITE_USE_MOCKS=false`, `VITE_API_URL`, `VITE_WS_URL`, `VITE_MQTT_URL`, `VITE_MQTT_USERNAME` et `VITE_MQTT_PASSWORD` dans **Settings → Environment Variables**. Cochez **Production** (et **Preview** si nécessaire).
4. Lancez le déploiement. Chaque push ultérieur déclenchera automatiquement un nouveau déploiement.

### Avec la CLI Vercel (sans dépôt GitHub)

Depuis la racine du projet, ouvrez PowerShell :

```powershell
cd software
npx vercel@latest login
npx vercel@latest
```

La première commande ouvre l’authentification ; la seconde lie le projet Vercel et crée un déploiement Preview. Ajoutez ensuite les trois variables ci-dessus dans les réglages Vercel, puis publiez en Production :

```powershell
npx vercel@latest --prod
```

Les changements de variables d’environnement prennent effet au prochain build/déploiement.

**Sécurité :** les valeurs `VITE_*` sont intégrées au JavaScript livré au navigateur ; elles sont lisibles par les visiteurs, même si elles sont configurées dans les réglages Vercel. Utilisez un compte MQTT web dédié, à privilèges minimaux et limité aux topics décrits plus haut. Ne placez jamais un mot de passe administrateur ou réutilisé dans ces variables.

## Firmware de la couveuse

Les modules C++ du dépôt `Mahenina01/incubateur_v1` sont maintenant directement dans `firmware/src/` et leur initialisation/boucle sont fusionnées avec le firmware MQTT dans `firmware/src/main.cpp`. La matrice MAX7219 utilise DIN sur GPIO23, CLK sur GPIO18 et CS/LOAD sur GPIO5. GPIO18 et GPIO23 partagent le bus SPI avec le TFT ; les lignes CS du TFT (GPIO15) et du tactile (GPIO13) restent désactivées pendant les écritures de la matrice. Le TFT utilise D/C sur GPIO2. GPIO5 est une broche de strapping de l’ESP32 ; le CS/LOAD du MAX7219 doit rester inactif (niveau haut) au démarrage. Reliez VCC selon les indications du module (souvent 5 V) et reliez sa masse à celle de l’ESP32. Vérifiez la tension logique de votre module MAX7219 ; un convertisseur de niveau 3,3 V vers 5 V peut être nécessaire si la matrice est alimentée en 5 V. La page web envoie un seul chiffre (0 à 9), conservé dans `esp32-devkit-v1/matrix/state`. Le point d’accès local de la couveuse est désactivé par défaut ; s’il est activé depuis l’écran TFT, il utilise le mode AP+STA pour conserver la connexion au Wi-Fi. Pour saisir ou modifier le réseau, ouvre **Menu → Wi-Fi → Configurer le réseau**. Le clavier tactile permet de saisir le SSID et le mot de passe (masqué), puis **Sauver** lance la connexion. Les identifiants sont enregistrés dans la mémoire NVS de l’ESP32 et utilisés par MQTT comme par l’API cloud ; ils restent prioritaires sur les identifiants de secours compilés dans les fichiers de configuration. L’ESP32 se connecte aux réseaux Wi-Fi 2,4 GHz.

La configuration de l’écran TFT prévoit son signal D/C sur GPIO2. Ne modifiez pas ce câblage : GPIO5 sert maintenant au CS/LOAD du MAX7219. Le capteur de niveau d’eau reste sur GPIO39, une entrée uniquement.

**Avant le téléversement :** les modules couveuse pilotent les sorties chauffage (GPIO25), ventilateur (GPIO26), humidificateur (GPIO27), pompe (GPIO17) et moteur (GPIO32/33), selon les capteurs et les réglages enregistrés. Vérifie le câblage, les relais et les sécurités avant de connecter des charges réelles.

Le module réseau Cloud attend une API REST et des identifiants `CLOUD_*` distincts de la liaison MQTT de la matrice. Sans cette configuration et sans capteur fonctionnel, le tableau de bord n’affiche pas de mesures simulées : il indique qu’aucune donnée réelle n’est disponible.
