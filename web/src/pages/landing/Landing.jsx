import React, { useEffect, useState } from 'react';

import {
  ArrowRight, BellRing, Cpu, Droplets, Egg, Globe, LineChart, MonitorSmartphone, PlayCircle, RadioTower,
  RotateCw, ServerCog, ShieldCheck, Thermometer, Wifi, WifiOff,
} from 'lucide-react';
import { Link, Navigate } from 'react-router-dom';

import Sparkline, { Ring } from '../../components/charts/Sparkline';
import Brand from '../../components/shell/Brand';
import IncubatorScene from '../../components/supervision/IncubatorScene';
import { useAuth } from '../../hooks/useAuth';
import { platform } from '../../platform';

const NAV = [
  { href: '#presentation', label: 'Présentation' },
  { href: '#fonctionnalites', label: 'Fonctionnalités' },
  { href: '#fonctionnement', label: 'Comment ça marche' },
  { href: '#modes', label: 'En ligne et sur place' },
];

const STATS = [
  { value: '24 h/24', label: 'Mesures en temps réel' },
  { value: 'Auto', label: 'Retournement et humidité' },
  { value: 'Sans Internet', label: 'Suivi sur place' },
  { value: 'Web et mobile', label: 'Pilotage à distance' },
];

const FEATURES = [
  {
    icon: Thermometer,
    title: 'Climat réglé automatiquement',
    text: 'Chauffage à réglage fin, humidificateur et ventilation suivent les consignes de chaque phase de l’incubation.',
  },
  {
    icon: MonitorSmartphone,
    title: 'Suivi à distance en temps réel',
    text: 'Température, humidité, chauffage et position du plateau, depuis le site ou l’application Android.',
  },
  {
    icon: LineChart,
    title: 'Historique et profils d’espèces',
    text: 'Courbes, tenue de consigne, export des mesures et 7 profils prêts : poule, canard, caille, pintade, dinde, oie…',
  },
  {
    icon: BellRing,
    title: 'Alertes immédiates',
    text: 'Température hors plage, manque d’eau, sonde ou moteur en défaut : l’alerte s’affiche tout de suite dans l’application.',
  },
];

const STEPS = [
  { icon: Egg, title: 'Couveuse', text: 'Mesure et régule seule' },
  { icon: RadioTower, title: 'MASTER de l’élevage', text: 'Relaie les couveuses voisines' },
  { icon: ServerCog, title: 'Serveur sécurisé', text: 'Garde l’historique' },
  { icon: MonitorSmartphone, title: 'Web et téléphone', text: 'Suivi et commandes' },
];

// Exemple d'écran (illustration) : courbes calmes autour de la consigne.
const demoTemp = Array.from({ length: 24 }, (_, i) => 37.6 + Math.sin(i / 3) * 0.12 + (i % 5) * 0.01);
const demoHum = Array.from({ length: 24 }, (_, i) => 55 + Math.sin(i / 4 + 1) * 1.6);

function useDemoTurning() {
  // Le plateau de l'illustration bascule régulièrement d'un côté à l'autre.
  const [state, setState] = useState({ side: 'left', turning: false });
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    let timer;
    const cycle = (side) => {
      timer = setTimeout(() => {
        setState({ side: null, turning: true });
        timer = setTimeout(() => {
          const next = side === 'left' ? 'right' : 'left';
          setState({ side: next, turning: false });
          cycle(next);
        }, 3200);
      }, 5000);
    };
    cycle('left');
    return () => clearTimeout(timer);
  }, []);
  return state;
}

