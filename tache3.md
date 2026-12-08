
# REFONTE UI/UX PROFESSIONNELLE — PLATEFORME IoT DE GESTION DES COUVEUSES

Tu es un UI/UX Designer senior, Product Designer et Frontend Engineer spécialisé dans la conception de plateformes SaaS professionnelles, dashboards IoT et applications Web responsives.

Ta mission est d'améliorer entièrement le design, l'expérience utilisateur (UX), l'organisation et la structure de notre application Web.

Je ne veux pas simplement quelques changements de couleurs ou de boutons. Je veux une véritable interface professionnelle, cohérente, moderne et agréable à utiliser, comparable aux meilleures plateformes SaaS et IoT du marché.

## 1. Direction artistique

Crée une identité visuelle professionnelle adaptée à une plateforme de gestion intelligente de couveuses.

Le design doit être :

- Moderne et élégant.
- Professionnel et crédible.
- Épuré, sans surcharge visuelle.
- Cohérent sur toutes les pages.
- Facile à comprendre et à utiliser.
- Adapté à une application de supervision IoT.
- Visuellement agréable, sans donner l'impression d'un template générique généré automatiquement.

Évite les interfaces trop colorées, les dégradés excessifs, les effets lumineux inutiles, les animations permanentes et les éléments décoratifs qui nuisent à la lisibilité.

Privilégie une esthétique SaaS Premium.

## 2. Respect strict de la charte graphique

Avant toute modification, identifie les couleurs déjà définies dans le projet.

Analyse :

- Les couleurs principales.
- Les couleurs secondaires.
- Les couleurs de fond.
- Les couleurs des textes.
- Les couleurs des bordures.
- Les couleurs des boutons.
- Les couleurs des états des équipements.

Conserve les couleurs officielles de notre projet lorsqu'elles existent.

Si la charte graphique n'est pas suffisamment définie, propose une palette professionnelle et centralisée.

Définis des variables CSS ou des tokens de design pour éviter les couleurs dispersées dans les composants.

Utilise une logique cohérente :

- Couleur primaire : identité de la plateforme.
- Couleur secondaire : éléments complémentaires.
- Vert : fonctionnement normal et succès.
- Orange : avertissement et attention.
- Rouge : erreur, danger et état critique.
- Gris : informations neutres et équipements inactifs.

Attention : les couleurs doivent toujours être accompagnées de textes ou d'indicateurs visuels pour garantir une bonne compréhension.

## 3. Structure générale de l'application

Réorganise l'interface avec une véritable architecture de dashboard professionnel.

### Sidebar

Crée une navigation latérale claire et bien organisée.

Elle doit comporter les rubriques adaptées aux fonctionnalités réelles du projet, par exemple :

- Tableau de bord.
- Mes couveuses.
- Supervision en temps réel.
- Historique.
- Alertes et notifications.
- Gestion des équipements.
- Paramètres.
- Profil utilisateur.

La navigation doit être intuitive, avec une hiérarchie visuelle claire.

Sur ordinateur, la sidebar peut être fixe ou rétractable.

Sur mobile, elle doit devenir un menu adapté aux petits écrans.

### Header

Le header doit intégrer :

- Le titre de la page actuelle.
- Un fil d'Ariane lorsque nécessaire.
- Les notifications.
- L'état de connexion.
- Le profil utilisateur.
- Les actions principales de la page.

Évite de surcharger le header.

### Zone principale

Organise chaque page avec :

- Des titres explicites.
- Des descriptions courtes.
- Des espaces bien équilibrés.
- Des cartes cohérentes.
- Des tableaux lisibles.
- Des actions facilement accessibles.

## 4. Tableau de bord professionnel

Le tableau de bord doit présenter immédiatement les informations essentielles.

Exemples de données à afficher selon les fonctionnalités existantes :

- Nombre total de couveuses.
- Couveuses en ligne.
- Couveuses hors ligne.
- Alertes actives.
- Température actuelle.
- Humidité actuelle.
- État général des équipements.
- Activité récente.

Les informations doivent être hiérarchisées.

Ne mets pas toutes les informations au même niveau visuel.

Les indicateurs importants doivent être immédiatement visibles.

## 5. Interface de supervision des couveuses

C'est l'une des parties les plus importantes du projet.

Chaque couveuse doit disposer d'une interface de supervision claire.

Afficher, selon les données disponibles :

- Nom de la couveuse.
- Identifiant.
- État de connexion.
- Mode OFFLINE ou ONLINE.
- Rôle MASTER ou SLAVE.
- Température.
- Humidité.
- État du chauffage.
- Ventilation.
- Retournement des œufs.
- Alarmes.
- Dernière communication.

Utilise des cartes professionnelles, des indicateurs visuels et des graphiques lisibles.

Les informations doivent être actualisées en fonction des vraies données reçues du système.

Ne crée pas de fausses données pour rendre le dashboard visuellement plus rempli.

## 6. Gestion des couveuses MASTER / SLAVE

