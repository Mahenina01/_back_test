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

Un seul firmware, deux rôles choisis à la compilation (`src/node_role.h`) :

| | MASTER (`pio run -e master`) | SLAVE (`pio run -e slave`) |
|---|---|---|
| Régulation locale, écran, alarmes | oui | oui |
| Journal flash des mesures (1/min, 40 h) | oui | oui |
| Point d'accès + page web locale | oui (pilote aussi ses SLAVES) | oui (sa couveuse) |
| Wi‑Fi Internet | oui | **jamais** (sa radio suit le canal du MASTER) |
| Synchronisation serveur | oui (`gateway_link.cpp`) | non, via le MASTER |

## Code

| Fichier | Rôle |
|---|---|
| `src/core/` | Cœur **portable**, sans Arduino, testé sur l'ordinateur (`host_tests/`). |
| `src/core/sha256.*` | SHA‑256 / HMAC‑SHA256 (vecteurs FIPS 180‑2 / RFC 4231). |
| `src/core/mesh_protocol.*` | Trames ESP‑NOW, codecs, anti-rejeu, noms des commandes (identiques à l'API). |
| `src/core/record_ring.*` | Journal flash en anneau, résistant aux coupures de courant. |
| `src/core/mesh_nodes.*` | Logique `MasterCore` / `SlaveCore` : relais, garde des données, commandes. |
| `src/core/sync_json.*` | JSON de `/gateway/sync` (format vérifié contre le vrai backend). |
| `src/commands.*` | Exécution **unifiée** des commandes sur la couveuse locale (serveur, MASTER, page locale). |
| `src/mesh_link.*` | Couche ESP32 : ESP‑NOW, LittleFS, horloge, canal radio, page d'état. |
| `src/gateway_link.*` | MASTER : tâche HTTPS de synchronisation (n'arrête jamais la régulation). |
| `src/net.cpp` | Point d'accès local, page web, OTA. |
| `web/server/gateway.js` | Endpoint `/gateway/sync`. |
| `web/server/userRoutes.js` | Routes utilisateur (toutes filtrées par propriétaire). |
| `web/server/schema.js`, `db.js` | Schéma, migrations versionnées, RLS, `withTenant`. |

## Protocole MASTER ↔ SLAVE (ESP‑NOW)

- **Trame** (≤ 250 o) : en-tête 16 o (type, boot émetteur, boot destinataire en écho, séquence) + charge + étiquette HMAC‑SHA256 tronquée à 16 o, calculée sur la trame **et les adresses MAC source et destination** : une trame modifiée, forgée sans la clé, ou détournée vers un autre module est rejetée.
- **Identifiants uniques** : adresse MAC station de chaque ESP32 (= `hardware_id` en base).
- **Découverte / association** : le MASTER diffuse une balise toutes les 2 s (heure, canal, état Internet). Un SLAVE adopte le premier MASTER portant la même clé réseau (`MESH_KEY_HEX`) — ou uniquement `MESH_MASTER_MAC` s'il est fixé — et ne change de MASTER qu'après 60 s sans nouvelles du sien. Côté serveur, un SLAVE annoncé est rattaché au compte du MASTER, sauf si sa MAC appartient déjà à un autre compte (refus + événement de sécurité).
- **Modules non autorisés** : sans la clé, aucune trame n'est acceptée ; deux installations voisines (clés différentes) s'ignorent (testé).
- **Anti-rejeu** : chaque démarrage tire un identifiant aléatoire ; une trame unicast doit reprendre le démarrage **courant** du destinataire et avoir une séquence croissante. Une trame enregistrée puis rejouée est refusée, même après redémarrage. L'heure d'une balise (non protégée par l'écho) ne corrige une horloge déjà valide que si ce démarrage du MASTER a été authentifié par une trame unicast.
- **Hors ligne** : SLAVE hors ligne après 15 s sans trame ; MASTER perdu après 10 s sans balise → le SLAVE balaie les canaux (sauf si un téléphone est connecté à son point d'accès) et retient le dernier canal en NVS.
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
- Commandes simultanées : livrées une seule fois chacune (`FOR UPDATE SKIP LOCKED`), dans l'ordre de création, à la bonne cible (MAC figée à la création ; si le module est réassigné à une autre couveuse, la commande expire au lieu d'être mal routée).
- Les valeurs sont validées deux fois avec les mêmes règles (API et module) ; un refus indique la raison (`Phase automatique active`, `Équipement absent sur ce module`…).

## Multi-utilisateurs : isolation

- Toute requête utilisateur s'exécute dans `withTenant(user.id)` : transaction, `SET LOCAL ROLE couveuse_tenant` (rôle sans BYPASSRLS) et `app.user_id`. Les politiques RLS **forcées** filtrent `incubators`, `devices`, profils et toutes les tables enfants : même une requête sans `WHERE` ne voit que le compte courant (testé). Les routes vérifient en plus la propriété (404 pour les données d'autrui).
- Les identifiants envoyés par le navigateur ne donnent jamais accès à eux seuls : couveuse, module et commande sont résolus côté serveur dans le contexte du compte.
- Le MASTER s'authentifie avec **sa** clé (32 octets aléatoires, stockée hachée SHA‑256, comparée en temps constant, révocable par rotation). Le compte est déduit de la clé, jamais de la requête.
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
| `./host_tests/run.sh` | Cœur firmware sous ASan/UBSan : vecteurs crypto, trames, rejeu, journal (coupure pendant écriture, corruption, débordement), simulation 1 MASTER + 3 SLAVES avec 20 % de pertes radio et 10 % de réponses HTTP perdues (coupure Internet 2 h, redémarrages MASTER et SLAVE, commandes simultanées, attaques), deux installations voisines. `SEED=n` pour varier les tirages. Génère la fixture du test de contrat. |
| `TEST_DATABASE_URL=… npx vitest run` (dans `web/`) | Multi-utilisateurs (RLS réelle), passerelle, commandes, contrat firmware ↔ API sur le corps exact produit par le firmware. |
| `pio run -e master` / `-e slave` | Compilation des deux rôles. |

**Non vérifié sur matériel** : portée et fiabilité ESP‑NOW réelles, cohabitation ESP‑NOW / point d'accès / Wi‑Fi Internet sur la même radio (changement de canal du routeur), endurance de la flash (≈ 2 écritures de bloc LittleFS par minute), timings moteur réels, consommation mémoire TLS en charge. Ces points doivent être validés sur les cartes avant mise en service.

## Mise en service

Voir `web/API-DEPLOYMENT.md` (« Connecter le firmware »). En résumé : enregistrer le MASTER dans la page Équipements, copier sa clé dans `CLOUD_DEVICE_KEY`, définir `MESH_KEY_HEX` et `LOCAL_AP_PASSWORD` dans `include/secrets.h`, flasher `-e master` puis `-e slave`, associer chaque SLAVE à sa couveuse. Backend et firmware doivent être déployés ensemble (l'ancien protocole répond 410).
