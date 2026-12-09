import React, { lazy, Suspense } from 'react';

import ReactDOM from 'react-dom/client';

import BootSplash from './components/shell/BootSplash';
import './index.css';

// Build web : site Cloud. Build application (--mode app) : choix de plateforme
// + plateforme OFFLINE. La condition est résolue à la compilation : chaque build
// n'embarque que son propre code.
const Root = import.meta.env.VITE_PLATFORM === 'app'
  ? lazy(() => import('./AppPlatform.jsx'))
  : lazy(() => import('./App.jsx'));

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Suspense fallback={<BootSplash />}>
      <Root />
    </Suspense>
  </React.StrictMode>,
);
