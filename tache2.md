
# ARCHITECTURE IoT — OFFLINE / ONLINE — MASTER / SLAVE — MULTI-UTILISATEURS

Tu es un architecte IoT senior et ingénieur spécialisé dans les systèmes ESP32, les communications sans fil, les architectures distribuées, les applications Web et les plateformes IoT multi-tenant.

Ta mission est d'analyser et d'améliorer l'architecture de notre projet de couveuse connectée.

Il faut impérativement respecter les règles fonctionnelles suivantes.

# 1. Fonctionnement OFFLINE et ONLINE

Notre système ESP possède deux modes de fonctionnement.

## MODE OFFLINE — Connexion locale par Access Point

Le module ESP doit pouvoir fonctionner indépendamment d'Internet.

- L'ESP crée son propre point d'accès Wi-Fi (Access Point).
- L'utilisateur se connecte directement au réseau Wi-Fi du module.
- Il accède à l'interface Web locale du module.
- Il peut consulter les données de sa couveuse en temps réel.
- Il peut envoyer des commandes au module.
- Il peut configurer et contrôler sa couveuse.
- Les fonctionnalités essentielles doivent rester disponibles sans Internet.
- Les données doivent être enregistrées localement pour éviter les pertes.

L'absence d'Internet ne doit jamais empêcher le fonctionnement normal de la couveuse.

## MODE ONLINE — Connexion via Internet

Lorsque le système est connecté à Internet :

- Seul le module MASTER est connecté au réseau Wi-Fi externe.
- Le MASTER communique avec le backend via Internet.
- Les données des couveuses sont transmises au serveur.
- L'utilisateur peut consulter ses équipements depuis son compte Web ou mobile, même à distance.
- L'utilisateur peut envoyer des commandes depuis Internet.
- Le MASTER reçoit les commandes et les transmet aux modules SLAVE concernés.
- Les données remontent ensuite vers le serveur.

L'utilisateur doit pouvoir utiliser son système localement ou à distance selon le mode de connexion disponible.

# 2. Architecture MASTER / SLAVE

Notre système peut comporter plusieurs couveuses appartenant à un même utilisateur.

Nous voulons adopter une architecture MASTER / SLAVE.

## MASTER

Le MASTER est le module principal.

Ses responsabilités :

- Se connecter au réseau Wi-Fi externe.
- Gérer la communication avec le backend.
- Transmettre les données des SLAVES au serveur.
- Recevoir les commandes provenant du Web.
- Identifier la couveuse concernée par chaque commande.
- Transmettre les commandes au bon SLAVE.
- Collecter les données des différents SLAVES.
- Gérer les connexions et déconnexions des SLAVES.
- Maintenir la synchronisation des données.
- Gérer les files d'attente de commandes en cas de coupure Internet.

Le MASTER est la passerelle entre les équipements locaux et Internet.

## SLAVE

Les SLAVES sont les modules secondaires.

Leurs responsabilités :

- Contrôler leur propre couveuse.
- Mesurer les paramètres de fonctionnement.
- Envoyer leurs données au MASTER.
- Recevoir les commandes du MASTER.
- Exécuter les commandes localement.
- Conserver leur fonctionnement autonome même si le MASTER est temporairement indisponible.

Un SLAVE ne doit pas avoir besoin d'une connexion Wi-Fi Internet individuelle.

# 3. Communication entre MASTER et SLAVES

Analyse le protocole de communication actuellement utilisé et détermine s'il est suffisamment fiable.

Étudie notamment :

- ESP-NOW, Wi-Fi local ou autre protocole adapté.
- L'identification unique de chaque module.
- L'association d'un SLAVE à un MASTER.
- La découverte automatique des équipements.
- Les accusés de réception (ACK).
- Les délais d'attente.
- Les retransmissions.
- La gestion des pertes de connexion.
- La détection des SLAVES hors ligne.
- La synchronisation des données.
- La gestion des commandes simultanées.
- La prévention des doublons.
- La sécurité et l'authentification des équipements.

Ne change pas de protocole sans avoir étudié les contraintes matérielles et le code existant.

# 4. Architecture MULTI-UTILISATEURS / MULTI-COUVEUSES

C'est une règle fondamentale du projet.

La plateforme est destinée à plusieurs utilisateurs.

Chaque compte utilisateur possède ses propres données et ses propres équipements.

Un utilisateur peut posséder plusieurs couveuses.

Exemple :

UTILISATEUR A

- Couveuse A1 (MASTER)
- Couveuse A2 (SLAVE)
- Couveuse A3 (SLAVE)
- Couveuse A4 (SLAVE)

UTILISATEUR B

- Couveuse B1 (MASTER)
- Couveuse B2 (SLAVE)

UTILISATEUR C

- Couveuse C1 (MASTER)

Ces utilisateurs doivent être totalement indépendants.

Règles obligatoires :

- Un utilisateur ne peut consulter que ses propres données.
- Un utilisateur ne peut commander que ses propres couveuses.
- Les données d'un compte ne doivent jamais apparaître dans un autre compte.
- Chaque couveuse doit avoir un identifiant unique.
- Chaque module ESP doit avoir une identité matérielle unique.
- Chaque SLAVE doit être associé à un MASTER et à une couveuse précise.
- Les commandes doivent toujours cibler le bon équipement.
- Le backend doit vérifier les droits avant chaque lecture ou commande.

Implémente une véritable isolation multi-tenant côté backend et base de données.

Ne te fie jamais uniquement aux identifiants envoyés par le frontend pour autoriser l'accès aux équipements.

# 5. Communication WEB → BACKEND → MASTER → SLAVE

