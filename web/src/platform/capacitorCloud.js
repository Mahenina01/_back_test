// APK : la plateforme Cloud et le portail de secours s'ouvrent dans une WebView
// intégrée à l'application (jamais le navigateur externe). Cette WebView tourne
// dans un processus isolé, sans pont Capacitor : la page distante n'a accès à
// aucune API native de l'application.
import { DefaultWebViewOptions, InAppBrowser, ToolbarPosition } from '@capacitor/inappbrowser';

let closedListener = null;

function options(closeButtonText) {
  return {
    ...DefaultWebViewOptions,
    showURL: false,  // pas d'adresse affichée en haut, seulement le bouton de fermeture
    showToolbar: true,
    toolbarPosition: ToolbarPosition.TOP,
    showNavigationButtons: false,
    closeButtonText,
    // La session Cloud est conservée entre deux ouvertures.
    clearCache: false,
    clearSessionCache: false,
    android: { ...DefaultWebViewOptions.android, hardwareBack: true, isIsolated: true, allowZoom: false },
  };
}

async function onClosed(callback) {
  await closedListener?.remove();
  closedListener = await InAppBrowser.addListener('browserClosed', () => {
    closedListener?.remove();
    closedListener = null;
    callback?.();
  });
}

export async function openCloud(url) {
  // Fermer le Cloud ramène au choix de plateforme (la session reste ouverte).
  await onClosed(() => { window.location.hash = '#/?choisir=1'; });
  await InAppBrowser.openInWebView({ url, options: options('Changer de mode') });
}

export async function openPortal(url) {
  await onClosed(null);
  await InAppBrowser.openInWebView({ url, options: options('Fermer le portail') });
}
