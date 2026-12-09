# Guide d'utilisation : ajouter une couveuse

Ce guide explique comment installer une couveuse et choisir son rôle : **MASTER** ou **SLAVE**.

> **Le rôle ne dépend pas du firmware téléversé.** Toutes les couveuses reçoivent exactement le même firmware. Une couveuse neuve démarre **« À CONFIGURER »**. On choisit ensuite son rôle dans l'application, avec l'assistant **« Ajouter une couveuse »**, sur le modèle de l'assistant « Installer un module » du système domotique.

---

## 1. Ce qu'il faut savoir avant de commencer

| Terme | Signification |
|---|---|
| **Couveuse** | L'appareil complet : carte ESP32, capteurs, écran. Chaque couveuse se régule seule, avec ou sans réseau. |
| **MASTER** | Couveuse qui regroupe d'autres couveuses (ses SLAVES) par radio. Elle peut aussi se connecter au Wi-Fi de la ferme et au Cloud. Elle couve ses propres œufs et peut fonctionner sans SLAVE. |
| **SLAVE** | Couveuse reliée par radio (ESP-NOW) à un MASTER. Elle n'utilise jamais Internet : c'est son MASTER qui la relaie. |
| **À configurer** | Couveuse neuve dont le rôle n'est pas encore choisi. Son point d'accès Wi-Fi est ouvert et elle attend l'assistant. |
| **Identifiant (ID)** | Le `CLOUD_INCUBATOR_ID` de la couveuse, par exemple `6f233a97-67ce-4c74-af1b-8c79fe37877a`. C'est lui qui la désigne partout ; on l'abrège en `ID 6f233a97`. Vous n'avez jamais d'adresse MAC à saisir. |
| **Clé de l'installation** | Clé secrète de 64 caractères, **identique sur toutes les couveuses d'une installation**. Sans elle, un MASTER et ses SLAVES ne se reconnaissent pas. L'assistant la génère pour votre premier MASTER, puis la mémorise sur votre téléphone ou ordinateur pour les couveuses suivantes. |
| **Mot de passe de maintenance** | Demandé pour toute modification. Sur une couveuse neuve, c'est le mot de passe de son point d'accès, sauf si `MAINTENANCE_PASSWORD` a été défini dans le firmware. |

Ce qu'il faut avoir sous la main :
- L'**application Smart Incubator** : l'APK Android ou le logiciel Desktop. Un navigateur ne peut pas configurer une couveuse depuis le site Cloud en HTTPS.
- Le **mot de passe du point d'accès** des couveuses (`LOCAL_AP_PASSWORD`, par défaut `couveuse123`).
- Pour un MASTER relié à Internet : le **nom et le mot de passe du Wi-Fi de la ferme**.

Limites de l'organisation :
- Une installation peut avoir **plusieurs MASTER**.
- Un MASTER accepte **19 SLAVES au maximum**.

---

## 2. Téléverser le firmware (une fois par carte)

La commande est la même pour toutes les couveuses :

```
cd firmware
pio run -t upload
```

Il n'y a plus d'environnement `master` ou `slave`.

Après le téléversement, l'écran *Système* affiche `A CONFIGURER xxxxxxxx`, où `xxxxxxxx` est le début de l'ID. Le point d'accès **`Couveuse-ESP32-XXXX`** est alors ouvert ; XXXX est propre à chaque couveuse.

---

## 3. Ouvrir l'assistant « Ajouter une couveuse »

Plusieurs chemins mènent au même assistant :

- **Écran de choix de la plateforme** : bouton *Ajouter une couveuse*.
- **Mode OFFLINE** : menu *Configuration → Ajouter une couveuse*, ou bouton *Ajouter une couveuse* de la page *Équipements*.
- **Mode ONLINE (Cloud)** : page *Équipements → Ajouter une couveuse*.
  - Dans le logiciel Desktop, le bouton *Ouvrir l'assistant de l'application* y mène directement. Le menu *Application → Ajouter une couveuse* aussi.
  - Sur Android, fermez le Cloud (*Changer de mode*), puis choisissez *Ajouter une couveuse*.

L'assistant suit ces étapes :

**Couveuse → Alimentation → Connexion → Wi-Fi (MASTER) → Configuration → Retour → Terminé**

Si l'application se recharge pendant l'installation (changement de Wi-Fi, par exemple), l'assistant reprend à l'étape en cours. Les mots de passe, eux, ne sont jamais conservés : il les redemande.

---

## 4. Installer un MASTER

