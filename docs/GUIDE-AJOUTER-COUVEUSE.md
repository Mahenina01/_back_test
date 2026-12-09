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
| **Clé de l'installation** | Clé secrète qui protège la liaison radio entre le MASTER et ses SLAVES. **Vous ne la voyez jamais** : l'application la crée en installant le premier MASTER, la mémorise, puis la transmet elle-même à chaque SLAVE. |
| **Mot de passe de maintenance** | **Jamais demandé dans l'assistant.** Connecté au Wi-Fi (point d'accès) d'une couveuse, le téléphone est sur place : la couveuse accepte ses réglages sans mot de passe. Il n'est demandé que si l'on passe par le Wi-Fi de la ferme, et pour la mise à jour par le portail. |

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

Après le téléversement, l'écran *Système* affiche `A CONFIGURER xxxxxxxx`, où `xxxxxxxx` est le début de l'ID. Le point d'accès **`Couveuse-XXXX`** est alors ouvert ; XXXX est propre à chaque couveuse.

---

## 3. Ouvrir l'assistant « Ajouter une couveuse »

Plusieurs chemins mènent au même assistant :

- **Écran de choix de la plateforme** : bouton *Ajouter une couveuse*.
- **Mode OFFLINE** : menu *Configuration → Ajouter une couveuse*, ou bouton *Ajouter une couveuse* de la page *Équipements*.
- **Mode ONLINE (Cloud)** : page *Équipements → Ajouter une couveuse*.
  - Dans le logiciel Desktop, le bouton *Ouvrir l'assistant de l'application* y mène directement. Le menu *Application → Ajouter une couveuse* aussi.
  - Sur Android, fermez le Cloud (*Changer de mode*), puis choisissez *Ajouter une couveuse*.

L'assistant suit ces étapes :

- MASTER : **Couveuse → Alimentation → Connexion → Réseau → Configuration → Retour → Terminé**
- SLAVE : **Couveuse → Alimentation → Connexion → Configuration → Retour → Terminé** (rien à saisir à part le nom)

Si l'application se recharge pendant l'installation (changement de Wi-Fi, par exemple), l'assistant reprend à l'étape en cours. Les mots de passe, eux, ne sont jamais conservés : il les redemande.

---

## 4. Installer le MASTER (première couveuse)

Commencez toujours par le MASTER : les SLAVES s'y relient ensuite.

1. **Couveuse** : choisissez **Première couveuse (MASTER)** et donnez-lui un nom, par exemple « Bâtiment A ».
2. **Alimentation** : allumez la couveuse.
3. **Connexion** : dans les réglages Wi-Fi du téléphone, connectez-vous à `Couveuse-XXXX` (mot de passe `couveuse123`), puis revenez dans l'application. La couveuse apparaît toute seule : **Suivant**.
4. **Réseau**
   - **Réseau de l'installation** : le nom proposé (« Couveuse Bâtiment A ») et un **nouveau mot de passe** de 8 caractères au moins. C'est le Wi-Fi que le MASTER diffuse pour piloter les couveuses sans Internet.
   - **Mode en ligne (facultatif)** : *Rechercher*, choisissez le Wi-Fi de la ferme et saisissez son mot de passe. Laissez vide pour rester hors ligne.
5. **Configuration** : **Configurer en MASTER**. Chaque réglage est confirmé, puis la couveuse redémarre.
6. **Retour**
   - Hors ligne : connectez le téléphone au nouveau réseau du MASTER. L'assistant affiche « MASTER joint ».
   - En ligne : reconnectez le téléphone au Wi-Fi de la ferme.
   - **Terminer l'installation**, puis **Ajouter une couveuse SLAVE** pour enchaîner.

---

## 5. Ajouter un SLAVE (couveuse supplémentaire)

Comme pour un module supplémentaire du système domotique : **aucune clé, aucun identifiant, aucun mot de passe** à saisir pour une couveuse neuve.

1. **Couveuse** : téléphone **connecté au réseau du MASTER**, choisissez **Couveuse supplémentaire (SLAVE)** et donnez-lui un nom. L'assistant indique le MASTER auquel elle sera reliée (celui auquel l'application est connectée ; s'il y en a plusieurs, choisissez-le).
2. **Alimentation** : allumez la couveuse **à portée radio du MASTER**.
3. **Connexion** : connectez le téléphone au Wi-Fi `Couveuse-XXXX` de la **nouvelle** couveuse. Elle apparaît toute seule : **Suivant**.
4. **Configuration** : **Configurer en SLAVE**. Elle reçoit son nom, la clé de l'installation et son MASTER, puis redémarre.
5. **Retour** : reconnectez le téléphone au réseau du MASTER. L'assistant affiche **« Couveuse reliée à son MASTER »** : le MASTER l'a associée tout seul, il n'y a rien à faire de son côté.
6. **Terminé** : elle apparaît dans *Mes couveuses*, le *Tableau de bord* et *Supervision et pilotage*.

