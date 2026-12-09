# API et déploiement Vercel

L’application utilise l’API REST du projet pour les comptes, les couveuses, les cycles, l’historique et les commandes. EMQX reste le broker MQTT ; ses identifiants ne sont pas les comptes de l’application.

## Préparer PostgreSQL

1. Créez une base PostgreSQL sur Neon et utilisez de préférence sa chaîne de connexion avec pooling.
2. Dans Vercel, ouvrez le projet `esp32-led-control-sage`, vérifiez que **Root Directory** est `web`, puis allez dans **Settings → Environment Variables**.
3. Ajoutez les variables ci-dessous pour **Production**. Ajoutez-les aussi à **Preview** si vous utilisez les déploiements de prévisualisation.

| Variable | Valeur |
| --- | --- |
| `DATABASE_URL` | Chaîne de connexion PostgreSQL Neon, gardée secrète |
| `JWT_SECRET` | Valeur aléatoire secrète d’au moins 32 caractères |
| `BOOTSTRAP_ADMIN_EMAIL` | Adresse du compte administrateur initial |
| `BOOTSTRAP_ADMIN_PASSWORD` | Mot de passe administrateur initial, au moins 8 caractères |
| `APP_ORIGIN` | `https://esp32-led-control-sage.vercel.app` |

L’API de production utilise automatiquement `/api` sur le même domaine; aucune variable `VITE_API_URL` n’est nécessaire. Ne mettez aucune valeur secrète dans le code ou dans une variable `VITE_*`. Les variables `BOOTSTRAP_ADMIN_*` créent le compte admin lors de la première initialisation de la base. Pour changer le mot de passe ensuite, utilisez une procédure de réinitialisation dédiée plutôt que de compter sur ces variables.

4. Enregistrez les variables puis lancez un nouveau déploiement **Production**. La base et ses tables sont initialisées lors de la première requête API.
5. Testez `https://esp32-led-control-sage.vercel.app/api?path=health`. Une réponse `{"status":"ok"}` confirme que l’API et PostgreSQL répondent.

## Connecter le firmware (MASTER / SLAVE)

Architecture complète, scénarios hors ligne et sécurité : [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md).

Chaque couveuse est identifiée par son **numéro** (`CLOUD_INCUBATOR_ID`, UUID créé aléatoirement par la carte à son premier démarrage et gardé en NVS, ou saisi en local). Il n’est plus compilé dans le firmware : un numéro commun à toutes les cartes ne pourrait ni les distinguer ni rester secret. Aucune adresse MAC n’est à saisir.

1. `firmware/include/secrets.h` : `MESH_KEY_HEX` (`openssl rand -hex 32`, identique sur toutes les couveuses d’une installation, différente pour chaque installation — ou saisie en local) et `LOCAL_AP_PASSWORD`, `MAINTENANCE_PASSWORD`.
2. Flashez le même firmware sur toutes les couveuses (`cd firmware && pio run -t upload`). Le rôle n’est pas fixé au téléversement : une couveuse neuve démarre « à configurer » et ouvre son point d’accès.
3. **Installation et organisation (en local uniquement)** : application → *Ajouter une couveuse* (assistant : nom, rôle MASTER ou SLAVE d’un MASTER choisi, clé d’installation, Wi-Fi de la ferme pour un MASTER ; le SLAVE est associé automatiquement par le MASTER choisi). Réorganisation ensuite : *Connexion au MASTER* (un ou plusieurs MASTER), puis *Équipements* : les couveuses détectées par radio sont listées avec leur ID ; *Associer*, *Retirer*, *Identifier* (bip), *Rôle MASTER*. Le mot de passe de maintenance est demandé. Le portail de secours du module (`http://192.168.4.1`, onglet MASTER / SLAVE) offre les mêmes actions.
4. **Mise en ligne, sans clé à copier** : application hors ligne → *Mode en ligne* (Wi-Fi de la ferme). Le MASTER crée lui-même sa clé (64 caractères hexadécimaux, gardée en NVS, conservée après une remise à l’état d’usine) et se présente au serveur avec son numéro : `/gateway/sync` répond `claimed: false` et note la couveuse dans `unclaimed_gateways` (table hors RLS, jamais lisible par le rôle locataire). Rien d’autre n’est enregistré ; la couveuse garde son journal. Dans l’espace en ligne, *Ajouter une couveuse* → numéro (`POST /api/devices/claim`, limité à 20 essais / 15 min par adresse) : la couveuse doit avoir été vue il y a moins de 2 min ; **le premier compte qui saisit le numéro en devient propriétaire**, les autres reçoivent 409. Le numéro d’un SLAVE ajoute tout son groupe. La synchronisation suivante est authentifiée par la clé : les SLAVES apparaissent automatiquement, le journal est transmis. *Retirer du compte* (Équipements) supprime la clé mais garde la couveuse réservée au compte ; *Supprimer* (Mes couveuses) libère un MASTER. Les anciennes clés générées par le compte (`POST /api/devices`) restent acceptées pour les couveuses déjà installées ; l’ancienne clé globale `DEVICE_API_KEY` n’est plus acceptée.