Commencez toujours par le MASTER : les SLAVES s'y rattachent ensuite.

1. **Couveuse**
   - **Nom** : par exemple « Bâtiment A » (24 caractères au maximum).
   - **Rôle** : choisissez **MASTER**.
   - **Clé de l'installation** : pour votre premier MASTER, cliquez **Générer une clé**. **Notez-la** si vous configurerez des couveuses depuis un autre appareil. Si vous avez déjà une installation, collez sa clé.
   - **Synchronisation Cloud** (facultatif) : collez l'identifiant et la clé préparés dans le Cloud (voir §6). Vous pouvez aussi le faire plus tard.
2. **Alimentation** : allumez la couveuse.
3. **Connexion**
   - Dans les réglages Wi-Fi du téléphone, connectez-vous à `Couveuse-ESP32-XXXX`, puis revenez dans l'application.
   - La couveuse apparaît automatiquement, avec son nom, son ID et le badge *À configurer*.
   - Saisissez le **mot de passe de maintenance**, puis **Suivant**.
   - Si l'assistant affiche « … est déjà un MASTER enregistré », votre téléphone est encore sur le Wi-Fi d'une autre couveuse : connectez-vous à celui de la nouvelle.
4. **Wi-Fi de la ferme**
   - Cliquez **Rechercher les réseaux**, choisissez le réseau et saisissez son mot de passe.
   - Vous pouvez aussi cliquer **Sans Wi-Fi (local uniquement)** : le MASTER fonctionne alors hors ligne, et on le supervise sur son propre point d'accès.
5. **Configuration** : cliquez **Configurer la couveuse**.
   - Chaque réglage est confirmé par la couveuse : nom, clé, Wi-Fi, clé Cloud, rôle MASTER.
   - La couveuse redémarre ensuite.
6. **Retour**
   - Avec Wi-Fi : la couveuse rejoint la box et son point d'accès disparaît. Reconnectez le téléphone à votre réseau habituel.
   - Sans Wi-Fi : restez sur le point d'accès de la couveuse.
   - Cliquez **Terminer l'installation**. Le MASTER est enregistré dans l'application (*Connexion au MASTER*).

---

## 5. Installer un SLAVE

1. **Couveuse**
   - **Nom** : par exemple « Couveuse Nord ».
   - **Rôle** : choisissez **SLAVE d'un MASTER existant**.
   - **MASTER de rattachement** : choisissez-le dans la liste. Si ce MASTER n'est pas enregistré sur cet appareil, choisissez *Autre MASTER (identifiant)* et collez son ID.
   - **Clé de l'installation** : elle est déjà remplie si elle est mémorisée sur cet appareil. Sinon, collez **la même clé que son MASTER**.
2. **Alimentation** : allumez la couveuse, **à portée radio du MASTER** (même bâtiment, quelques dizaines de mètres sans gros obstacle).
3. **Connexion** : connectez le téléphone au Wi-Fi `Couveuse-ESP32-XXXX` de la **nouvelle** couveuse et saisissez le mot de passe de maintenance.
4. **Configuration** : cliquez **Configurer la couveuse**. Elle reçoit son nom, la clé et le rôle SLAVE avec son MASTER, puis redémarre.
5. **Retour**
   - Connectez le téléphone au réseau de son MASTER : son point d'accès, ou le Wi-Fi de la ferme.
   - L'assistant suit l'association : « en attente du MASTER », puis « association en cours », puis **« Couveuse associée à son MASTER »**.
   - **Vous n'avez rien à cliquer côté MASTER** : c'est le MASTER choisi, et lui seul, qui l'associe dès qu'il la reçoit.
6. **Terminé** : la couveuse apparaît dans *Équipements → SLAVES de ce MASTER* avec le badge *En ligne*. Elle apparaît aussi dans le *Tableau de bord*, *Mes couveuses* et *Supervision et pilotage*.

L'association est enregistrée dans les deux couveuses et survit aux coupures de courant.

---

## 6. Synchronisation avec le Cloud (facultatif)

Seul le MASTER se connecte au Cloud. Ses SLAVES y apparaissent automatiquement : il n'y a rien à créer dans le Cloud pour un SLAVE.

1. **Avant l'installation, avec Internet** : Cloud → *Équipements* → **Ajouter une couveuse** → rôle *MASTER* → **Préparer la synchronisation Cloud**.
   - *Nouvelle couveuse* : donnez un nom. Un identifiant est créé dans votre compte.
   - *Déjà dans le compte* ou *Identifiant de la couveuse* : pour une couveuse existante.