Analyse et fiabilise le parcours des commandes.

Exemple :

1. L'utilisateur ouvre son compte.
2. Il sélectionne sa couveuse A3.
3. Il demande une modification de température.
4. Le backend vérifie que cette couveuse appartient bien à son compte.
5. Le backend identifie le MASTER associé.
6. Le backend transmet la commande au MASTER.
7. Le MASTER identifie le SLAVE A3.
8. Le MASTER transmet la commande au SLAVE.
9. Le SLAVE exécute la commande.
10. Le résultat remonte au MASTER.
11. Le MASTER transmet le résultat au backend.
12. Le frontend affiche le résultat réel à l'utilisateur.

Important : distingue bien les différents états d'une commande :

- En attente.
- Transmise au MASTER.
- Reçue par le SLAVE.
- En cours d'exécution.
- Exécutée avec succès.
- Échec.
- Expirée.

Ne considère jamais une commande comme exécutée simplement parce que le backend l'a envoyée.

# 6. Communication SLAVE → MASTER → BACKEND → WEB

Le parcours des données doit fonctionner dans l'autre sens.

Exemple :

1. Le SLAVE mesure la température et l'humidité.
2. Il transmet ses mesures au MASTER.
3. Le MASTER identifie le SLAVE source.
4. Le MASTER transmet les données au backend.
5. Le backend valide et enregistre les données.
6. Le frontend actualise les informations de la couveuse concernée.

Les données doivent conserver leur identité d'origine.

Chaque mesure doit pouvoir être associée à :

- L'utilisateur propriétaire.
- La couveuse concernée.
- L'identifiant du module ESP.
- La date et l'heure de mesure.
- Le type de mesure.
- La valeur mesurée.

# 7. Gestion intelligente des changements OFFLINE / ONLINE

Le système doit supporter les situations suivantes :

**Scénario A : Internet disponible**

- Le MASTER communique avec le backend.
- Les SLAVES communiquent avec le MASTER.
- Les données sont accessibles localement et à distance.

**Scénario B : Internet coupé**

- La couveuse continue de fonctionner.
- Les SLAVES continuent leur fonctionnement.
- Le MASTER conserve les données localement.
- Les commandes locales restent disponibles.
- Les données en attente sont conservées.

**Scénario C : Internet rétabli**

- Le MASTER se reconnecte automatiquement.
- Il synchronise les données en attente.
- Il transmet les informations manquantes.
- Il récupère les commandes en attente.
- Il évite les doublons.
- Il reprend une communication normale.

**Scénario D : MASTER indisponible**

- Les SLAVES continuent leur fonctionnement autonome.
- Les commandes locales directement accessibles restent possibles selon l'architecture retenue.
- Les mesures sont conservées localement.
- La synchronisation reprend au retour du MASTER.

**Scénario E : Un SLAVE indisponible**

- Les autres couveuses continuent normalement.
- Le MASTER identifie le SLAVE déconnecté.
- Le système affiche son état hors ligne.
- La reconnexion et la synchronisation sont automatiques.

# 8. Sécurité

Vérifie particulièrement :

- L'authentification des modules.
- L'association sécurisée MASTER / SLAVE.
- La protection des commandes.
- La validation des données reçues.
- La protection contre les commandes provenant d'un autre utilisateur.
- Les clés et secrets de communication.
- La sécurité des API.
- Les risques de rejeu de commandes.
- La protection contre les équipements non autorisés.

# 9. Audit et modifications du projet

Avant toute modification :

1. Explore le firmware complet.
2. Explore le backend.
3. Explore le frontend.
4. Identifie les protocoles actuellement utilisés.
5. Cartographie les échanges entre les modules.
6. Examine le modèle de données existant.
7. Identifie les incompatibilités avec cette architecture.

Ensuite :

- Identifie les bugs.
- Corrige les problèmes confirmés.
- Améliore les communications.
- Adapte les modèles de données si nécessaire.
- Implémente les mécanismes de synchronisation.
- Renforce l'isolation des utilisateurs.
- Vérifie que les anciennes fonctionnalités restent opérationnelles.

Ne crée pas une deuxième architecture parallèle inutilement.

# 10. Tests obligatoires

Prépare des tests couvrant :

- Un utilisateur avec une seule couveuse.
- Un utilisateur avec plusieurs couveuses.
- Plusieurs utilisateurs connectés simultanément.
- Plusieurs MASTER indépendants.
- Plusieurs SLAVES associés au même MASTER.
- Un SLAVE déconnecté.
- Un MASTER redémarré.
- Une coupure Internet.
- Le retour d'Internet.
- Des commandes simultanées.
- Des données envoyées en double.
- Des commandes destinées à une mauvaise couveuse.
- Une tentative d'accès aux données d'un autre utilisateur.
- La synchronisation après une longue période hors ligne.

# OBJECTIF FINAL

Je veux une architecture IoT professionnelle, évolutive, fiable et sécurisée.

Le système doit permettre à chaque utilisateur de gérer plusieurs couveuses indépendantes, tout en bénéficiant d'un fonctionnement local sans Internet et d'un accès distant lorsque le MASTER est connecté.

**PRIORITÉ ABSOLUE :** ne sacrifie jamais le fonctionnement autonome des couveuses pour rendre le système dépendant d'Internet.

Le MASTER est une passerelle de communication, pas un point de défaillance qui doit arrêter les couveuses.

Commence par comprendre l'architecture existante. Ne modifie rien avant d'avoir identifié les composants concernés et les conséquences des changements. Puis implémente progressivement, teste et documente chaque modification.
