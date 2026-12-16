// Les couleurs viennent toutes des variables CSS de src/styles/tokens.css :
// une seule source de vérité pour la charte (aucune couleur en dur dans les pages).
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        canvas: token('canvas'),
        surface: { DEFAULT: token('surface'), muted: token('surface-muted'), sunken: token('surface-sunken') },
        ink: { DEFAULT: token('ink'), soft: token('ink-soft'), faint: token('ink-faint'), inverse: token('ink-inverse') },
        line: { DEFAULT: token('line'), strong: token('line-strong') },
        brand: { DEFAULT: token('brand'), strong: token('brand-strong'), light: token('brand-light'), soft: token('brand-soft'), ink: token('brand-ink') },
        primary: { DEFAULT: token('primary'), hover: token('primary-hover') },
        'on-primary': token('on-primary'),
        accent: { DEFAULT: token('accent'), strong: token('accent-strong'), soft: token('accent-soft'), ink: token('accent-ink') },
        info: { DEFAULT: token('info'), soft: token('info-soft') },
        ok: { DEFAULT: token('ok'), soft: token('ok-soft') },
        warn: { DEFAULT: token('warn'), soft: token('warn-soft') },
        crit: { DEFAULT: token('crit'), soft: token('crit-soft') },
        idle: { DEFAULT: token('idle'), soft: token('idle-soft') },
        device: token('device'),
        chart: { temp: token('chart-temp'), hum: token('chart-hum'), target: token('chart-target') },
      },
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      fontSize: {
        // Hiérarchie typographique (taille / interlignage).
        caption: ['0.75rem', { lineHeight: '1rem' }],
        body: ['0.875rem', { lineHeight: '1.375rem' }],
        lead: ['0.9375rem', { lineHeight: '1.5rem' }],
        title: ['1.0625rem', { lineHeight: '1.5rem', fontWeight: '600' }],
        heading: ['1.75rem', { lineHeight: '2.25rem', fontWeight: '600', letterSpacing: '-0.015em' }],
        label: ['0.6875rem', { lineHeight: '1rem', fontWeight: '600', letterSpacing: '0.06em' }],
        metric: ['2rem', { lineHeight: '2.25rem', fontWeight: '600', letterSpacing: '-0.02em' }],
        'metric-lg': ['2.75rem', { lineHeight: '3rem', fontWeight: '500', letterSpacing: '-0.03em' }],
      },
      borderRadius: { card: '12px', control: '8px' },
      boxShadow: {
        card: '0 1px 2px rgb(107 79 0 / 0.07)',
        pop: '0 12px 32px -8px rgb(43 33 24 / 0.18), 0 2px 6px rgb(43 33 24 / 0.06)',
      },
      spacing: { sidebar: '15.5rem', 'sidebar-collapsed': '4.5rem' },
      keyframes: {
        'fade-in': { from: { opacity: '0', transform: 'translateY(4px)' }, to: { opacity: '1', transform: 'none' } },
        'soft-pulse': { '0%, 100%': { opacity: '1' }, '50%': { opacity: '0.35' } },
      },
      animation: { 'fade-in': 'fade-in 160ms ease-out', 'soft-pulse': 'soft-pulse 2s ease-in-out infinite' },
      transitionDuration: { DEFAULT: '150ms' },
    },
  },
  plugins: [],
};
