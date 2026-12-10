import React, { lazy, Suspense, useEffect } from 'react';

import {
  HashRouter, Navigate, Route, Routes,
} from 'react-router-dom';

import { Spinner, Toaster } from './components/ui';
import ModeSelection from './pages/mode-selection/ModeSelection';
import { platform } from './platform';
import OfflineLayout from './pages/offline/OfflineLayout';
import { LocalProvider } from './services/local/LocalContext';

const OfflineDashboard = lazy(() => import('./pages/offline/OfflineDashboard'));
const OfflineCouveuses = lazy(() => import('./pages/offline/OfflineCouveuses'));
const OfflineSupervision = lazy(() => import('./pages/offline/OfflineSupervision'));
const OfflineEcran = lazy(() => import('./pages/offline/OfflineEcran'));
const OfflineHistorique = lazy(() => import('./pages/offline/OfflineHistorique'));
const OfflineAlertes = lazy(() => import('./pages/offline/OfflineAlertes'));
const OfflineConnexion = lazy(() => import('./pages/offline/OfflineConnexion'));
const OfflineEquipements = lazy(() => import('./pages/offline/OfflineEquipements'));
const OfflineReseau = lazy(() => import('./pages/offline/OfflineReseau'));
const OfflineSysteme = lazy(() => import('./pages/offline/OfflineSysteme'));
const AddCouveuse = lazy(() => import('./pages/setup/AddCouveuse'));
const OfflineParametres = lazy(() => import('./pages/offline/OfflineParametres'));

// Racine des applications Desktop / Android (build `--mode app`) : tout est
// embarqué localement (HashRouter : fonctionne depuis app:// et http://localhost).
export default function AppPlatform() {
  useEffect(() => {
    if (platform.kind !== 'android') return undefined;
    let remove = () => {};
    import('./platform/capacitorApp.js').then(({ installBackButton }) => { remove = installBackButton(); });
    return () => remove();
  }, []);
  return (
    <HashRouter>
      <Toaster />
      <Suspense fallback={<Spinner />}>
        <Routes>
          <Route path="/" element={<ModeSelection />} />
          <Route path="/offline" element={<LocalProvider><OfflineLayout /></LocalProvider>}>
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<OfflineDashboard />} />
            <Route path="couveuses" element={<OfflineCouveuses />} />
            <Route path="supervision" element={<OfflineSupervision />} />
            <Route path="ecran" element={<OfflineEcran />} />
            <Route path="historique" element={<OfflineHistorique />} />
            <Route path="alertes" element={<OfflineAlertes />} />
            <Route path="connexion" element={<OfflineConnexion />} />
            <Route path="equipements" element={<OfflineEquipements />} />
            <Route path="reseau" element={<OfflineReseau />} />
            <Route path="systeme" element={<OfflineSysteme />} />
            <Route path="ajout" element={<AddCouveuse />} />
            <Route path="parametres" element={<OfflineParametres />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </HashRouter>
  );
}
