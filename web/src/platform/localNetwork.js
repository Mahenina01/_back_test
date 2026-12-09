// APK Android 17+ : autorisation d'accès au réseau local avant de joindre le MASTER.
import { registerPlugin } from '@capacitor/core';

const LocalNetwork = registerPlugin('LocalNetwork');

export async function ensureLocalNetworkPermission() {
  try {
    const { state } = await LocalNetwork.request();
    return state === 'granted';
  } catch {
    return true; // plugin absent (anciennes versions) : pas d'autorisation requise
  }
}
