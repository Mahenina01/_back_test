// Listes déroulantes (Select, Combobox) : navigation au clavier, filtrage et
// placement à l'écran. Fonctions pures, testées dans listNavigation.test.js.

// Option suivante (direction 1) ou précédente (-1) non désactivée ; reste sur
// place en bout de liste.
export function stepIndex(options, from, direction) {
  for (let index = from + direction; index >= 0 && index < options.length; index += direction) {
    if (!options[index].disabled) return index;
  }
  return from;
}

// Première (direction 1) ou dernière (-1) option non désactivée, -1 si aucune.
export function edgeIndex(options, direction) {
  const index = stepIndex(options, direction > 0 ? -1 : options.length, direction);
  return index >= 0 && index < options.length ? index : -1;
}

// Lettres tapées : prochaine option dont le libellé commence par `text`, en
// partant de `start` et en revenant au début de la liste. -1 si aucune.
export function matchTyped(options, start, text) {
  const wanted = text.toLowerCase();
  for (let offset = 0; offset < options.length; offset += 1) {
    const index = (Math.max(start, 0) + offset) % options.length;
    const option = options[index];
    if (!option.disabled && String(option.label ?? option.value).toLowerCase().startsWith(wanted)) return index;
  }
  return -1;
}

// Suggestions d'un champ libre : toutes tant que rien n'est tapé (ou que le
// texte est déjà l'une d'elles), sinon celles qui contiennent le texte.
export function filterSuggestions(suggestions, query) {
  const text = String(query ?? '').trim().toLowerCase();
  if (!text || suggestions.some((item) => item.value.toLowerCase() === text)) return suggestions;
  return suggestions.filter((item) => item.value.toLowerCase().includes(text));
}

// Liste flottante : sous le champ, ou au-dessus s'il y a plus de place en haut
// quand elle ne tient pas en bas ; jamais hors de la fenêtre (elle défile).
// anchor : getBoundingClientRect() du champ ; height : hauteur voulue.
export function placeList(anchor, height, viewport, { gap = 4, margin = 12, minWidth = 176 } = {}) {
  const width = Math.min(Math.max(anchor.width, minWidth), viewport.width - 2 * margin);
  const left = Math.max(margin, Math.min(anchor.left, viewport.width - width - margin));
  const below = anchor.bottom + gap;
  const spaceBelow = viewport.height - margin - below;
  const spaceAbove = anchor.top - gap - margin;
  const above = height > spaceBelow && spaceAbove > spaceBelow;
  const maxHeight = Math.max(Math.floor(above ? spaceAbove : spaceBelow), 96);
  const top = above ? anchor.top - gap - Math.min(height, maxHeight) : below;
  return { top, left, width, maxHeight };
}
