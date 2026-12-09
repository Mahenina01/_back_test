
# TÂCHE 4 — Gestion des équipements et architecture MASTER/SLAVE

## 1. Principe fondamental

Une couveuse est un équipement à part entière. Le MASTER et le SLAVE ne sont pas des types d'équipements différents : ce sont simplement des rôles attribués aux couveuses dans une configuration locale.

Chaque couveuse doit continuer à fonctionner de manière totalement autonome, même en cas de perte d'Internet, de déconnexion du MASTER ou d'indisponibilité du serveur.

Le MASTER a uniquement pour rôle supplémentaire de centraliser les informations de ses couveuses SLAVE et de transmettre leurs données au serveur Cloud lorsqu'il dispose d'une connexion Internet.

## 2. Gestion des couveuses dans la page Équipements

Revoir complètement la logique actuelle de cette page.

Je ne veux pas utiliser une adresse MAC saisie manuellement pour ajouter une couveuse ou définir une relation MASTER/SLAVE.

Il faut utiliser `CLOUD_INCUBATOR_ID` comme identifiant logique unique de chaque couveuse pour son enregistrement et son association dans la plateforme.

La page doit permettre de :

- Ajouter plusieurs master
- Détecter et afficher les modules disponibles sur le réseau local.
- Afficher les informations de chaque couveuse détectée.
- Identifier les couveuses actuellement connectées (ONLINE localement).
- Sélectionner une couveuse et lui attribuer le rôle MASTER.
- Associer les autres couveuses comme SLAVES de ce MASTER.
- Modifier ultérieurement le MASTER ou réorganiser les associations.

Une couveuse doit être considérée comme un équipement indépendant, qu'elle soit MASTER ou SLAVE.

## 3. Configuration exclusivement locale

Toute la configuration MASTER/SLAVE doit être effectuée localement, depuis la plateforme OFFLINE ou directement depuis les pas integre dans modules ESP32 ou sur ecrant .

Cette configuration ne doit pas dépendre du serveur Cloud, du site Web ONLINE ou d'une modification manuelle du fichier `index.html` embarqué dans l'ESP32.

Étudier et réutiliser le mécanisme de communication locale déjà présent dans le firmware, notamment ESP-NOW si celui-ci correspond à l'architecture existante.

L'adresse MAC peut rester utilisée en interne par le protocole de communication ESP-NOW pour identifier physiquement les modules et acheminer les messages. Cependant :

- Elle ne doit pas être demandée à l'utilisateur.
- Elle ne doit pas servir d'identifiant métier dans l'interface.
- Elle ne doit pas être saisie manuellement pour ajouter une couveuse.
- L'association doit être réalisée à partir de la détection locale et de `CLOUD_INCUBATOR_ID`, avec une correspondance interne entre l'identifiant logique et l'adresse physique nécessaire à la communication.

Vérifier également comment garantir l'unicité des `CLOUD_INCUBATOR_ID` et éviter les associations avec une mauvaise couveuse.

## 4. [page equipements](https://esp32-led-control-sage.equipements) on doit remplace par autre chose c'est pas bon fonctionement qu'on a fait la

## 5. Comportement en cas de perte de connexion

La configuration locale doit être persistante sur les modules concernés.

Si Internet est coupé :

- Le MASTER et les SLAVES continuent leurs fonctions physiques normalement.
- La communication locale entre les couveuses continue.
- Le MASTER conserve les données nécessaires à leur fonctionnement et à leur suivi.
- Les données destinées au Cloud peuvent être mises en attente et synchronisées au retour de la connexion, selon les capacités de stockage disponibles.

Si le MASTER tombe en panne ou est déconnecté :

- Les SLAVES doivent continuer à fonctionner individuellement.
- Aucune fonction physique de régulation, de chauffage, de ventilation ou de contrôle ne doit dépendre du MASTER ou du Cloud.

## 6. Interface attendue

Dans la page Équipements, proposer une interface claire et professionnelle :

- Liste des couveuses détectées et enregistrées.
- Statut de connexion local de chaque couveuse.
- Identifiant `CLOUD_INCUBATOR_ID`.
- Rôle actuel : MASTER ou SLAVE.
- Indication de la couveuse MASTER.
- Liste des SLAVES associés au MASTER.
- Action pour ajouter une couveuse.
- Action pour définir ou modifier le MASTER.
- Action pour associer ou retirer un SLAVE.

Ne pas créer une catégorie d'équipement appelée MASTER ou SLAVE. Il faut afficher des couveuses avec des rôles configurables.

## 7. Analyse et implémentation obligatoires

Avant toute modification, analyser le fonctionnement réel du firmware, du mécanisme ESP-NOW, des communications locales, de la plateforme OFFLINE et de la synchronisation Cloud.