2. Cliquez **Générer la clé**. L'**identifiant** et la **clé** s'affichent **une seule fois** : copiez-les.
3. Pendant l'installation du MASTER (§4, étape 1) : section *Synchronisation Cloud*, collez l'identifiant et la clé. Le Wi-Fi de la ferme est alors obligatoire.
4. Dans le Cloud, le MASTER passe de « En attente du premier contact » à « Connecté au serveur ». Ses SLAVES s'affichent dessous.

Pour un MASTER **déjà installé** : application en mode OFFLINE → *Équipements → Cette couveuse → Clé de synchronisation Cloud* → collez la clé → **Redémarrer**.

Si vous perdez la clé : Cloud, menu **⋯** du MASTER → **Générer une nouvelle clé**, puis saisissez-la comme ci-dessus. L'ancienne clé ne fonctionne plus.

---

## 7. Sans application : le portail de secours

Chaque couveuse sert sa propre page web :

1. Connectez-vous au Wi-Fi `Couveuse-ESP32-XXXX` de la couveuse.
2. Ouvrez **http://192.168.4.1**.
3. Les modifications demandent le mot de passe de maintenance, avec l'utilisateur `admin`.

Dans l'onglet **MASTER / SLAVE**, une couveuse *À configurer* propose **Configurer en MASTER** et **Configurer en SLAVE**. On y règle aussi le nom, la clé d'installation et la clé Cloud.

Une couveuse configurée en SLAVE depuis le portail est **libre** : associez-la ensuite depuis son MASTER (application, *Équipements → Associer*).

---

## 8. Réorganiser plus tard

Ces actions se font dans **Équipements**, connecté au MASTER concerné.

| Je veux… | Action |
|---|---|
| Détacher un SLAVE | *SLAVES de ce MASTER* → **Retirer**. Il redevient libre et continue de réguler seul. Il n'est **pas** ré-associé automatiquement. |
| Déplacer un SLAVE vers un autre MASTER | Depuis le nouveau MASTER : *Couveuses détectées* → **Associer** → confirmer. Vous pouvez aussi relancer l'assistant sur ce SLAVE en choisissant le nouveau MASTER. |
| Transformer un SLAVE en MASTER | **Rôle MASTER** → confirmer. Vous pouvez aussi relancer l'assistant avec le rôle MASTER. |
| Transformer un MASTER en SLAVE | Relancez l'assistant sur cette couveuse avec le rôle SLAVE. Ses anciens SLAVES sont libérés. |
| Retrouver physiquement une couveuse | **Identifier** : elle bipe. |

---

## 9. En cas de problème

| Symptôme | Cause probable | Solution |
|---|---|---|
| « Recherche de la couveuse… » ne s'arrête pas | Le téléphone n'est pas sur le Wi-Fi de la couveuse, ou Android a quitté ce Wi-Fi parce qu'il n'a pas Internet | Reconnectez-vous à `Couveuse-ESP32-XXXX` et acceptez de « rester connecté sans Internet ». Sur Android, autorisez l'accès au réseau local. |
| Le point d'accès n'apparaît pas | Couveuse déjà configurée (MASTER relié à la box, ou SLAVE avec sa clé) | Écran tactile : menu Wi-Fi → **Point d'accès local : ON**. |
| « Mot de passe de maintenance incorrect » | Mauvais mot de passe | Sur une couveuse neuve, essayez celui du point d'accès. |
| Le SLAVE reste « en attente du MASTER » | Clé d'installation différente, MASTER éteint ou hors de portée | Comparez l'**empreinte** de la clé (8 caractères) dans *Équipements* sur les deux couveuses, puis rapprochez-les. |
| « 19 SLAVES au maximum par MASTER » | MASTER plein | Installez un second MASTER. |
| Badge **ID en double** | Deux couveuses portent le même ID (même `cloud_secrets.h` flashé deux fois) | Sur l'une des deux : *Équipements → Cette couveuse → Générer un nouvel ID* → **Redémarrer**. |
| La couveuse redémarre sans raison | Alimentation trop faible, ou plantage | Relevez la ligne « cause du demarrage » sur le port série : **9** indique une alimentation trop faible. |
| MASTER « Hors ligne » dans le Cloud | Pas de Wi-Fi, ou clé Cloud refusée | Vérifiez le Wi-Fi de la ferme et la clé (§6). |

**Rappel :** aucune panne de réseau, de MASTER ou de Cloud n'arrête le chauffage, l'humidification ou le retournement. Chaque couveuse se régule toujours seule.
