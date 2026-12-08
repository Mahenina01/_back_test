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
| `DEVICE_API_KEY` | Clé secrète partagée avec `CLOUD_DEVICE_KEY` du firmware |
| `APP_ORIGIN` | `https://esp32-led-control-sage.vercel.app` |

L’API de production utilise automatiquement `/api` sur le même domaine; aucune variable `VITE_API_URL` n’est nécessaire. Ne mettez aucune valeur secrète dans le code ou dans une variable `VITE_*`. Les variables `BOOTSTRAP_ADMIN_*` créent le compte admin lors de la première initialisation de la base. Pour changer le mot de passe ensuite, utilisez une procédure de réinitialisation dédiée plutôt que de compter sur ces variables.

4. Enregistrez les variables puis lancez un nouveau déploiement **Production**. La base et ses tables sont initialisées lors de la première requête API.
5. Testez `https://esp32-led-control-sage.vercel.app/api?path=health`. Une réponse `{"status":"ok"}` confirme que l’API et PostgreSQL répondent.

## Connecter le firmware

Créez une couveuse après connexion admin. Son identifiant, affiché dans le sélecteur de couveuse, doit correspondre à `CLOUD_INCUBATOR_ID` dans le fichier privé `src/cloud_secrets.h` (ignoré par Git). Vérifiez aussi que le SSID et le mot de passe Wi-Fi y sont renseignés. Réglez `CLOUD_API_URL` sur `https://esp32-led-control-sage.vercel.app/api` et `CLOUD_DEVICE_KEY` sur la même valeur secrète que `DEVICE_API_KEY`.

Pour HTTPS, `CLOUD_ROOT_CA` doit contenir le certificat PEM de l’autorité racine qui valide le certificat TLS du domaine Vercel. Le firmware refuse volontairement la connexion HTTPS si ce certificat manque; ne désactivez pas la validation TLS. Après configuration, recompilez et téléversez le firmware.

La LED de diagnostic sur GPIO17 est commandée directement par MQTT, sans passer par l’API : l’interface publie une commande JSON sur `esp32-devkit-v1/commands/debug-led`, et l’ESP32 publie l’état confirmé sur `esp32-devkit-v1/state/debug-led`. Le navigateur s’abonne aussi à `esp32-devkit-v1/status` pour l’état de connexion.

Les autres données cloud et commandes applicatives utilisent l’API HTTPS. `CLOUD_ROOT_CA` sert à vérifier le certificat TLS de Vercel pour ce lien; elle n’est pas nécessaire à la commande LED via MQTT. Dans EMQX, limitez les permissions du compte navigateur à publier la commande de la LED et à lire son état ainsi que le statut. N’utilisez pas de compte administrateur EMQX dans les variables `VITE_*`, car elles sont visibles depuis le navigateur.