S'inspirer de la stratégie de communication et d'association utilisée dans le projet SmartSwitch, mais adapter la solution aux besoins spécifiques des couveuses.

Ne pas inventer un mécanisme de communication parallèle si une architecture existe déjà.

Vérifier notamment :

- La découverte locale des modules.
- L'association logique entre `CLOUD_INCUBATOR_ID` et l'adresse MAC interne.
- La persistance de la configuration après redémarrage.
- La communication MASTER/SLAVE via ESP-NOW.
- La transmission des données de plusieurs couveuses vers le Cloud.
- La séparation des données par couveuse et par utilisateur.
- La gestion des pertes de connexion et des reconnexions.
- La sécurité des associations et des commandes.
- [ ] **Résultat attendu :** je peux ajouter plusieurs couveuses master ,et  détecter leurs modules localement, choisir laquelle sera MASTER et associer les autres comme SLAVES, sans saisir d'adresse MAC. Toute cette organisation fonctionne localement. Lorsque le MASTER passe en mode ONLINE, il transmet automatiquement les données de toutes les couveuses associées au Cloud, où elles apparaissent individuellement avec leur relation MASTER/SLAVE. Chaque couveuse reste autonome, même sans Internet.



# ARCHITECTURE FINALE DES PLATEFORMES OFFLINE / ONLINE ET PORTAIL DE SECOURS ESP32

Tu es un architecte logiciel senior spécialisé en React, Vite, Capacitor, Electron, ESP32 et architectures IoT multiplateformes.

Je veux mettre en place une architecture dans laquelle notre projet contient deux plateformes Web distinctes : OFFLINE et ONLINE.

Les deux plateformes doivent être accessibles depuis une seule application Android (APK Capacitor) et une seule application Desktop (Electron).

IMPORTANT : l'utilisateur ne doit jamais être obligé de quitter son APK ou son logiciel Desktop pour passer d'un mode à l'autre.

## 1. ORGANISATION DU PROJET

Je souhaite organiser le projet avec une séparation claire :

- `pages/offline/` : interface locale complète.
- `pages/online/` : interface Cloud.
- `pages/mode-selection/` : page de sélection.
- `services/local/` : communication directe avec les ESP32.
- `services/cloud/` : communication avec le backend.
- `services/storage/` : stockage local.
- `firmware/esp32-rescue-web/` : page Web de secours intégrée au firmware ESP32.

Cette organisation est indicative. Adapte-la à la structure actuelle du projet sans casser l'architecture existante.

## 2. APPLICATION ANDROID ET DESKTOP

Le même projet frontend doit pouvoir être compilé pour :

- APK Android avec Capacitor.
- Logiciel Desktop avec Electron.

Les ressources OFFLINE doivent être intégrées directement dans les deux packages.

Les pages ONLINE doivent être accessibles depuis les mêmes applications via leur URL de production.

Ne crée pas deux applications différentes.

Ne force pas l'ouverture du navigateur externe.

## 3. PAGE DE SÉLECTION

Au lancement :

Afficher une page permettant de choisir :

- OFFLINE.
- ONLINE.

Le choix doit déterminer quelle plateforme sera chargée.

OFFLINE :
Charger les fichiers locaux intégrés dans l'application.

ONLINE :
Charger l'application Cloud depuis son URL de production, dans une WebView ou fenêtre intégrée sécurisée.

L'utilisateur doit rester dans le même APK ou logiciel Desktop.

Ne redirige jamais vers Chrome, Firefox ou un navigateur externe pour ouvrir le Cloud.

## 4. PLATEFORME OFFLINE

La plateforme OFFLINE est une véritable application locale.

Elle doit être intégrée dans l'APK et le package Desktop.

Elle ne doit pas dépendre :

- D'un serveur Internet.
- D'un hébergement externe.
- D'un CDN.
- De l'interface Web de secours de l'ESP32.

Elle doit disposer de ses propres :

- Pages.
- Navigation.
- Dashboard.
- Gestion des couveuses.
- Supervision.
- Historique.
- Alertes.
- Paramètres.
- Stockage IndexedDB.

Elle communique directement avec les modules ESP32 par réseau local.

## 5. PLATEFORME ONLINE

La plateforme ONLINE est hébergée sur notre serveur.

Lorsqu'un utilisateur choisit ce mode, l'application charge l'URL Cloud dans son environnement intégré.

Elle doit conserver :

- Le login.
- Les sessions utilisateur.
- Les données multi-utilisateurs.
- La gestion multi-couveuses.
- Le fonctionnement MASTER / SLAVE.
- Les API et communications MQTT existantes.

Préserve le fonctionnement actuel du site Web lorsqu'il est utilisé depuis un navigateur classique.

