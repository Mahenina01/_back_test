import { useLayoutEffect } from 'react';

// Écran de lancement (#boot, dans index.html) : visible dès l'ouverture, avant le
// chargement du code. Il reste à l'écran tant qu'au moins un <BootSplash /> est
// monté (chargement de l'application, ouverture automatique du dernier mode),
// puis s'efface en fondu. C'est toujours le même élément : son animation ne
// repart jamais de zéro d'une étape à l'autre.
const FADE_MS = 250;
let holders = 0;
let hideTimer = null;

export default function BootSplash() {
  useLayoutEffect(() => {
    const splash = document.getElementById('boot');
    holders += 1;
    clearTimeout(hideTimer);
    if (splash) {
      splash.hidden = false;
      splash.classList.remove('boot-out');
    }
    return () => {
      holders -= 1;
      if (holders > 0 || !splash) return;
      splash.classList.add('boot-out');
      hideTimer = setTimeout(() => { splash.hidden = true; }, FADE_MS);
    };
  }, []);
  return null;
}
