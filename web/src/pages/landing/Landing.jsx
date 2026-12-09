import React, { useCallback, useEffect, useState } from 'react';

import {
  ArrowRight, BellRing, ChevronLeft, ChevronRight, Cpu, Droplets, Egg, Globe, LineChart, MonitorSmartphone,
  PlayCircle, RadioTower, RotateCw, ServerCog, ShieldCheck, Thermometer, Wifi, WifiOff,
} from 'lucide-react';
import { Link, Navigate } from 'react-router-dom';

import Sparkline, { Ring } from '../../components/charts/Sparkline';
import Brand from '../../components/shell/Brand';
import IncubatorScene from '../../components/supervision/IncubatorScene';
import { useAuth } from '../../hooks/useAuth';
import { cx } from '../../lib/format';
import { platform } from '../../platform';
import duckPhoto from './images/duck.jpg';
import eggsPhoto from './images/eggs.jpg';
import flockPhoto from './images/flock.jpg';
import hatchingPhoto from './images/hatching.jpg';
import henPhoto from './images/hen.jpg';

const NAV = [
  { href: '#accueil', label: 'Accueil' },
  { href: '#en-direct', label: 'En direct' },
  { href: '#fonctionnalites', label: 'Fonctionnalités' },
  { href: '#fonctionnement', label: 'Comment ça marche' },
  { href: '#modes', label: 'En ligne et sur place' },
];

// Diaporama d'en-tête : photos libres de droits (Wikimedia Commons, crédits en pied de page).
const SLIDES = [
  {
    image: duckPhoto,
    position: 'center 40%',
    eyebrow: 'Canards, poules, cailles, pintades…',
    title: 'Faites éclore plus. Surveillez moins.',
    text: 'Votre couveuse règle seule la température, l’humidité et le retournement. Vous suivez tout depuis votre téléphone.',
  },
  {
    image: hatchingPhoto,
    position: 'center 45%',
    eyebrow: 'Éclosion',
    title: 'Chaque œuf compte. Ne ratez plus une éclosion.',
    text: 'Une alerte dès qu’une mesure sort de la plage : vous réagissez avant qu’il ne soit trop tard.',
  },
  {
    image: eggsPhoto,
    position: 'center 55%',
    eyebrow: 'Retournement automatique',
    title: 'Vos œufs retournés à l’heure, jour et nuit.',
    text: 'Le plateau bascule tout seul selon l’intervalle choisi, et vous voyez sa position en direct.',
  },
  {
    image: flockPhoto,
    position: 'center 60%',
    eyebrow: 'Tout votre élevage',
    title: 'Toutes vos couveuses sur un seul écran.',
    text: 'En ligne depuis n’importe où, ou sur place même quand Internet est coupé.',
  },
];

const SPECIES = [
  { image: henPhoto, title: 'Poules et poussins', text: 'Profil 21 jours prêt à l’emploi' },
  { image: duckPhoto, title: 'Canards', text: 'Canard commun et canard de Barbarie' },
  { image: eggsPhoto, title: 'Cailles, pintades, dindes, oies', text: '7 profils d’espèces, modifiables' },
];

