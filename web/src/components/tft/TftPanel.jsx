import React, { useCallback, useEffect, useState } from 'react';

import { Maximize2, RotateCw, X } from 'lucide-react';

import { Alert, Button, Card, CommandStatus } from '../ui';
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

async function enterLandscape() {
  try {
    if (document.fullscreenElement == null && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    }
  } catch { /* plein écran refusé : la vue occupe quand même toute la fenêtre */ }
  try { await window.screen?.orientation?.lock?.('landscape'); } catch { /* rotation manuelle ou automatique ci-dessous */ }
}

async function leaveLandscape() {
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
    const onFullscreen = () => { if (!document.fullscreenElement) setFull(false); };
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFullscreen);
    };
  }, [full]);

  const screen = <TftScreen {...screenProps} send={sendAndTrack} readOnly={readOnly} />;
  const status = lastKey && commands?.[lastKey];

  if (full) {
    const portrait = h > w;
    const turned = portrait && rotate;
    const availW = (turned ? h : w) - 16;
    const availH = (turned ? w : h) - 56;
    const width = Math.max(160, Math.min(availW, (availH * 4) / 3));
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-ink" role="dialog" aria-label="Écran de la couveuse">
        <div style={{ width, height: (width * 3) / 4, transform: turned ? 'rotate(90deg)' : undefined }} className="relative">
          {screen}
          <div className="absolute -bottom-11 left-0 right-0 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1 truncate text-caption text-white/80">
              {readOnly ? readOnlyReason : status ? `${status.label} : ${status.status === 'acknowledged' ? 'exécutée' : status.status === 'failed' ? `échec${status.error ? ` (${status.error})` : ''}` : 'en cours…'}` : ''}
            </div>
            {portrait && (
              <Button size="sm" icon={RotateCw} onClick={() => setRotate((value) => !value)}>
                {rotate ? 'Droit' : 'Pivoter'}
              </Button>
            )}
            <Button size="sm" icon={X} onClick={close}>Fermer</Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {readOnly && <Alert tone="warn" title="Lecture seule">{readOnlyReason}</Alert>}
      <Card padding="none" className="overflow-hidden">
        <div className="mx-auto w-full max-w-3xl p-2 sm:p-4">
          <div className="aspect-[4/3] w-full">{screen}</div>
        </div>
      </Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CommandStatus command={status} />
        <Button variant="primary" icon={Maximize2} onClick={open}>Plein écran (paysage)</Button>
      </div>
      <p className="text-caption text-ink-soft">
        Touchez l’écran comme celui de la couveuse : Menu, cartes, cases et boutons envoient les mêmes ordres.
        Tournez le téléphone ou touchez « Plein écran » pour l’afficher en grand.
      </p>
    </div>
  );
}
