import { useEffect } from 'react';

import { useSearchParams } from 'react-router-dom';

import { useLocal } from '../../services/local/LocalContext';

const KEY = 'offline.selectedModule';

// Couveuse affichée (paramètre ?module=…), mémorisée entre les pages.
export function useSelectedModule() {
  const { modules } = useLocal();
  const [params, setParams] = useSearchParams();
  const requested = params.get('module') || localStorage.getItem(KEY);
  const module = modules.find((item) => item.uid === requested) || modules[0] || null;
  useEffect(() => { if (module) localStorage.setItem(KEY, module.uid); }, [module]);
  const select = (uid) => setParams((current) => { const next = new URLSearchParams(current); next.set('module', uid); return next; }, { replace: true });
  return { module, modules, select };
}