## 6. PASSAGE ENTRE LES MODES

Prévois une navigation pour changer de plateforme sans fermer l'application.

OFFLINE vers ONLINE :
Charger la plateforme Cloud.

ONLINE vers OFFLINE :
Recharger les ressources locales intégrées.

Le changement de mode ne doit jamais :

- Supprimer les données locales.
- Réinitialiser les couveuses.
- Modifier les configurations du firmware.
- Déconnecter volontairement les modules.
- Détruire la session Cloud sans nécessité.

Mémorise le dernier mode choisi pour faciliter les prochains lancements, mais conserve la possibilité de revenir à l'écran de sélection.

Le mode choisi est indépendant de la disponibilité réelle d'Internet.

## 7. PAGE WEB DE SECOURS ESP32 — OBLIGATOIRE

ATTENTION : il faut conserver une troisième interface totalement indépendante.

Chaque MASTER ESP32 doit héberger une petite page Web locale dans son firmware.

Exemple :
`http://192.168.4.1`

Cette page doit rester accessible même si :

- L'APK n'est pas installé.
- Le logiciel Desktop n'est pas disponible.
- Le backend est hors ligne.
- Internet est indisponible.

Elle doit permettre :

- Voir les informations du module.
- Voir son identifiant et son rôle.
- Voir la version du firmware.
- Configurer le Wi-Fi.
- Configurer le MASTER / SLAVE.
- Consulter les paramètres réseau.
- Effectuer une mise à jour OTA.
- Consulter les informations des capteurs.
- Effectuer un diagnostic.
- Redémarrer le module.

Cette page est une interface de maintenance et de secours.

Elle ne doit pas remplacer la plateforme OFFLINE principale.

Son design doit rester simple, léger et fonctionnel.

Conserve également les mécanismes de secours permettant de récupérer l'accès au module si sa configuration réseau est incorrecte.

## 8. ARCHITECTURE ANDROID / ELECTRON

Il faut adapter le chargement des plateformes selon l'environnement.

### Capacitor

- Les pages OFFLINE sont servies depuis les ressources locales du package.
- Les pages ONLINE sont chargées dans la WebView intégrée.
- Le changement de mode doit rester dans l'application.
- Vérifier les permissions réseau local.
- Vérifier les restrictions HTTP locales.
- Vérifier les WebSockets.
- Gérer les événements de navigation et le retour Android.

### Electron

- Les pages OFFLINE sont chargées depuis les fichiers intégrés au package.
- Les pages ONLINE sont chargées dans un environnement intégré sécurisé.
- Utiliser une séparation appropriée entre Main et Renderer.
- Activer contextIsolation.
- Désactiver nodeIntegration dans les pages distantes.
- Ne pas exposer directement les API Node.js au Cloud.
- Prévoir une politique de navigation et de domaines autorisés.
- Gérer correctement les fenêtres et les événements.

Dans les deux environnements, ne considère pas un simple changement d'URL comme une architecture sécurisée.

## 9. STOCKAGE

Maintiens une séparation entre :

- IndexedDB local de la plateforme OFFLINE.
- Mémoire et stockage du firmware.
- Base de données Cloud.

Les données locales doivent rester accessibles après redémarrage.

Ne synchronise pas automatiquement des données vers le Cloud sans vérifier l'identité et la propriété des équipements.

## 10. TESTS

Teste réellement :

APK sans Internet.

Desktop sans Internet.

Ouverture OFFLINE.

Ouverture ONLINE.

Navigation entre les deux modes.

Communication locale ESP32.

Accès au portail de secours ESP32.

Fonctionnement OTA.

Retour à la plateforme locale après utilisation du Cloud.

Fonctionnement dans un navigateur Web classique.

Sécurité des pages distantes dans Electron et Capacitor.

## OBJECTIF FINAL

Une seule application Android et une seule application Desktop contenant deux plateformes :

1. OFFLINE : application complète intégrée localement.
2. ONLINE : application Cloud chargée depuis notre serveur à l'intérieur de l'application.

Et en complément :

3. ESP32 Rescue Web : page de secours indépendante hébergée directement sur le MASTER ESP32.

L'utilisateur choisit son mode, utilise la plateforme correspondante et peut changer à tout moment sans quitter son application.

Commence par analyser le projet existant, établir le plan technique, puis implémente progressivement sans supprimer les fonctionnalités opérationnelles.

user aussi a le droit de ajoute plusieur couveuse master meme si il n' y a pas de slave

tu peut visiter cette projet pour mieux comprendre le strategie fonctionmenet comment ajouter un slave master espnow qu'on veut a voir    /data/Ngeva/wily/firmsmartswitch/Firmware_C1_M1/src