function TelemetryCard() {
  return (
    <div className="w-[15rem] rounded-card border border-line bg-surface p-2.5 shadow-pop" aria-hidden="true">
      <div className="flex items-center justify-between">
        <p className="text-caption font-semibold text-ink">Mesures en temps réel</p>
        <span className="inline-flex items-center gap-1 rounded-full bg-ok-soft px-2 py-0.5 text-[10px] font-medium text-ok">
          <span className="h-1.5 w-1.5 rounded-full bg-ok" /> En ligne
        </span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        <div className="rounded-control border border-line p-2">
          <p className="text-[10px] text-ink-soft">Température</p>
          <p className="num text-body font-semibold text-ink">37,7 °C</p>
          <Sparkline values={demoTemp} color="chart-temp" height={24} className="mt-1 w-full" />
        </div>
        <div className="rounded-control border border-line p-2">
          <p className="text-[10px] text-ink-soft">Humidité</p>
          <p className="num text-body font-semibold text-ink">55 %</p>
          <Sparkline values={demoHum} color="chart-hum" height={24} className="mt-1 w-full" />
        </div>
        <div className="rounded-control border border-line p-2">
          <p className="text-[10px] text-ink-soft">Retournement</p>
          <p className="whitespace-nowrap text-[13px] font-semibold leading-[22px] text-ink">Toutes les 3 h</p>
          <div className="mt-1.5 h-1 rounded-full bg-surface-sunken"><div className="h-full w-2/3 rounded-full bg-brand-strong" /></div>
        </div>
        <div className="rounded-control border border-line p-2">
          <p className="text-[10px] text-ink-soft">Chauffage</p>
          <p className="num text-body font-semibold text-ink">42 %</p>
          <div className="mt-1.5 h-1 rounded-full bg-surface-sunken"><div className="h-full w-[42%] rounded-full bg-chart-temp" /></div>
        </div>
      </div>
    </div>
  );
}

function PhoneMockup() {
  return (
    <div className="w-[8.5rem] rounded-[1.6rem] border-[5px] border-ink bg-surface p-2 shadow-pop" aria-hidden="true">
      <div className="mx-auto mb-2 h-1 w-8 rounded-full bg-ink/80" />
      <p className="text-center text-[9px] font-semibold text-ink">Couveuse Poule</p>
      <div className="relative mx-auto mt-2 flex h-16 w-16 items-center justify-center">
        <div className="absolute inset-0 flex items-center justify-center"><Ring ratio={0.57} color="chart-hum" size={64} stroke={6} label="Jour 12 sur 21" /></div>
        <span className="relative text-[10px] font-semibold text-ink">J 12/21</span>
      </div>
      <div className="mt-2 rounded-md bg-ok-soft px-1.5 py-1 text-[8px] font-medium leading-tight text-ok">Humidité stable à 55 %</div>
      <div className="mt-1 rounded-md bg-brand-soft px-1.5 py-1 text-[8px] font-medium leading-tight text-brand-ink">Éclosion dans 9 jours</div>
      <div className="mt-2 flex justify-around text-ink-faint">
        <Egg className="h-3 w-3" /><RotateCw className="h-3 w-3 text-brand-strong" /><BellRing className="h-3 w-3" />
      </div>
    </div>
  );
}

