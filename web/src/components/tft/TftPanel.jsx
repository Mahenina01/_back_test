import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { Maximize2, RotateCw, X } from 'lucide-react';

import { platform } from '../../platform';
import { Alert, Button, CommandStatus } from '../ui';
import TftScreen from './TftScreen';

function useViewport() {
  const read = () => ({ w: window.innerWidth, h: window.innerHeight });
  const [size, setSize] = useState(read);
  useEffect(() => {
    const update = () => setSize(read());
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);
  return size;
}

const isNative = () => platform.kind === 'android' || platform.kind === 'ios';

// Paysage et plein écran. Dans l'APK : modules natifs (orientation verrouillée,
// barre d'état masquée) ; dans un navigateur : API plein écran et orientation.
// Renvoie true si l'orientation paysage a été obtenue.
async function enterLandscape() {
  if (isNative()) {
    try {
      const [{ ScreenOrientation }, { StatusBar }] = await Promise.all([
        import('@capacitor/screen-orientation'), import('@capacitor/status-bar'),
      ]);
      StatusBar.hide().catch(() => {});
      await ScreenOrientation.lock({ orientation: 'landscape' });
      return true;
    } catch { return false; }
  }
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    }
  } catch { /* plein écran refusé : la vue occupe quand même toute la fenêtre */ }
  try { await window.screen.orientation.lock('landscape'); return true; } catch { return false; }
}

async function leaveLandscape() {
  if (isNative()) {
    try {
      const [{ ScreenOrientation }, { StatusBar }] = await Promise.all([
        import('@capacitor/screen-orientation'), import('@capacitor/status-bar'),
      ]);
      await ScreenOrientation.unlock();
      await StatusBar.show();
    } catch { /* sans effet */ }
    return;
  }
  try { window.screen?.orientation?.unlock?.(); } catch { /* sans effet */ }
  try { if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* sans effet */ }
}

// Écran de la couveuse dans l'application : même affichage et mêmes touches
// que l'écran tactile. En plein écran, il occupe tout le téléphone ; tenu en
// portrait, il est pivoté pour être lu en paysage.
export default function TftPanel({
  commands, send, readOnly, readOnlyReason, ...screenProps
}) {
  const [full, setFull] = useState(false);
  const [rotate, setRotate] = useState(true);
  const [lastKey, setLastKey] = useState(null);
  const { w, h } = useViewport();

  const sendAndTrack = useCallback((key, actuator, action, label) => {
    setLastKey(key);
    send(key, actuator, action, { label }).catch(() => {});
  }, [send]);

  const open = () => { setFull(true); setRotate(true); enterLandscape(); };
  const close = () => { setFull(false); leaveLandscape(); };
  useEffect(() => {
    if (!full) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') close(); };
    const onFullscreen = () => { if (!document.fullscreenElement && !isNative()) setFull(false); };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFullscreen);
    };
  }, [full]);
  // Quitter la page en plein écran (bouton retour du téléphone) : orientation libérée.
  useEffect(() => () => { leaveLandscape(); }, []);

  const status = lastKey && commands?.[lastKey];
  const statusText = readOnly ? readOnlyReason : status ? `${status.label} : ${status.status === 'acknowledged' ? 'exécutée' : status.status === 'failed' || status.status === 'expired' ? `échec${status.error ? ` (${status.error})` : ''}` : 'en cours…'}` : '';

  if (full) {
    // Tout l'écran du téléphone ; tenu en portrait, la vue est pivotée.
    const portrait = h > w;
    const turned = portrait && rotate;
    const boxW = turned ? h : w;
    const boxH = turned ? w : h;
    return createPortal(
      <div className="fixed inset-0 z-[1000] overflow-hidden bg-white" role="dialog" aria-modal="true" aria-label="Écran de la couveuse">
        <div className="absolute left-1/2 top-1/2" style={{
          width: boxW, height: boxH, transform: `translate(-50%, -50%)${turned ? ' rotate(90deg)' : ''}`, touchAction: 'manipulation',
        }}>
          <TftScreen {...screenProps} send={sendAndTrack} readOnly={readOnly} aspect={boxW / boxH} />
          <div className="absolute right-2 top-2 flex flex-col gap-2">
            <button type="button" onClick={close} aria-label="Fermer le plein écran"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-ink/70 text-white shadow-pop active:bg-ink">
              <X className="h-5 w-5" />
            </button>
            {portrait && (
              <button type="button" onClick={() => setRotate((value) => !value)} aria-label={rotate ? 'Afficher droit' : 'Pivoter'}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-ink/70 text-white shadow-pop active:bg-ink">
                <RotateCw className="h-5 w-5" />
              </button>
            )}
          </div>
          {statusText && (
            <div className="pointer-events-none absolute bottom-2 left-1/2 max-w-[90%] -translate-x-1/2 truncate rounded-full bg-ink/75 px-3 py-1 text-caption text-white">
              {statusText}
            </div>
          )}
        </div>
      </div>,
      document.body,
    );
  }

  const screen = <TftScreen {...screenProps} send={sendAndTrack} readOnly={readOnly} />;
  const name = screenProps.info?.name;
  return (
    <div className="space-y-4">
      {readOnly && <Alert tone="warn" title="Lecture seule">{readOnlyReason}</Alert>}
      {/* Cadre sombre : on voit tout de suite que c'est l'écran de la couveuse, à distance. */}
      <figure className="mx-auto w-full max-w-3xl rounded-[20px] bg-device p-2.5 shadow-pop sm:p-4">
        <figcaption className="mb-2 flex items-center justify-between gap-3 px-1 text-label uppercase text-ink-inverse/60 sm:mb-3">
          <span className="flex items-center gap-1.5">
            <span className={`h-1.5 w-1.5 rounded-full ${readOnly ? 'bg-warn' : 'animate-soft-pulse bg-ok'}`} aria-hidden="true" />
            {readOnly ? 'Lecture seule' : 'Miroir en direct'}
          </span>
          {name && <span className="truncate normal-case tracking-normal">{name}</span>}
        </figcaption>
        <div className="aspect-[4/3] w-full overflow-hidden rounded-[10px] ring-1 ring-ink-inverse/10">{screen}</div>
      </figure>
      <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-3">
        <CommandStatus command={status} />
        <Button variant="secondary" icon={Maximize2} onClick={open}>Plein écran</Button>
      </div>
      <p className="mx-auto w-full max-w-3xl text-caption text-ink-soft">
        Touchez l’écran comme celui de la couveuse : Menu, cartes, cases et boutons envoient les mêmes ordres.
        Tournez le téléphone ou touchez « Plein écran » pour l’afficher en grand.
      </p>
    </div>
  );
}
