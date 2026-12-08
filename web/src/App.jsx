import React, { lazy, Suspense } from 'react';

import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
} from 'react-router-dom';

import Layout from './components/Layout';
import { AuthProvider } from './context/AuthContext';
import { IncubatorProvider } from './context/IncubatorContext';
import { LiveDataProvider } from './context/LiveDataContext';
import { MqttProvider } from './context/MqttContext';

const Alarmes = lazy(() => import('./pages/Alarmes'));
const Commandes = lazy(() => import('./pages/Commandes'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Equipements = lazy(() => import('./pages/Equipements'));
const Historique = lazy(() => import('./pages/Historique'));
const Login = lazy(() => import('./pages/Login'));
const Parametres = lazy(() => import('./pages/parametres'));
const Profils = lazy(() => import('./pages/Profils'));
const Synoptique = lazy(() => import('./pages/Synoptique'));

function App() {
  return (
    <MqttProvider>
      <BrowserRouter>
        <AuthProvider>
          <IncubatorProvider>
            <LiveDataProvider>
              <Suspense fallback={
                <div
                  className="flex min-h-screen items-center justify-center text-sm text-[var(--color-ink-soft)]"
                  role="status"
                  aria-live="polite"
                >
                  Chargement de la page…
                </div>
              }>
                <Routes>
                  <Route path="/login" element={<Login />} />
                  <Route path="/" element={<Layout />}>
                    <Route index element={<Navigate to="/dashboard" replace />} />
                    <Route path="dashboard" element={<Dashboard />} />
                    <Route path="synoptique" element={<Synoptique />} />
                    <Route path="historique" element={<Historique />} />
                    <Route path="commandes" element={<Commandes />} />
                    <Route path="profils" element={<Profils />} />
                    <Route path="alarmes" element={<Alarmes />} />
                    <Route path="parametres" element={<Parametres />} />
                    <Route path="equipements" element={<Equipements />} />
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

export default App;