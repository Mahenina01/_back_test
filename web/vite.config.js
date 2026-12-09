import { readFileSync } from 'node:fs';

import { defineConfig } from 'vite';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// Deux builds depuis le même code :
// - web (défaut) : site Cloud classique, inchangé (dist/, déployé sur Vercel) ;
// - app (`vite build --mode app`) : bundle local des applications Desktop/Android
//   (dist-app/) : choix de plateforme + plateforme OFFLINE, sans aucun CDN.
//   Le code du site Cloud n'y est pas inclus : le mode ONLINE charge l'URL Cloud.
export default defineConfig(({ mode }) => {
  const app = mode === 'app';
  return {
    base: app ? './' : '/',
    define: {
      'import.meta.env.VITE_APP_VERSION': JSON.stringify(version),
      ...(app ? { 'import.meta.env.VITE_PLATFORM': JSON.stringify('app') } : {}),
    },
    build: app ? { outDir: 'dist-app', emptyOutDir: true, assetsInlineLimit: 0 } : {},
  };
});
