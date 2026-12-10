import React, { lazy, Suspense } from 'react';

import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';

import OnlineLayout from './components/online/OnlineLayout';
import { Spinner, Toaster } from './components/ui';
import { AuthProvider } from './context/AuthContext';
import { IncubatorProvider } from './context/IncubatorContext';
import { LiveDataProvider } from './context/LiveDataContext';
import { MqttProvider } from './context/MqttContext';
import { LEAVE_PATH } from './platform';

// Page de sortie de l'APK : l'application ferme la fenêtre dès son chargement.
function LeaveToModeChoice() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
      <Spinner label="Retour au choix du mode…" />
      <a href="/dashboard" className="text-body font-medium text-ink-soft underline-offset-2 hover:underline">Rester sur le tableau de bord</a>
    </div>
  );
}

// Plateforme ONLINE (Cloud) : site Web et contenu chargé par l'application.
const Alertes = lazy(() => import('./pages/online/Alertes'));
const Commandes = lazy(() => import('./pages/online/Commandes'));
const Couveuses = lazy(() => import('./pages/online/Couveuses'));
const Dashboard = lazy(() => import('./pages/online/Dashboard'));
const Equipements = lazy(() => import('./pages/online/Equipements'));
const Historique = lazy(() => import('./pages/online/Historique'));
const Landing = lazy(() => import('./pages/landing/Landing'));
const Login = lazy(() => import('./pages/online/Login'));
const Parametres = lazy(() => import('./pages/online/Parametres'));
const Profil = lazy(() => import('./pages/online/Profil'));
const Profils = lazy(() => import('./pages/online/Profils'));
const Supervision = lazy(() => import('./pages/online/Supervision'));
const Ecran = lazy(() => import('./pages/online/Ecran'));

export default function App() {
  return (
    <MqttProvider>
      <BrowserRouter>
        <AuthProvider>
          <IncubatorProvider>
            <LiveDataProvider>
              <Toaster />
              <Suspense fallback={<Spinner label="Chargement de la page…" className="min-h-[50vh]" />}>
                <Routes>
                  <Route path="/login" element={<Login />} />
                  <Route path={LEAVE_PATH} element={<LeaveToModeChoice />} />
                  {/* Page d'accueil publique ; connecté : tableau de bord. */}
                  <Route path="/" element={<Landing />} />
                  <Route element={<OnlineLayout />}>
                    <Route path="dashboard" element={<Dashboard />} />
                    <Route path="couveuses" element={<Couveuses />} />
                    <Route path="supervision" element={<Supervision />} />
                    <Route path="ecran" element={<Ecran />} />
                    <Route path="historique" element={<Historique />} />
                    <Route path="alertes" element={<Alertes />} />
                    <Route path="commandes" element={<Commandes />} />
                    <Route path="profils" element={<Profils />} />
                    <Route path="equipements" element={<Equipements />} />
                    <Route path="parametres" element={<Parametres />} />
                    <Route path="profil" element={<Profil />} />
                    {/* Anciennes adresses */}
                    <Route path="synoptique" element={<Navigate to="/supervision" replace />} />
                    <Route path="alarmes" element={<Navigate to="/alertes" replace />} />
                    <Route path="*" element={<Navigate to="/dashboard" replace />} />
                  </Route>
                </Routes>
              </Suspense>
            </LiveDataProvider>
          </IncubatorProvider>
        </AuthProvider>
      </BrowserRouter>
    </MqttProvider>
  );
}
