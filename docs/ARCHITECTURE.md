# Architecture IoT — hors ligne / en ligne, MASTER / SLAVE, multi-utilisateurs

**Principe directeur :** chaque couveuse se régule seule. Le réseau ne sert qu'à observer, piloter à distance et archiver. Aucune panne réseau (radio, Wi‑Fi, Internet, serveur, MASTER) ne peut arrêter le chauffage, l'humidification ou le retournement.

```
 Navigateur ──HTTPS──► API Vercel ──► PostgreSQL (RLS par compte)
                          ▲
                          │ POST /gateway/sync (toutes les 5 s, clé propre au MASTER)
                          │
                    ┌─────┴─────┐   ESP-NOW (HMAC-SHA256, anti-rejeu)    ┌─────────┐
                    │  MASTER   │◄──────────────────────────────────────►│ SLAVE 1 │ …  (19 max)
                    │ couveuse  │                                        │ couveuse│
                    └─────┬─────┘                                        └────┬────┘
                          │ point d'accès local + page web                    │ point d'accès local + page web
                     téléphone (hors ligne)                              téléphone (hors ligne)
```

Un seul firmware, téléversé à l'identique sur toutes les couveuses (`pio run -t upload` dans `firmware/`) : **le rôle n'est jamais fixé au téléversement**. Une couveuse neuve démarre « à configurer » (radio ESP-NOW et Wi-Fi Internet inactifs, point d'accès ouvert) ; son rôle est choisi à l'installation par l'assistant **« Ajouter une couveuse »** de l'application (APK / Desktop, accessible aussi depuis la page Équipements du Cloud) ou par le portail de secours, puis mémorisé en NVS (`firmware/src/identity.cpp`). Une installation peut compter **plusieurs MASTER**, avec ou sans SLAVE.

| | MASTER | SLAVE |
|---|---|---|
| Régulation locale, écran, alarmes | oui | oui |
| Journal flash des mesures (1/min, 40 h) | oui | oui |
| Point d'accès + page web locale | oui (pilote aussi ses SLAVES) | oui (sa couveuse) |
| Wi‑Fi Internet | oui | **jamais** (sa radio suit le canal du MASTER) |
| Synchronisation serveur | oui (`gateway_link.cpp`) | non, via le MASTER |

## Code

| Fichier | Rôle |
|---|---|
| `firmware/src/core/` | Cœur **portable**, sans Arduino, testé sur l'ordinateur (`firmware/host_tests/`). |
| `firmware/src/core/sha256.*` | SHA‑256 / HMAC‑SHA256 (vecteurs FIPS 180‑2 / RFC 4231). |
| `firmware/src/core/mesh_protocol.*` | Trames ESP‑NOW, codecs, anti-rejeu, noms des commandes (identiques à l'API). |
| `firmware/src/core/record_ring.*` | Journal flash en anneau, résistant aux coupures de courant. |
| `firmware/src/core/mesh_nodes.*` | Logique `MasterCore` / `SlaveCore` : relais, garde des données, commandes. |
| `firmware/src/core/sync_json.*` | JSON de `/gateway/sync` (format vérifié contre le vrai backend). |
| `firmware/src/commands.*` | Exécution **unifiée** des commandes sur la couveuse locale (serveur, MASTER, page locale). |
| `firmware/src/identity.*` | Identité de la couveuse (numéro CLOUD_INCUBATOR_ID, nom, rôle, clé de synchronisation créée par la carte) en NVS. |
| `firmware/src/mesh_link.*` | Couche ESP32 : ESP‑NOW, LittleFS, horloge, canal radio, organisation MASTER/SLAVE persistante, page d'état. |
| `firmware/src/gateway_link.*` | MASTER : tâche HTTPS de synchronisation (n'arrête jamais la régulation). |
| `firmware/src/net.cpp` | Point d'accès local, API locale (dont `/api/modules`, `/api/identity`, `/api/role`, `/api/online`), portail de secours, OTA. |
| `software/src/pages/offline/` | Plateforme OFFLINE (APK / Desktop) : supervision locale, organisation (page Équipements), plusieurs MASTER. |
| `software/electron/` | Logiciel Desktop : processus principal, ponts `preload*.cjs`, liste blanche de navigation (`policy.cjs`). |
| `software/server/gateway.js` | Endpoint `/gateway/sync` (dont la présentation des couveuses sans compte). |
| `software/server/claim.js` | Ajout d'une couveuse à un compte par son numéro (`POST /devices/claim`, premier compte propriétaire). |
| `software/server/userRoutes.js` | Routes utilisateur (toutes filtrées par propriétaire). |
| `software/server/schema.js`, `db.js` | Schéma, migrations versionnées, RLS, `withTenant`. |

## Protocole MASTER ↔ SLAVE (ESP‑NOW)

- **Trame** (≤ 250 o) : en-tête 16 o (type, boot émetteur, boot destinataire en écho, séquence) + charge + étiquette HMAC‑SHA256 tronquée à 16 o, calculée sur la trame **et les adresses MAC source et destination** : une trame modifiée, forgée sans la clé, ou détournée vers un autre module est rejetée.
- **Identifiant logique** : chaque couveuse est désignée par son `CLOUD_INCUBATOR_ID` (UUID) : un UUID généré aléatoirement au premier démarrage, ou un ID saisi en local (reprise du numéro d'une carte remplacée). Il est mémorisé en NVS et n'est jamais compilé dans le firmware. L'adresse MAC ne sert qu'en interne, à l'adressage ESP‑NOW ; l'utilisateur ne la saisit jamais.
- **Détection** : chaque module diffuse une annonce authentifiée (`Announce`, toutes les 3 s) : ID, nom, rôle, MASTER éventuel, nombre de SLAVES, firmware. Le MASTER liste les couveuses détectées (`GET /api/modules`).
- **Organisation (locale uniquement)** : depuis la plateforme OFFLINE ou le portail, le MASTER envoie `Assign` (associer, retirer, passer MASTER, identifier) à la couveuse **désignée par son ID** ; elle vérifie que l'ID visé est bien le sien, enregistre l'association en NVS et répond `AssignAck`. Le mot de passe de maintenance est exigé. Assistant d'installation : un SLAVE configuré avec le MASTER choisi par l'utilisateur annonce l'identifiant de ce MASTER tant qu'il est libre, et **ce MASTER seul** l'associe (même `Assign` / `AssignAck`) ; la demande est oubliée dès la première association ou le premier retrait. En dehors de ce choix explicite, une couveuse non associée n'adopte **jamais** de MASTER d'elle-même ; une couveuse associée n'accepte les balises et les retraits que de son MASTER. Le MASTER mémorise ses SLAVES en NVS : l'organisation survit aux redémarrages.
- **Unicité** : un ID annoncé par deux modules est signalé « en double » et toute association de cet ID est bloquée (générer un nouvel ID sur l'un d'eux). Un SLAVE qui se croit encore associé à un MASTER qui l'a retiré est libéré automatiquement ; un SLAVE repris par un autre MASTER disparaît de l'ancien.
- **Côté serveur** : le MASTER est reconnu par la clé qu'il a créée lui-même. Clé inconnue : il attend qu'un compte saisisse son numéro (le premier compte en devient propriétaire, voir `software/server/claim.js`). Ensuite, chaque nœud du corps de synchronisation porte son `id`. Une couveuse inconnue du compte est créée automatiquement ; un ID déjà utilisé par un autre compte ou un autre module est refusé (`rejected_nodes` + événement de sécurité). Les relations MASTER/SLAVE affichées dans le Cloud sont celles déclarées par le MASTER : aucune association manuelle côté Cloud.
- **Modules non autorisés** : sans la clé, aucune trame n'est acceptée ; deux installations voisines (clés différentes) s'ignorent (testé).
- **Anti-rejeu** : chaque démarrage tire un identifiant aléatoire ; une trame unicast doit reprendre le démarrage **courant** du destinataire et avoir une séquence croissante. Une trame enregistrée puis rejouée est refusée, même après redémarrage. L'heure d'une balise (non protégée par l'écho) ne corrige une horloge déjà valide que si ce démarrage du MASTER a été authentifié par une trame unicast.
- **Hors ligne** : SLAVE hors ligne après 15 s sans trame ; MASTER perdu après 10 s sans balise → le SLAVE balaie les canaux pour retrouver **son** MASTER (sauf si un téléphone est connecté à son point d'accès) et retient le dernier canal en NVS.
- **Limite** : 20 pairs ESP‑NOW → 19 SLAVES par MASTER.

### Garde des mesures (aucune perte, aucun doublon)

1. Chaque module écrit une mesure par minute dans **son** journal flash (`/journal.bin`, LittleFS, 2400 mesures ≈ 40 h), avec ou sans réseau.
2. Quand le MASTER signale qu'il joint le serveur, le SLAVE envoie ses mesures par rafales (`Records`), chaque trame déclarant la séquence qui la précède : le MASTER refuse tout trou non déclaré (trame perdue) et ne relaie que des lots contigus.
3. Le MASTER les transmet au serveur avec les siennes ; **ce n'est qu'après l'accusé du serveur** qu'il envoie `RecordsAck` et que le SLAVE les oublie.
4. Le serveur dédoublonne sur (module, journal, séquence) : renvois après réponse perdue, redémarrage du MASTER ou accusé radio perdu sont sans effet. Un identifiant de journal aléatoire évite toute confusion après effacement de la flash.
5. Journal plein (coupure > 40 h) : les plus anciennes mesures non transmises sont écrasées et **comptées** (`lost`, affiché sur la page locale) — jamais silencieusement.
6. Mesure prise avant toute synchronisation de l'heure : marquée `tv:false`, stockée à l'heure de réception avec `time_estimated`.

### Commandes

États : `pending` → `delivered` (transmise au MASTER) → `received` (reçue par le module) → `executing` → `acknowledged` | `failed` | `expired`.

- Le MASTER retransmet au SLAVE jusqu'à obtenir un état final ; le SLAVE n'exécute qu'une fois (cache d'identifiants) et renvoie l'état mémorisé aux retransmissions.
- Le retournement passe par `executing` et n'est `acknowledged` qu'à la butée de fin de course (ou `failed` si le moteur n'y arrive pas).
- Commandes urgentes (`turning_motor`, `pump`) : abandonnées si le module reste injoignable 60 s (jamais exécutées en retard) ; côté serveur, expirées après 5 min sans transmission.
- MASTER redémarré entre « reçue » et le résultat : le serveur ré-interroge (`poll`) ; le module renvoie son état, et un module qui ne connaît plus la commande répond « résultat perdu » **sans l'exécuter**.
- Commandes simultanées : livrées une seule fois chacune (`FOR UPDATE SKIP LOCKED`), dans l'ordre de création, à la bonne cible (module figé à la création ; si le module est réassigné à une autre couveuse, la commande expire au lieu d'être mal routée).
- Les valeurs sont validées deux fois avec les mêmes règles (API et module) ; un refus indique la raison (`Phase automatique active`, `Équipement absent sur ce module`…).

## Multi-utilisateurs : isolation

- Toute requête utilisateur s'exécute dans `withTenant(user.id)` : transaction, `SET LOCAL ROLE couveuse_tenant` (rôle sans BYPASSRLS) et `app.user_id`. Les politiques RLS **forcées** filtrent `incubators`, `devices`, profils et toutes les tables enfants : même une requête sans `WHERE` ne voit que le compte courant (testé). Les routes vérifient en plus la propriété (404 pour les données d'autrui).
- Les identifiants envoyés par le navigateur ne donnent jamais accès à eux seuls : couveuse, module et commande sont résolus côté serveur dans le contexte du compte.
- Le MASTER s'authentifie avec **sa** clé (32 octets aléatoires, stockée hachée SHA‑256 et retrouvée par cette empreinte, révocable par rotation). Le compte et la couveuse sont déduits de la clé, jamais de la requête ; l'adresse interne relevée au premier contact est ensuite vérifiée.
- Traçabilité : chaque mesure porte compte (via la couveuse), couveuse, module (`device_id`), journal, séquence, horodatage d'origine et réception ; vue `telemetry_measurements` (security_invoker).

## Scénarios

| Scénario | Comportement |
|---|---|
| A. Internet OK | MASTER synchronise toutes les 5 s ; temps réel, journal et commandes circulent. |
| B. Internet coupé | Toutes les couveuses régulent et journalisent ; pages locales actives ; le MASTER pilote ses SLAVES localement ; l'interface web affiche « MASTER hors ligne ». |
| C. Retour d'Internet | Rattrapage automatique du journal (1 s/cycle), sans doublon ; commandes en attente livrées ; actions urgentes trop anciennes expirées. |
| D. SLAVE déconnecté | Il continue seul et journalise ; « Module hors ligne » côté web ; rattrapage à la reconnexion. |
| E. MASTER en panne / redémarré | Les SLAVES continuent seuls et gardent leurs mesures ; au retour, reprise sans perte ni doublon ; commandes en cours ré-interrogées sans ré-exécution. |

## Tests

| Commande | Contenu |
|---|---|
| `firmware/host_tests/run.sh` | Cœur firmware sous ASan/UBSan : vecteurs crypto, trames, rejeu, journal (coupure pendant écriture, corruption, débordement), simulation 1 MASTER + 3 SLAVES avec 20 % de pertes radio et 10 % de réponses HTTP perdues (coupure Internet 2 h, redémarrages MASTER et SLAVE, commandes simultanées, attaques), deux installations voisines. `SEED=n` pour varier les tirages. Génère la fixture du test de contrat. |
| `TEST_DATABASE_URL=… npx vitest run` (dans `software/`) | Multi-utilisateurs (RLS réelle), passerelle, commandes, contrat firmware ↔ API sur le corps exact produit par le firmware. |
| `pio run` (dans `firmware/`) | Compilation du firmware unique (environnement `couveuse`). |
| `npx vitest run src electron` (dans `software/`) | Plateforme OFFLINE (modèle local, identifiants), liste blanche de navigation Desktop. |
| `node software/scripts/esp-sim.mjs --masters 2 --free 3 --duplicate 1 --new 1` | Installation simulée (plusieurs MASTER, couveuses libres, ID en double, couveuses neuves « à configurer ») pour la plateforme OFFLINE, l'assistant d'installation et le portail. |

**Non vérifié sur matériel** : portée et fiabilité ESP‑NOW réelles, cohabitation ESP‑NOW / point d'accès / Wi‑Fi Internet sur la même radio (changement de canal du routeur), endurance de la flash (≈ 2 écritures de bloc LittleFS par minute), timings moteur réels, consommation mémoire TLS en charge. Ces points doivent être validés sur les cartes avant mise en service.

## Mise en service

Guide pas à pas pour l'utilisateur : [`docs/GUIDE-AJOUTER-COUVEUSE.md`](GUIDE-AJOUTER-COUVEUSE.md). Côté technique, voir `software/API-DEPLOYMENT.md` (« Connecter le firmware »). En résumé : même clé d'installation (`MESH_KEY_HEX` ou saisie locale) sur toutes les couveuses ; flasher le même firmware ; avec l'assistant « Ajouter une couveuse », choisir sur place le rôle de chaque couveuse (MASTER, ou SLAVE d'un MASTER choisi) ; pour la synchronisation Cloud, activer chaque MASTER dans la page Équipements du Cloud (par son ID) et saisir la clé obtenue en local. Backend et firmware doivent être déployés ensemble (l'ancien protocole répond 410 ; les associations faites par adresse MAC dans une version antérieure sont à refaire).