const CREDITS = [
  { what: 'Canard', author: 'Basile Morin', license: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:Domestic_duck_waving_its_wings_and_shaking_the_head_at_golden_hour_in_a_pond_in_Don_Det_Laos.jpg' },
  { what: 'Éclosion', author: 'grendelkhan', license: 'CC BY-SA 2.0', url: 'https://commons.wikimedia.org/wiki/File:Hatching.jpg' },
  { what: 'Œufs', author: 'George Chernilevsky', license: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:Eggs_in_basket_2020_G1.jpg' },
  { what: 'Poules', author: 'woodley wonderworks', license: 'CC BY 2.0', url: 'https://commons.wikimedia.org/wiki/File:Free_range_chicken_flock.jpg' },
  { what: 'Poule et poussins', author: 'Ervín Pospíšil', license: 'CC BY-SA 3.0', url: 'https://commons.wikimedia.org/wiki/File:Hen_with_chickens_in_native_breeding.jpg' },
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

function HeroSlider() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = SLIDES.length;
  const go = useCallback((next) => setIndex((next + count) % count), [count]);

  useEffect(() => {
    if (paused || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    const timer = setTimeout(() => go(index + 1), 6500);
    return () => clearTimeout(timer);
  }, [index, paused, go]);

  return (
    <section
      id="accueil"
      aria-roledescription="carrousel"
      aria-label="Présentation"
      className="relative isolate flex min-h-[min(calc(100dvh-4rem),46rem)] items-center overflow-hidden bg-ink"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      {SLIDES.map((slide, i) => (
        <div
          key={slide.title}
          aria-hidden={i !== index}
          className={cx('absolute inset-0 -z-10 transition-opacity duration-1000', i === index ? 'opacity-100' : 'opacity-0')}
        >
          <img
            src={slide.image}
            alt=""
            loading={i === 0 ? 'eager' : 'lazy'}
            className={cx('h-full w-full object-cover', i === index && 'animate-[landing-zoom_7s_ease-out_both]')}
            style={{ objectPosition: slide.position }}
          />
        </div>
      ))}
      {/* Voile sombre : texte lisible sur toutes les photos. */}
      <div className="absolute inset-0 -z-10 bg-gradient-to-r from-ink/90 via-ink/60 to-ink/10" aria-hidden="true" />
      <div className="absolute inset-x-0 bottom-0 -z-10 h-40 bg-gradient-to-t from-ink/70 to-transparent" aria-hidden="true" />

      <div className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6">
        {SLIDES.map((slide, i) => (
          <div
            key={slide.title}
            role="group"
            aria-roledescription="diapositive"
            aria-label={`${i + 1} sur ${count}`}
            hidden={i !== index}
            className="max-w-2xl animate-fade-in"
          >
            <p className="inline-flex items-center gap-2 rounded-full bg-brand px-3 py-1 text-caption font-semibold uppercase tracking-wide text-brand-ink">
              <Egg className="h-3.5 w-3.5" aria-hidden="true" /> {slide.eyebrow}
            </p>
            <h1 className="mt-5 text-[2.5rem] font-bold leading-[1.05] tracking-tight text-ink-inverse sm:text-[3.75rem]">{slide.title}</h1>
            <p className="mt-5 max-w-xl text-[1.0625rem] leading-7 text-ink-inverse/85 sm:text-[1.1875rem]">{slide.text}</p>
          </div>
        ))}
        <div className="mt-9 flex flex-wrap gap-3">
          <Link to="/login?inscription=1" className="inline-flex h-12 items-center gap-2 rounded-control bg-brand px-6 text-lead font-semibold text-brand-ink shadow-pop transition-transform hover:-translate-y-0.5 hover:bg-brand-light">
            Créer mon compte <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <a href="#en-direct" className="inline-flex h-12 items-center gap-2 rounded-control border border-ink-inverse/40 bg-ink-inverse/10 px-6 text-lead font-semibold text-ink-inverse backdrop-blur transition-colors hover:bg-ink-inverse/20">
            <PlayCircle className="h-5 w-5" aria-hidden="true" /> Voir la couveuse en action
          </a>
        </div>

        {/* Commandes du diaporama */}
        <div className="mt-12 flex items-center gap-3">
          <button type="button" onClick={() => go(index - 1)} aria-label="Photo précédente" className="flex h-10 w-10 items-center justify-center rounded-full border border-ink-inverse/30 text-ink-inverse transition-colors hover:bg-ink-inverse/15">
            <ChevronLeft className="h-5 w-5" />
          </button>
          <div className="flex items-center gap-2">
            {SLIDES.map((slide, i) => (
              <button
                key={slide.title}
                type="button"
                onClick={() => go(i)}
                aria-label={`Afficher la photo ${i + 1}`}
                aria-current={i === index}
                className={cx('h-2 rounded-full transition-all', i === index ? 'w-8 bg-brand' : 'w-2 bg-ink-inverse/50 hover:bg-ink-inverse/80')}
              />
            ))}
          </div>
          <button type="button" onClick={() => go(index + 1)} aria-label="Photo suivante" className="flex h-10 w-10 items-center justify-center rounded-full border border-ink-inverse/30 text-ink-inverse transition-colors hover:bg-ink-inverse/15">
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
      </div>
    </section>
  );
}

function StatsBar() {
  return (
    <section aria-label="Chiffres clés" className="border-b border-line bg-surface">
      <dl className="mx-auto grid max-w-6xl grid-cols-2 gap-y-6 px-4 py-8 sm:px-6 lg:grid-cols-4 lg:divide-x lg:divide-line">
        {STATS.map((stat) => (
          <div key={stat.label} className="lg:px-6 lg:first:pl-0">
            <dt className="sr-only">{stat.label}</dt>
            <dd>
              <p className="text-[1.75rem] font-bold leading-9 text-ink">{stat.value}</p>
              <p className="mt-0.5 text-body text-ink-soft">{stat.label}</p>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Showcase() {
  const demo = useDemoTurning();
  return (
    <section id="en-direct" className="relative scroll-mt-16 overflow-hidden">
      <div className="mx-auto grid max-w-6xl items-center gap-14 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.05fr]">
        <div>
          <p className="text-body font-semibold uppercase tracking-wide text-brand-strong">Votre couveuse, en direct</p>
          <h2 className="mt-3 text-[2rem] font-bold leading-tight tracking-tight text-ink sm:text-[2.5rem]">
            Voyez vos œufs basculer en temps réel, où que vous soyez
          </h2>
          <p className="mt-5 max-w-xl text-lead text-ink-soft">
            Température, humidité, chauffage et position du plateau : tout s’affiche en direct sur le web et sur votre
            téléphone. Un retournement en cours ? Vous le voyez bouger.
          </p>
          <ul className="mt-6 space-y-3">
            {['Consignes réglées pour chaque phase de l’incubation', 'Retournement automatique ou à la demande', 'Historique, courbes et export de vos mesures'].map((point) => (
              <li key={point} className="flex items-start gap-2.5 text-body text-ink">
                <ShieldCheck className="mt-0.5 h-5 w-5 flex-shrink-0 text-ok" aria-hidden="true" /> {point}
              </li>
            ))}
          </ul>
          <Link to="/login?inscription=1" className="mt-8 inline-flex h-11 items-center gap-2 rounded-control bg-primary px-5 text-lead font-medium text-ink-inverse shadow-card ring-1 ring-inset ring-brand/70 transition-colors hover:bg-primary-hover">
            Commencer <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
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

function Species() {
  return (
    <section aria-labelledby="especes-titre" className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-body font-semibold uppercase tracking-wide text-brand-strong">Pour tous vos oiseaux</p>
          <h2 id="especes-titre" className="mt-2 text-[1.75rem] font-bold leading-tight text-ink sm:text-[2.25rem]">Des réglages prêts pour chaque espèce</h2>
        </div>
      </div>
      <div className="mt-8 grid gap-4 md:grid-cols-3">
        {SPECIES.map((item) => (
          <article key={item.title} className="group relative h-72 overflow-hidden rounded-card shadow-card">
            <img src={item.image} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />
            <div className="absolute inset-0 bg-gradient-to-t from-ink/85 via-ink/20 to-transparent" aria-hidden="true" />
            <div className="absolute inset-x-0 bottom-0 p-5">
              <h3 className="text-[1.25rem] font-bold text-ink-inverse">{item.title}</h3>
              <p className="mt-1 text-body text-ink-inverse/85">{item.text}</p>
            </div>
          </article>
        ))}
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
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => { document.title = 'Smart Incubator · Couveuses connectées'; }, []);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Déjà connecté, ou site ouvert dans l'application : directement au tableau de bord.
  if (!loading && (user || platform.inAppWindow)) return <Navigate to="/dashboard" replace />;

  return (
    <div className="min-h-dvh bg-canvas">
      <style>{'@keyframes landing-zoom { from { transform: scale(1.08); } to { transform: scale(1); } }'}</style>
      <header className={cx('sticky top-0 z-30 border-b transition-colors', scrolled ? 'border-line bg-surface/95 backdrop-blur' : 'border-transparent bg-ink')}>
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6">
          <a href="#accueil" aria-label="Smart Incubator, haut de la page" className={scrolled ? '' : '[&_span]:!text-ink-inverse'}>
            <Brand subtitle="Couveuses connectées" />
          </a>
          <nav aria-label="Sections" className="mx-auto hidden items-center gap-6 lg:flex">
            {NAV.map((item) => (
              <a key={item.href} href={item.href} className={cx('text-body font-medium transition-colors', scrolled ? 'text-ink-soft hover:text-ink' : 'text-ink-inverse/80 hover:text-ink-inverse')}>{item.label}</a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2 lg:ml-0">
            <Link to="/login?inscription=1" className="hidden h-9 items-center rounded-control bg-brand px-4 text-body font-semibold text-brand-ink transition-colors hover:bg-brand-light sm:inline-flex">
              Créer un compte
            </Link>
            <Link to="/login" className={cx('inline-flex h-9 items-center rounded-control px-3 text-body font-medium transition-colors', scrolled ? 'text-ink hover:bg-surface-muted' : 'text-ink-inverse hover:bg-ink-inverse/10')}>
              Se connecter
            </Link>
          </div>
        </div>
      </header>

      <main>
        <HeroSlider />
        <StatsBar />
        <Showcase />
        <Species />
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
        <div className="border-t border-line">
          <p className="mx-auto max-w-6xl px-4 py-4 text-[11px] leading-5 text-ink-faint sm:px-6">
            Crédits photos (Wikimedia Commons) :{' '}
            {CREDITS.map((credit, i) => (
              <span key={credit.url}>
                {i > 0 && ' · '}
                <a href={credit.url} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">{credit.what}, {credit.author}</a>, {credit.license}
              </span>
            ))}
            .
          </p>
        </div>
      </footer>
    </div>
  );
}
