# Guide d'utilisation : ajouter une couveuse

Ce guide explique comment installer une couveuse et choisir son rôle : **MASTER** ou **SLAVE**.

> **Le rôle ne dépend pas du firmware téléversé.** Toutes les couveuses reçoivent exactement le même firmware. Une couveuse neuve démarre **« À CONFIGURER »**. On choisit ensuite son rôle dans l'application, avec l'assistant **« Ajouter une couveuse »**, sur le modèle de l'assistant « Installer un module » du système domotique.

---

## 1. Ce qu'il faut savoir avant de commencer

| Terme | Signification |
|---|---|
| **Couveuse** | L'appareil complet : carte ESP32, capteurs, écran. Chaque couveuse se régule seule, avec ou sans réseau. |
| **MASTER** | Une couveuse **qui peut avoir des SLAVES** (d'autres couveuses reliées à elle sans fil). Elle couve ses propres œufs, peut fonctionner sans SLAVE et peut se connecter au Wi-Fi de la ferme pour être suivie en ligne. |
| **SLAVE** | Couveuse reliée par radio (ESP-NOW) à un MASTER. Elle n'utilise jamais Internet : c'est son MASTER qui la relaie. |
| **À configurer** | Couveuse neuve dont le rôle n'est pas encore choisi. Son point d'accès Wi-Fi est ouvert et elle attend l'assistant. |
| **Numéro de la couveuse** | Court et fixe, par exemple `INCUB-A1B2C3` : affiché sur l'écran de la couveuse et dans l'application. Il sert à l'ajouter à votre compte en ligne (§6). En interne, chaque couveuse a aussi un identifiant long, par exemple `6f233a97-67ce-4c74-af1b-8c79fe37877a`, utile seulement pour remplacer une couveuse en panne. |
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

## 6. Voir la couveuse à distance (facultatif)

Deux étapes, **sans aucune clé à copier** : passer la couveuse en ligne sur place, puis l'ajouter à votre compte avec son **numéro**. Seul le MASTER se connecte à Internet ; ses SLAVES apparaissent automatiquement avec lui.

### Étape 1 : passer la couveuse en ligne (sur place)

Téléphone connecté au Wi-Fi de la couveuse (`Couveuse-XXXX`) :

1. Menu → **Mode en ligne et Wi-Fi**.
2. **Rechercher les Wi-Fi**, choisissez celui de la ferme, saisissez son mot de passe.
3. **Passer en ligne** → confirmer.

La couveuse essaie d'abord le Wi-Fi, son point d'accès restant ouvert :
- **Wi-Fi joint** : un MASTER reste MASTER. Une couveuse *à configurer* ou *SLAVE* **devient MASTER** (une couveuse qui peut avoir des SLAVES) et redémarre, connectée à Internet. Une SLAVE quitte alors son ancien MASTER. Pour garder une SLAVE avec son MASTER, passez plutôt **le MASTER** en ligne : ses SLAVES sont visibles en ligne avec lui.
- **Mauvais mot de passe ou box hors de portée** : message « Wi-Fi injoignable », **rien ne change** sur la couveuse.

Une fois en ligne, la couveuse se présente seule au serveur. L'application affiche « **À ajouter à votre compte** » et son **numéro** `INCUB-…`, avec un bouton **Copier** (aussi dans *Système → Numéro de la couveuse*, et sur l'écran de la couveuse).

### Étape 2 : l'ajouter à votre compte (espace en ligne)

1. Espace en ligne → **Ajouter une couveuse** (page *Mes couveuses* ou *Équipements*).
2. Saisissez le **numéro** de la couveuse, par exemple `INCUB-A1B2C3` (majuscules indifférentes). Le nom est facultatif.
3. **Ajouter**. Ses mesures, et celles de ses SLAVES, arrivent aussitôt, y compris celles enregistrées en attendant.

Règles :
- La couveuse doit être **en ligne** au moment de l'ajout. Sinon : « Aucune couveuse en ligne avec ce numéro ».
- **Le premier compte qui saisit le numéro en devient propriétaire.** Aucun autre compte ne peut plus l'ajouter ensuite. Ajoutez-la juste après l'avoir passée en ligne.
- Le numéro d'un SLAVE fonctionne aussi : il ajoute tout le groupe (son MASTER et les autres SLAVES).
- Le numéro vient de la carte de la couveuse : il ne change jamais, même après une remise à l'état d'usine.
- Rare : si deux couveuses en ligne affichent le même numéro, l'ajout est refusé. Passez-en une seule en ligne, ajoutez-la, puis l'autre.

### Retirer ou céder une couveuse