function Hero() {
  const demo = useDemoTurning();
  return (
    <section id="presentation" className="relative overflow-hidden">
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-16 pt-12 sm:px-6 lg:grid-cols-[1fr_1.05fr] lg:pb-24 lg:pt-20">
        <div>
          <p className="text-body font-medium text-brand-ink">Gestion intelligente de l’incubation</p>
          <h1 className="mt-3 text-[2.25rem] font-semibold leading-[1.1] tracking-tight text-ink sm:text-[3rem]">
            La couveuse connectée que vous surveillez et pilotez à distance
          </h1>
          <p className="mt-5 max-w-xl text-lead text-ink-soft">
            Température, humidité et retournement des œufs réglés automatiquement, mesures en direct sur le web et sur
            votre téléphone, et un suivi sur place même quand Internet est coupé.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/login?inscription=1" className="inline-flex h-11 items-center gap-2 rounded-control bg-primary px-5 text-lead font-medium text-ink-inverse shadow-card ring-1 ring-inset ring-brand/70 transition-colors hover:bg-primary-hover">
              Commencer <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <a href="#fonctionnement" className="inline-flex h-11 items-center gap-2 rounded-control border border-line-strong bg-surface px-5 text-lead font-medium text-ink transition-colors hover:bg-surface-muted">
              <PlayCircle className="h-5 w-5" aria-hidden="true" /> Voir comment ça marche
            </a>
          </div>
          <dl className="mt-10 grid grid-cols-2 gap-y-5 sm:grid-cols-[repeat(4,auto)] sm:justify-start sm:divide-x sm:divide-line">
            {STATS.map((stat, index) => (
              <div key={stat.label} className={index ? 'sm:px-4' : 'sm:pr-4'}>
                <dt className="sr-only">{stat.label}</dt>
                <dd>
                  <p className="whitespace-nowrap text-[1.0625rem] font-semibold leading-7 text-brand-ink xl:text-[1.1875rem]">{stat.value}</p>
                  <p className="mt-0.5 text-caption text-ink-soft">{stat.label}</p>
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="relative mx-auto w-full max-w-xl" role="img" aria-label="Illustration : chambre d’incubation, mesures en temps réel et application mobile">
          <div className="absolute -inset-6 -z-10 rounded-[2rem] bg-gradient-to-br from-brand-soft/60 via-transparent to-ok-soft/50 blur-2xl" aria-hidden="true" />
          <div className="rounded-[1.5rem] border border-line bg-surface/80 px-4 pb-3 pt-10 shadow-card backdrop-blur sm:pr-24 sm:pt-16" aria-hidden="true">
            <IncubatorScene compact traySide={demo.side} turning={demo.turning} temperature="37,7 °C" humidite="55 %" pwmChauffage="42 %" />
          </div>
          <div className="absolute -right-3 -top-16 hidden sm:block xl:-right-14"><TelemetryCard /></div>
          <div className="absolute -bottom-14 -right-2 hidden sm:block xl:-right-10"><PhoneMockup /></div>
        </div>
      </div>
    </section>
  );
}

function Features() {
  return (
    <section id="fonctionnalites" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-10 sm:px-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map((feature) => (
          <article key={feature.title} className="rounded-card border border-line bg-surface p-5 shadow-card transition-shadow hover:shadow-pop">
            <span className="flex h-11 w-11 items-center justify-center rounded-control bg-brand-soft/70 text-brand-strong">
              <feature.icon className="h-6 w-6" strokeWidth={1.7} aria-hidden="true" />
            </span>
            <h2 className="mt-4 text-title text-ink">{feature.title}</h2>
            <p className="mt-2 text-body text-ink-soft">{feature.text}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

function HowItWorks() {
  return (
    <section id="fonctionnement" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-10 sm:px-6">
      <div className="flex flex-col gap-6 rounded-card border border-line bg-surface p-5 shadow-card lg:flex-row lg:items-center lg:gap-8 lg:p-6">
        <h2 className="text-[1.25rem] font-semibold leading-tight text-ink lg:w-36 lg:flex-shrink-0 lg:border-r lg:border-line lg:pr-6">Comment ça marche</h2>
        <ol className="grid flex-1 gap-4 sm:grid-cols-2 lg:flex lg:items-center lg:justify-between lg:gap-3">
          {STEPS.map((step, index) => (
            <li key={step.title} className="flex items-center gap-3">
              <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-control bg-surface-muted text-ink">
                <step.icon className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-body font-medium text-ink lg:whitespace-nowrap">{step.title}</span>
                <span className="block text-caption text-ink-soft">{step.text}</span>
              </span>
              {index < STEPS.length - 1 && <ArrowRight className="hidden h-4 w-4 flex-shrink-0 text-ink-faint lg:ml-2 lg:block" aria-hidden="true" />}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Modes() {
  const modes = [
    {
      icon: Globe,
      title: 'En ligne, partout',
      points: ['Toutes vos couveuses sur un même tableau de bord', 'Commandes à distance : consignes, retournement, pompe', 'Historique conservé sur le serveur'],
    },
    {
      icon: WifiOff,
      title: 'Sur place, sans Internet',
      points: ['L’application Android se connecte au Wi-Fi du MASTER', 'Mesures et commandes en direct, sans abonnement', 'Les mesures sont envoyées au serveur au retour d’Internet'],
    },
  ];
  return (
    <section id="modes" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-14 sm:px-6">
      <div className="max-w-2xl">
        <p className="text-body font-medium text-brand-ink">Deux façons de suivre vos couveuses</p>
        <h2 className="mt-2 text-[1.75rem] font-semibold leading-tight text-ink">Vos couveuses continuent de réguler, même sans réseau</h2>
        <p className="mt-3 text-lead text-ink-soft">Chaque couveuse garde ses réglages et son journal de mesures. Rien n’est perdu pendant une coupure.</p>
      </div>
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        {modes.map((mode) => (
          <article key={mode.title} className="rounded-card border border-line bg-surface p-6 shadow-card">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-control bg-brand-soft/70 text-brand-strong">
                <mode.icon className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
              </span>
              <h3 className="text-title text-ink">{mode.title}</h3>
            </div>
            <ul className="mt-4 space-y-2.5">
              {mode.points.map((point) => (
                <li key={point} className="flex items-start gap-2.5 text-body text-ink-soft">
                  <ShieldCheck className="mt-0.5 h-4 w-4 flex-shrink-0 text-ok" aria-hidden="true" /> {point}
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}

function CallToAction() {
  return (
    <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
      <div className="flex flex-col items-start gap-5 rounded-card bg-primary px-6 py-8 text-ink-inverse sm:flex-row sm:items-center sm:justify-between sm:px-10">
        <div>
          <h2 className="text-[1.5rem] font-semibold text-ink-inverse">Prêt à suivre vos couveuses ?</h2>
          <p className="mt-1 text-body text-ink-inverse/75">Créez votre compte, puis ajoutez une couveuse avec son numéro.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link to="/login?inscription=1" className="inline-flex h-11 items-center gap-2 rounded-control bg-brand px-5 text-lead font-medium text-brand-ink transition-colors hover:bg-brand-light">
            Créer un compte <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link to="/login" className="inline-flex h-11 items-center rounded-control border border-ink-inverse/30 px-5 text-lead font-medium text-ink-inverse transition-colors hover:bg-ink-inverse/10">
            Se connecter
          </Link>
        </div>
      </div>
    </section>
  );
}

// Page d'accueil publique du site (visiteurs non connectés).
export default function Landing() {
  const { user, loading } = useAuth();
  useEffect(() => { document.title = 'Smart Incubator · Couveuses connectées'; }, []);

  // Déjà connecté, ou site ouvert dans l'application : directement au tableau de bord.
  if (!loading && (user || platform.inAppWindow)) return <Navigate to="/dashboard" replace />;

  return (
    <div className="min-h-dvh bg-gradient-to-b from-surface via-canvas to-canvas">
      <header className="sticky top-0 z-30 border-b border-line bg-surface/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6">
          <a href="#presentation" aria-label="Smart Incubator, haut de la page"><Brand subtitle="Couveuses connectées" /></a>
          <nav aria-label="Sections" className="mx-auto hidden items-center gap-7 lg:flex">
            {NAV.map((item) => (
              <a key={item.href} href={item.href} className="text-body text-ink-soft transition-colors hover:text-ink">{item.label}</a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2 lg:ml-0">
            <Link to="/login?inscription=1" className="hidden h-9 items-center rounded-control bg-primary px-4 text-body font-medium text-ink-inverse ring-1 ring-inset ring-brand/70 transition-colors hover:bg-primary-hover sm:inline-flex">
              Créer un compte
            </Link>
            <Link to="/login" className="inline-flex h-9 items-center rounded-control px-3 text-body font-medium text-ink hover:bg-surface-muted">
              Se connecter
            </Link>
          </div>
        </div>
      </header>

      <main>
        <Hero />
        <Features />
        <HowItWorks />
        <Modes />
        <CallToAction />
      </main>

      <footer className="border-t border-line bg-surface">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-caption text-ink-soft sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <Brand subtitle="Couveuses connectées" />
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5"><Cpu className="h-3.5 w-3.5" aria-hidden="true" /> Régulation sur la couveuse</span>
            <span className="inline-flex items-center gap-1.5"><Wifi className="h-3.5 w-3.5" aria-hidden="true" /> Suivi en ligne ou sur place</span>
            <span className="inline-flex items-center gap-1.5"><Droplets className="h-3.5 w-3.5" aria-hidden="true" /> 7 profils d’espèces</span>
          </p>
          <p>© {new Date().getFullYear()} Smart Incubator</p>
        </div>
      </footer>
    </div>
  );
}