> Pas de MASTER connu sur ce téléphone ? Restez connecté au Wi-Fi du MASTER et appuyez sur **Commencer** : l'application le reconnaît et récupère elle-même la clé de l'installation. Rien à saisir, même depuis un autre téléphone.
>
> En résumé : **Wi-Fi du MASTER → Wi-Fi de la nouvelle couveuse → retour sur le Wi-Fi du MASTER**. C'est le MASTER qui reconnaît la couveuse (son identifiant et son adresse MAC) et l'associe.

L'association est enregistrée dans les deux couveuses et survit aux coupures de courant.

---

## 6. Synchronisation avec le Cloud (facultatif)

Seul le MASTER se connecte au Cloud. Ses SLAVES y apparaissent automatiquement : il n'y a rien à créer dans le Cloud pour un SLAVE.

1. **Avant l'installation, avec Internet** : Cloud → *Équipements* → **Ajouter une couveuse** → rôle *MASTER* → **Préparer la synchronisation Cloud**.
   - *Nouvelle couveuse* : donnez un nom. Un identifiant est créé dans votre compte.
   - *Déjà dans le compte* ou *Identifiant de la couveuse* : pour une couveuse existante.
2. Cliquez **Générer la clé**. L'**identifiant** et la **clé** s'affichent **une seule fois** : copiez-les.
3. Une fois le MASTER installé **en mode en ligne** : application en mode OFFLINE → *Équipements → Cette couveuse* → collez l'identifiant et la clé → **Redémarrer**.
4. Dans le Cloud, le MASTER passe de « En attente du premier contact » à « Connecté au serveur ». Ses SLAVES s'affichent dessous.

Pour un MASTER **déjà installé** : application en mode OFFLINE → *Équipements → Cette couveuse → Clé de synchronisation Cloud* → collez la clé → **Redémarrer**.

Si vous perdez la clé : Cloud, menu **⋯** du MASTER → **Générer une nouvelle clé**, puis saisissez-la comme ci-dessus. L'ancienne clé ne fonctionne plus.

---

## 7. Sans application : le portail de secours

Chaque couveuse sert sa propre page web :

1. Connectez-vous au Wi-Fi `Couveuse-XXXX` de la couveuse.
2. Ouvrez **http://192.168.4.1**.
3. Connecté à son point d'accès, aucun mot de passe n'est demandé (sauf pour la mise à jour du firmware : utilisateur `admin`).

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
| Repartir de zéro (couveuse revendue, déplacée, mal configurée) | **Remise à l'état d'usine** : écran tactile *Menu → Système → Etat d'usine* (appuyer deux fois : « Confirmer ? »), ou application *Équipements → Cette couveuse → Remettre à l'état d'usine*, ou portail onglet *Maintenance*. Effacés : rôle, nom, Wi-Fi, point d'accès, réglages d'incubation, alarmes, journal des mesures. Conservés : l'identifiant et la calibration de l'écran. Elle redémarre « À CONFIGURER ». Un MASTER remis à zéro doit être réinstallé, puis ses SLAVES rajoutés avec l'assistant. |

---

## 9. En cas de problème

| Symptôme | Cause probable | Solution |
|---|---|---|
| « Recherche de la couveuse… » ne s'arrête pas | Le téléphone n'est pas sur le Wi-Fi de la couveuse, ou Android a quitté ce Wi-Fi parce qu'il n'a pas Internet | Reconnectez-vous à `Couveuse-XXXX` et acceptez de « rester connecté sans Internet ». Sur Android, autorisez l'accès au réseau local. |
| Le point d'accès n'apparaît pas | Couveuse déjà configurée (MASTER relié à la box, ou SLAVE avec sa clé) | Écran tactile : menu Wi-Fi → **Point d'accès local : ON**. |
| « La couveuse demande un mot de passe » | Le téléphone passe par le Wi-Fi de la ferme, pas par le Wi-Fi de la couveuse | Connectez le téléphone directement au Wi-Fi (point d'accès) de la couveuse : plus aucun mot de passe n'est demandé. |
| Le SLAVE reste « en attente du MASTER » | MASTER éteint ou hors de portée, ou clé différente (MASTER réinstallé depuis un autre appareil) | Rapprochez les couveuses. Sinon comparez l'**empreinte** de la clé (8 caractères) dans *Équipements* sur les deux, et relancez l'assistant sur le SLAVE. |
| « 19 SLAVES au maximum par MASTER » | MASTER plein | Installez un second MASTER. |
| Badge **ID en double** | Deux couveuses portent le même ID (même `cloud_secrets.h` flashé deux fois) | Sur l'une des deux : *Équipements → Cette couveuse → Générer un nouvel ID* → **Redémarrer**. |
| La couveuse redémarre sans raison | Alimentation trop faible, ou plantage | Relevez la ligne « cause du demarrage » sur le port série : **9** indique une alimentation trop faible. |
| MASTER « Hors ligne » dans le Cloud | Pas de Wi-Fi, ou clé Cloud refusée | Vérifiez le Wi-Fi de la ferme et la clé (§6). |

**Rappel :** aucune panne de réseau, de MASTER ou de Cloud n'arrête le chauffage, l'humidification ou le retournement. Chaque couveuse se régule toujours seule.