L'interface doit rendre l'architecture matérielle compréhensible.

Présente clairement :

- Le module MASTER.
- Les modules SLAVE associés.
- Les couveuses appartenant à l'utilisateur.
- Les connexions entre les équipements.
- Les états de communication.
- Les équipements indisponibles.

Utilise une représentation visuelle claire de la relation MASTER / SLAVE.

Un utilisateur doit comprendre facilement quelle couveuse est associée à quel module.

Il doit pouvoir identifier rapidement les équipements qui rencontrent un problème.

## 7. Responsive Design

L'application doit être parfaitement utilisable sur :

- Ordinateurs de bureau.
- Ordinateurs portables.
- Tablettes.
- Smartphones Android.
- Smartphones iPhone.

Ne te contente pas de réduire la largeur des composants.

Adapte réellement la structure selon les écrans.

Sur mobile :

- Navigation accessible.
- Cartes réorganisées.
- Tableaux adaptés ou transformés en listes.
- Boutons suffisamment grands.
- Textes lisibles.
- Graphiques adaptés.
- Aucun débordement horizontal.
- Formulaires faciles à utiliser.

Teste plusieurs dimensions d'écran.

## 8. Composants et cohérence visuelle

Crée ou améliore un système de composants réutilisables :

- Buttons.
- Cards.
- Inputs.
- Modals.
- Dropdowns.
- Badges.
- Tables.
- Notifications.
- Graphiques.
- Indicateurs de connexion.
- Composants de supervision.

Tous les composants doivent partager les mêmes règles visuelles.

Évite de créer plusieurs styles différents pour des éléments qui remplissent la même fonction.

## 9. UX et interactions

Améliore les interactions :

- Feedback après une action.
- Notifications de succès et d'erreur.
- Confirmation avant les actions sensibles.
- États de chargement.
- États vides.
- Messages d'erreur compréhensibles.
- Indicateurs de synchronisation.
- Actualisation des données.
- Navigation fluide.

Les états OFFLINE et ONLINE doivent être clairement visibles.

Une commande en attente ne doit pas être présentée comme exécutée.

L'interface doit toujours refléter l'état réel des équipements.

## 10. Typographie et espacements

Définis une hiérarchie typographique cohérente :

- Titres principaux.
- Sous-titres.
- Titres de sections.
- Textes descriptifs.
- Données numériques.
- Informations secondaires.

Utilise des tailles, poids et espacements réguliers.

Les températures, pourcentages et mesures doivent être particulièrement lisibles.

Évite les textes trop petits et les espacements irréguliers.

## 11. Graphiques et visualisation des données

Les graphiques doivent être utiles à la supervision.

Prévois selon les fonctionnalités disponibles :

- Évolution de température.
- Évolution d'humidité.
- Historique des mesures.
- Activité des équipements.
- Historique des alertes.

Utilise des unités correctes, des axes lisibles et des périodes compréhensibles.

Prévois les états sans données.

Ne simule jamais des données réelles dans les graphiques de production.

## 12. Qualité technique et performance

Pendant la refonte :

- Conserve les fonctionnalités existantes.
- Ne casse pas les API.
- Ne modifie pas les règles métier sans nécessité.
- Ne supprime pas les interactions fonctionnelles.
- Évite les composants inutilement complexes.
- Réutilise les composants existants lorsqu'ils sont de bonne qualité.
- Optimise le chargement des pages.
- Évite les rendus inutiles.
- Respecte l'accessibilité.
- Vérifie la cohérence avec le backend.

Le design doit être intégré proprement dans l'architecture actuelle du projet.

## 13. Méthode de travail

Avant de commencer :

1. Explore toute la structure du frontend.
2. Identifie les pages existantes.
3. Analyse les composants.
4. Examine la charte graphique actuelle.
5. Identifie les problèmes de navigation.
6. Repère les incohérences visuelles.
7. Identifie les problèmes responsive.

Ensuite, établis un plan de refonte et réalise les modifications progressivement.

Ne te limite pas à la page d'accueil : l'ensemble des pages doit bénéficier de la même qualité de conception.

## 14. Résultat attendu

Je veux obtenir une plateforme Web qui donne immédiatement une impression de professionnalisme.

Un utilisateur doit pouvoir :

- Comprendre rapidement son tableau de bord.
- Gérer facilement plusieurs couveuses.
- Identifier ses équipements MASTER et SLAVE.
- Consulter les mesures.
- Comprendre les états ONLINE et OFFLINE.
- Accéder facilement aux commandes.
- Consulter les historiques et les alertes.
- Utiliser confortablement la plateforme depuis son téléphone.

**RÈGLE FINALE :** ne fais pas une simple retouche esthétique. Améliore réellement la structure, la hiérarchie visuelle, l'expérience utilisateur et la cohérence de toute l'application.

Travaille comme si tu concevais un produit SaaS IoT destiné à être commercialisé auprès de vrais clients.