| Je veux… | Action |
|---|---|
| Ne plus recevoir ses mesures, mais la garder réservée | *Équipements* → menu **⋯** → **Retirer du compte**. Vous pourrez la rajouter avec son numéro ; aucun autre compte ne le peut. |
| La céder à un autre compte (vente) | *Mes couveuses* → **Supprimer** (son historique est effacé). Elle redevient libre : le nouveau propriétaire l'ajoute avec son numéro. |
| Remplacer une carte en panne en gardant l'historique | Sur la nouvelle carte : application hors ligne → *Équipements → Cette couveuse* → **Reprendre le numéro** de l'ancienne, redémarrez, passez-la en ligne, puis **Ajouter une couveuse** avec ce numéro. |

---

## 7. Sans application : le portail de secours

Chaque couveuse sert sa propre page web :

1. Connectez-vous au Wi-Fi `Couveuse-XXXX` de la couveuse.
2. Ouvrez **http://192.168.4.1**.
3. Connecté à son point d'accès, aucun mot de passe n'est demandé (sauf pour la mise à jour du firmware : utilisateur `admin`).

Dans l'onglet **MASTER / SLAVE**, une couveuse *À configurer* propose **Configurer en MASTER** et **Configurer en SLAVE**. On y règle aussi le nom, le numéro et la clé d'installation.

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
| Redémarrer une couveuse | Application *Système → Redémarrer* (ou écran tactile). |
| Repartir de zéro (couveuse revendue, déplacée, mal configurée) | **Remise à l'état d'usine** : écran tactile *Menu → Système → Etat d'usine* (appuyer deux fois : « Confirmer ? »), ou application *Système → Remettre à l'état d'usine*, ou portail onglet *Maintenance*. Effacés : rôle, nom, Wi-Fi, point d'accès, réglages d'incubation, alarmes, journal des mesures. Conservés : le numéro, le compte en ligne auquel elle appartient et la calibration de l'écran. Elle redémarre « À CONFIGURER ». Un MASTER remis à zéro doit être réinstallé, puis ses SLAVES rajoutés avec l'assistant. |

---

## 9. En cas de problème

| Symptôme | Cause probable | Solution |
|---|---|---|
| « Recherche de la couveuse… » ne s'arrête pas | Le téléphone n'est pas sur le Wi-Fi de la couveuse, ou Android a quitté ce Wi-Fi parce qu'il n'a pas Internet | Reconnectez-vous à `Couveuse-XXXX` et acceptez de « rester connecté sans Internet ». Sur Android, autorisez l'accès au réseau local. |
| Le point d'accès n'apparaît pas | Couveuse déjà configurée (MASTER relié à la box, ou SLAVE avec sa clé) | Écran tactile : menu Wi-Fi → **Point d'accès local : ON**. |
| « La couveuse demande un mot de passe » | Le téléphone passe par le Wi-Fi de la ferme, pas par le Wi-Fi de la couveuse | Connectez le téléphone directement au Wi-Fi (point d'accès) de la couveuse : plus aucun mot de passe n'est demandé. |
| Le SLAVE reste « en attente du MASTER » | MASTER éteint ou hors de portée, ou clé différente (MASTER réinstallé depuis un autre appareil) | Rapprochez les couveuses. Sinon comparez l'**empreinte** de la clé (8 caractères) dans *Équipements* sur les deux, et relancez l'assistant sur le SLAVE. |
| « 19 SLAVES au maximum par MASTER » | MASTER plein | Installez un second MASTER. |
| Badge **ID en double**, ou « Numéro refusé » en ligne | Deux cartes portent le même numéro (numéro recopié de l'une à l'autre) | Sur l'une des deux : *Équipements → Cette couveuse → Générer un nouveau numéro* → **Redémarrer**. |
| La couveuse redémarre sans raison | Alimentation trop faible, ou plantage | Relevez la ligne « cause du demarrage » sur le port série : **9** indique une alimentation trop faible. |
| MASTER « Hors ligne » dans l'espace en ligne | Pas de Wi-Fi, ou Internet coupé | Vérifiez le Wi-Fi de la ferme (§6, étape 1). |
| « Aucune couveuse en ligne avec ce numéro » | Couveuse pas encore en ligne, ou numéro mal recopié | Application hors ligne → *Système* : l'état doit être « En ligne, à ajouter à votre compte ». Utilisez **Copier** plutôt que de recopier le numéro. |
| « Cette couveuse appartient déjà à un autre compte » | Un autre compte l'a ajoutée en premier | Seul ce compte peut la libérer (*Mes couveuses → Supprimer*). |

**Rappel :** aucune panne de réseau, de MASTER ou de Cloud n'arrête le chauffage, l'humidification ou le retournement. Chaque couveuse se régule toujours seule.
