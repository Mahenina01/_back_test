import React, { useEffect, useRef, useState } from 'react';

import {
  ArrowRight, Cloud, HardDrive, PlusCircle, ShieldCheck, Users, Wifi, WifiOff,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import Brand from '../../components/shell/Brand';
import { Alert, Badge, Toggle } from '../../components/ui';
import { cx } from '../../lib/format';
import { CLOUD_URL, platform } from '../../platform';

const MODES = {
  offline: {
    icon: WifiOff,
    title: 'Hors ligne',
    lead: 'Sans Internet, directement avec vos couveuses.',
    points: [
      { icon: Wifi, text: 'Connexion directe au MASTER (Wi-Fi du module ou réseau local)' },
      { icon: HardDrive, text: 'Mesures, historique et alertes enregistrés sur cet appareil' },
      { icon: ShieldCheck, text: 'Aucun compte, aucune donnée envoyée sur Internet' },
    ],
    action: 'Ouvrir le mode local',
  },
  online: {
    icon: Cloud,
    title: 'En ligne',
    lead: 'Votre espace en ligne, depuis n’importe où.',
    points: [
      { icon: Users, text: 'Compte, sessions et accès multi-utilisateurs' },
      { icon: Cloud, text: 'Toutes vos installations MASTER / SLAVE et leur historique complet' },
      { icon: ShieldCheck, text: 'Ouvert dans l’application, jamais dans un navigateur externe' },
    ],
    action: 'Ouvrir l’espace en ligne',
  },
};

export default function ModeSelection() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const lastMode = platform.getLastMode();
  const [autoOpen, setAutoOpen] = useState(platform.getAutoOpen());
  const [opening, setOpening] = useState(null);
  const [error, setError] = useState('');
  const autoTried = useRef(false);

  const open = async (mode) => {
    setError('');
    setOpening(mode);
    try {
      if (mode === 'offline') {
        platform.setLastMode('offline');
        navigate('/offline/dashboard');
        return;
      }
      await platform.openOnline();
    } catch (err) {
      setError(err.message || 'Ouverture impossible.');
    } finally {
      setOpening(null);
    }
  };

  // Démarrage : réouvre le dernier mode choisi, sauf retour volontaire à ce choix.
  useEffect(() => {
    if (autoTried.current || params.get('choisir') || !autoOpen || !lastMode) return;
    autoTried.current = true;
    open(lastMode);
  }, []);

  return (
    <main className="flex min-h-dvh flex-col bg-canvas safe-top safe-bottom">
      <header className="flex items-center justify-between px-4 py-4 sm:px-8">
        <Brand subtitle="Choix de la plateforme" />
        <Badge tone="outline" size="sm">v{platform.version}</Badge>
      </header>
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center px-4 pb-10 sm:px-8">
        <h1 className="text-heading text-ink sm:text-[2rem] sm:leading-10">Comment voulez-vous travailler ?</h1>
        <p className="mt-2 max-w-2xl text-body text-ink-soft">
          Vous pouvez changer à tout moment. Changer de mode ne supprime aucune donnée locale, ne modifie pas vos couveuses et ne vous déconnecte pas de votre espace en ligne.
        </p>
        {error && <Alert tone="crit" className="mt-5" title="Ouverture impossible">{error}</Alert>}
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          {Object.entries(MODES).map(([mode, item]) => (
            <button key={mode} type="button" onClick={() => open(mode)} disabled={Boolean(opening)}
              className={cx('group flex flex-col rounded-card border bg-surface p-5 text-left shadow-card transition-colors hover:border-brand-strong focus-visible:border-brand-strong sm:p-6',
                lastMode === mode ? 'border-brand-strong/60' : 'border-line')}>
              <span className="flex items-center justify-between gap-3">
                <span className={cx('flex h-11 w-11 items-center justify-center rounded-card', mode === 'offline' ? 'bg-ok-soft text-ok' : 'bg-info-soft text-info')}>
                  <item.icon className="h-5 w-5" />
                </span>
                {lastMode === mode && <Badge tone="brand" size="sm">Dernier choix</Badge>}
              </span>
              <span className="mt-4 text-title text-ink">{item.title}</span>
              <span className="mt-1 text-body text-ink-soft">{item.lead}</span>
              <ul className="mt-4 space-y-2.5">
                {item.points.map((point) => (
                  <li key={point.text} className="flex gap-2.5 text-body text-ink-soft"><point.icon className="mt-0.5 h-4 w-4 flex-shrink-0 text-ink-faint" />{point.text}</li>
                ))}
              </ul>
              <span className="mt-6 inline-flex items-center gap-2 text-body font-semibold text-ink">
                {opening === mode ? 'Ouverture…' : item.action}
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </button>
          ))}
        </div>
        <button type="button" onClick={() => { platform.setLastMode('offline'); navigate('/offline/ajout'); }}
          className="mt-4 flex w-full items-center gap-3 rounded-card border border-dashed border-line bg-surface px-5 py-4 text-left transition-colors hover:border-brand-strong">
          <PlusCircle className="h-5 w-5 flex-shrink-0 text-brand-ink" />
          <span className="min-w-0 flex-1">
            <span className="block text-body font-semibold text-ink">Ajouter une couveuse</span>
            <span className="block text-caption text-ink-soft">Assistant d’installation : choisir son rôle (MASTER ou SLAVE), sa clé et son Wi-Fi, sur place.</span>
          </span>
          <ArrowRight className="h-4 w-4 text-ink-soft" />
        </button>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
          <label className="flex items-center gap-3 text-body text-ink-soft">
            <Toggle label="Ouvrir directement mon dernier choix au démarrage" checked={autoOpen} onChange={(next) => { platform.setAutoOpen(next); setAutoOpen(next); }} />
            Ouvrir directement mon dernier choix au démarrage
          </label>
          <p className="num text-caption text-ink-faint">{new URL(CLOUD_URL).host}</p>
        </div>
      </div>
    </main>
  );
}
