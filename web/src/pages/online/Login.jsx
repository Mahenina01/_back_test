import React, { useState } from 'react';

import {
  Activity, ArrowRight, Bell, Eye, EyeOff, ShieldCheck, WifiOff,
} from 'lucide-react';
import { Navigate, useNavigate } from 'react-router-dom';

import ChickIcon from '../../components/ChickIcon';
import { Alert, Button, Field } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { platform } from '../../platform';

const USE_MOCKS = import.meta.env.DEV && import.meta.env.VITE_USE_MOCKS === 'true';

const BENEFITS = [
  { icon: Activity, title: 'Supervision en temps réel', text: 'Température, humidité et équipements de chaque couveuse.' },
  { icon: Bell, title: 'Alertes immédiates', text: 'Surchauffe, niveau d’eau, défaut moteur : rien ne passe inaperçu.' },
  { icon: WifiOff, title: 'Autonomie garantie', text: 'Sans Internet, chaque couveuse continue de réguler et d’enregistrer.' },
];

export default function Login() {
  const { user, loading: sessionLoading, login, register } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ fullName: '', email: '', password: '', confirm: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const isRegister = mode === 'register';
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });

  if (!sessionLoading && user) return <Navigate to="/dashboard" replace />;

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (isRegister && form.password !== form.confirm) { setError('Les deux mots de passe ne correspondent pas.'); return; }
    setLoading(true);
    try {
      const result = isRegister ? await register(form.fullName, form.email, form.password) : await login(form.email, form.password);
      if (result.success) navigate('/dashboard');
      else setError(result.message || (isRegister ? 'Inscription impossible.' : 'Adresse e-mail ou mot de passe incorrect.'));
    } catch {
      setError('Le serveur est injoignable. Vérifiez votre connexion Internet puis réessayez.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="grid min-h-dvh bg-canvas lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <section aria-label="Smart Incubator" className="relative hidden flex-col justify-between overflow-hidden bg-brand-soft p-12 lg:flex">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-card bg-surface shadow-card"><ChickIcon className="h-7 w-7" /></span>
          <span className="leading-tight"><span className="block text-lead font-semibold text-ink">Smart Incubator</span><span className="text-caption text-brand-ink">Supervision intelligente des couveuses</span></span>
        </div>
        <div className="max-w-md">
          <h1 className="text-[2.25rem] font-semibold leading-tight tracking-tight text-ink">Des éclosions plus sereines, chaque jour.</h1>
          <ul className="mt-8 space-y-5">
            {BENEFITS.map((item) => (
              <li key={item.title} className="flex gap-3">
                <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-control bg-surface text-brand-ink shadow-card"><item.icon className="h-[18px] w-[18px]" /></span>
                <span><span className="block text-body font-semibold text-ink">{item.title}</span><span className="text-body text-ink-soft">{item.text}</span></span>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-caption text-brand-ink">© Smart Incubator</p>
      </section>

      <section className="flex flex-col items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="flex h-10 w-10 items-center justify-center rounded-card bg-brand-soft"><ChickIcon className="h-6 w-6" /></span>
            <span className="text-lead font-semibold text-ink">Smart Incubator</span>
          </div>
          <h2 className="text-heading text-ink">{isRegister ? 'Créer votre espace' : 'Connexion'}</h2>
          <p className="mt-1 text-body text-ink-soft">{isRegister ? 'Gérez vos couveuses depuis n’importe où.' : 'Retrouvez la supervision de vos couveuses.'}</p>
          {USE_MOCKS && <Alert tone="warn" className="mt-4">Mode démonstration : le compte est enregistré uniquement dans ce navigateur.</Alert>}

          <form onSubmit={submit} className="mt-6 space-y-4" noValidate={false}>
            {isRegister && (
              <Field label="Nom complet" required>
                <input className="input-field" value={form.fullName} onChange={set('fullName')} autoComplete="name" minLength={2} />
              </Field>
            )}
            <Field label="Adresse e-mail" required>
              <input type="email" className="input-field" value={form.email} onChange={set('email')} autoComplete="email" placeholder="vous@exemple.com" />
            </Field>
            <Field label="Mot de passe" hint={isRegister ? '8 caractères minimum.' : undefined} required>
              <div className="relative">
                <input type={showPassword ? 'text' : 'password'} className="input-field pr-11" value={form.password} onChange={set('password')} minLength={8} required
                  autoComplete={isRegister ? 'new-password' : 'current-password'} />
                <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-ink-soft hover:text-ink">
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>
            {isRegister && (
              <Field label="Confirmer le mot de passe" required>
                <input type="password" className="input-field" value={form.confirm} onChange={set('confirm')} autoComplete="new-password" minLength={8} />
              </Field>
            )}
            {error && <Alert tone="crit">{error}</Alert>}
            <Button type="submit" variant="primary" size="lg" className="w-full" loading={loading} iconRight={ArrowRight}>
              {loading ? (isRegister ? 'Création du compte…' : 'Connexion…') : (isRegister ? 'Créer mon compte' : 'Se connecter')}
            </Button>
          </form>

          <p className="mt-6 text-center text-body text-ink-soft">
            {isRegister ? 'Déjà inscrit ?' : 'Pas encore de compte ?'}{' '}
            <button type="button" className="font-medium text-ink underline-offset-2 hover:underline" onClick={() => { setMode(isRegister ? 'login' : 'register'); setError(''); }}>
              {isRegister ? 'Se connecter' : 'Créer un compte'}
            </button>
          </p>
          <p className="mt-8 flex items-center justify-center gap-2 text-caption text-ink-soft"><ShieldCheck className="h-4 w-4 text-ok" /> Vos données ne sont visibles que par votre compte.</p>
          {platform.isShell && (
            <p className="mt-3 text-center"><button type="button" onClick={() => platform.openModeSelection()} className="text-caption text-ink-soft underline-offset-2 hover:underline">Changer de plateforme</button></p>
          )}
        </div>
      </section>
    </main>
  );
}
