// APK : bouton « retour » Android dans l'application locale.
// Historique de navigation d'abord, puis tableau de bord, puis mise en arrière-plan
// (l'application n'est jamais fermée brutalement par un retour).
import { App } from '@capacitor/app';

export function installBackButton() {
  const handle = App.addListener('backButton', ({ canGoBack }) => {
    const hash = window.location.hash || '#/';
    const onHome = hash.startsWith('#/offline/dashboard') || hash === '#/' || hash.startsWith('#/?');
    if (onHome) {
      App.minimizeApp();
    } else if (canGoBack) {
      window.history.back();
    } else {
      window.location.hash = hash.startsWith('#/offline') ? '#/offline/dashboard' : '#/';
    }
  });
  return () => { handle.then((listener) => listener.remove()); };
}