**Attention : `firmware/src/cloud_secrets.h` est actuellement suivi par Git** ; ne le poussez pas sur un dépôt public. Pour HTTPS, `CLOUD_ROOT_CA` doit contenir le certificat PEM de l’autorité racine du domaine Vercel ; le firmware refuse la connexion HTTPS sans lui (ne désactivez pas la validation TLS).

**Déploiement simultané obligatoire** : les anciennes routes appareil (`/telemetry/readings`, `/commands/pending`, `/commands/<id>/ack`) répondent désormais 410. Un firmware ≤ 0.3 ne remonte plus rien tant qu’il n’est pas reflashé en 0.5 (la régulation locale, elle, continue).

**Isolation des comptes (RLS)** : l’API exécute toutes les requêtes utilisateur sous le rôle PostgreSQL `couveuse_tenant` (sans BYPASSRLS), créé par la migration. `GET /api/health` indique `"rls":"enforced"`. Si le rôle de connexion ne peut pas créer/endosser ce rôle (certains hébergeurs), `/health` renvoie `"rls":"bypassed"` et l’isolation repose alors uniquement sur les filtres applicatifs (toujours présents) : créez le rôle manuellement (`CREATE ROLE couveuse_tenant NOLOGIN; GRANT couveuse_tenant TO <rôle de connexion>;`).

La LED de diagnostic sur GPIO17 est commandée directement par MQTT, sans passer par l’API : l’interface publie une commande JSON sur `esp32-devkit-v1/commands/debug-led`, et l’ESP32 publie l’état confirmé sur `esp32-devkit-v1/state/debug-led`. Le navigateur s’abonne aussi à `esp32-devkit-v1/status` pour l’état de connexion.

Les autres données cloud et commandes applicatives utilisent l’API HTTPS. `CLOUD_ROOT_CA` sert à vérifier le certificat TLS de Vercel pour ce lien; elle n’est pas nécessaire à la commande LED via MQTT. Dans EMQX, limitez les permissions du compte navigateur à publier la commande de la LED et à lire son état ainsi que le statut. N’utilisez pas de compte administrateur EMQX dans les variables `VITE_*`, car elles sont visibles depuis le navigateur.

## Contrat firmware ↔ API

Un seul endpoint appareil : `POST /gateway/sync` (MASTER, toutes les 5 s ; 1 s pendant un rattrapage), en-têtes `X-Device-Key` (clé créée par le MASTER ; connue : identifie le compte, inconnue : couveuse en attente d’ajout, réponse `claimed: false`), `X-Incubator-Id` (son numéro, CLOUD_INCUBATOR_ID) et `X-Device-Id` (adresse interne, relevée au premier contact puis vérifiée). Le corps est construit par `firmware/src/core/sync_json.cpp` ; ce format exact est vérifié contre le backend par `software/server/firmware-contract.test.js`.

