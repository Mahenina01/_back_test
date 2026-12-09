// Couleurs des jetons CSS pour les bibliothèques qui exigent une valeur
// littérale (graphiques SVG). La source reste src/styles/tokens.css.
const cache = new Map();

export function tokenColor(name, alpha = 1) {
  const key = `${name}/${alpha}`;
  if (cache.has(key)) return cache.get(key);
  let channels = '';
  if (typeof document !== 'undefined') {
    channels = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
  }
  const value = channels ? `rgb(${channels} / ${alpha})` : 'currentColor';
  if (channels) cache.set(key, value);
  return value;
}
