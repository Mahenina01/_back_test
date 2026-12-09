// APK : la plateforme Cloud et le portail de secours s'ouvrent dans une WebView
// intégrée à l'application (jamais le navigateur externe). Cette WebView tourne
// dans un processus isolé, sans pont Capacitor : la page distante n'a accès à
// aucune API native de l'application.
import { DefaultWebViewOptions, InAppBrowser, ToolbarPosition } from '@capacitor/inappbrowser';

import { IN_APP_PARAM, LEAVE_PATH } from './index';

let closedListener = null;
let navigationListener = null;
const LEAVE_PATTERN = `.*${LEAVE_PATH}.*`;

function options(closeButtonText, extraAndroid = {}) {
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
    android: {
      ...DefaultWebViewOptions.android, hardwareBack: true, isIsolated: true, allowZoom: false, ...extraAndroid,
    },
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
  const backToChoice = () => { window.location.hash = '#/?choisir=1'; };
  // Fermer le site en ligne ramène au choix du mode (la session reste ouverte).
  await onClosed(backToChoice);
  // Bouton « Changer de mode » du menu du site : il charge LEAVE_PATH. Android
  // ferme la fenêtre tout seul (successUrlPatterns) ; l'écouteur de navigation
  // couvre les cas où la fermeture native n'aurait pas lieu.
  await navigationListener?.remove();
  navigationListener = await InAppBrowser.addListener('browserPageNavigationCompleted', (data) => {
    if (!data?.url || !new RegExp(LEAVE_PATTERN).test(data.url)) return;
    InAppBrowser.close().catch(() => {});
    backToChoice();
  });
  const target = new URL(url);
  target.searchParams.set(IN_APP_PARAM, 'android');
  await InAppBrowser.openInWebView({
    url: target.toString(),
    options: options('Changer de mode', { successUrlPatterns: [LEAVE_PATTERN] }),
  });
}

export async function openPortal(url) {
  await onClosed(null);
  await InAppBrowser.openInWebView({ url, options: options('Fermer le portail') });
}