- `nodes` : état de chaque couveuse (`id` = CLOUD_INCUBATOR_ID, `name`, `hw` interne, `role`, `online`, `last_seen_s`, `live` = mesure temps réel). Une couveuse inconnue est créée dans le compte du MASTER ; un ID appartenant à un autre compte ou déjà porté par un autre module est refusé (`rejected_nodes`).
- `records` : journal horodaté (`hw`, `j` journal, `s` séquence, `t` heure, `tv` heure fiable + champs de mesure). Idempotent sur (module, journal, séquence) ; `records_ack` confirme le lot, et ce n’est qu’après cet accusé que les modules effacent leurs mesures.
- `updates` : états des commandes (`received`, `executing`, `acknowledged`, `failed` + `detail`). Les états ne régressent jamais.
- Réponse : `server_time`, `claimed`, `commands` (`id`, `hw` cible, `actuator`, `action`, `poll`). `claimed: false` : rien n’est accusé (`records_ack: 0`), le MASTER se représente toutes les 10 s sans journal et ses SLAVES gardent le leur. 409 : numéro déjà présenté par une autre carte (autre clé).

**Commandes** — `pending` → `delivered` (transmise au MASTER) → `received` (reçue par le module) → `executing` → `acknowledged` | `failed` | `expired`. Une commande n’est jamais « exécutée » parce que le serveur l’a envoyée : seul le module la confirme.

- Relivraison au MASTER après 30 s sans nouvelles (5 fois au maximum) ; ré-interrogation (`poll: true`) d’une commande reçue restée 60 s sans résultat — le module renvoie l’état mémorisé et **ne ré-exécute jamais** une commande d’interrogation.
- `turning_motor` et `pump` non transmis sous 5 min expirent au lieu d’être exécutés en retard. Une commande ciblant un module réassigné à une autre couveuse expire.
- Le module valide la valeur avec les mêmes règles que l’API (`temp_setpoint` 30–40, `hum_setpoint` 30–90, etc.) ; un réglage refusé indique la raison (`Phase automatique active`, `Équipement absent sur ce module`...).

## Mise à jour OTA (point d’accès local)

L’OTA n’est activée que si `OTA_PASSWORD` est défini dans `firmware/include/secrets.h`. Pendant un téléversement, le chauffage, l’humidificateur et le moteur sont mis hors tension.

## Applications Android et Desktop

Les deux embarquent le même bundle local (`npm run build:app` → `dist-app/`) : choix de plateforme, plateforme **OFFLINE** complète (sans Internet), et ouverture de la plateforme **ONLINE** (site Cloud) dans l’application.

- **Android (APK)** : `npm run build:app && npx cap sync android`, puis Android Studio (le Cloud et le portail s’ouvrent dans une WebView isolée, sans pont natif).
- **Desktop (Electron)** : `npm run dev:desktop` (essai) ; `npm run build:desktop` (installateurs dans `software/release/` : AppImage, NSIS, DMG selon le système de build). URL du Cloud : variable `COUVEUSE_CLOUD_URL` (défaut : production).
  - Processus principal (`electron/main.cjs`) séparé des pages ; renderers en `contextIsolation`, `sandbox`, **sans `nodeIntegration`** ; le bundle local est servi par `app://couveuse` avec une CSP stricte.
  - Pont minimal (`preload.cjs`) : ouvrir le Cloud, revenir au choix de plateforme, ouvrir un portail ; le site Cloud distant n’a que « revenir au choix de plateforme » (`preload-cloud.cjs`), dans une session séparée.
  - Liste blanche (`electron/policy.cjs`, testée) : le Cloud ne navigue que sur son origine HTTPS ; la plateforme OFFLINE et le portail ne joignent que le réseau local ; nouvelles fenêtres refusées (liens https externes ouverts dans le navigateur du système) ; `<webview>` interdit ; autorisations refusées sauf réseau local / presse-papiers.
  - Paquet : `asar` avec vérification d’intégrité, fusibles Electron (`runAsNode`, `NODE_OPTIONS`, `--inspect` désactivés).
