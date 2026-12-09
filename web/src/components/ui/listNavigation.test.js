import { describe, expect, it } from 'vitest';

import {
  edgeIndex, filterSuggestions, matchTyped, placeList, stepIndex,
} from './listNavigation';

const options = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Bravo', disabled: true },
  { value: 'c', label: 'Charlie' },
  { value: 'd', label: 'Canard' },
];

describe('stepIndex', () => {
  it('saute les options désactivées', () => {
    expect(stepIndex(options, 0, 1)).toBe(2);
    expect(stepIndex(options, 2, -1)).toBe(0);
  });

  it('reste sur place en bout de liste', () => {
    expect(stepIndex(options, 3, 1)).toBe(3);
    expect(stepIndex(options, 0, -1)).toBe(0);
  });
});

describe('edgeIndex', () => {
  it('donne la première et la dernière option utilisables', () => {
    expect(edgeIndex(options, 1)).toBe(0);
    expect(edgeIndex(options, -1)).toBe(3);
  });

  it('renvoie -1 quand aucune option n’est utilisable', () => {
    expect(edgeIndex([], 1)).toBe(-1);
    expect(edgeIndex([{ value: 'x', disabled: true }], -1)).toBe(-1);
  });
});

describe('matchTyped', () => {
  it('trouve la prochaine option qui commence par les lettres tapées', () => {
    expect(matchTyped(options, 0, 'c')).toBe(2);
    expect(matchTyped(options, 3, 'c')).toBe(3);
    expect(matchTyped(options, 3, 'ch')).toBe(2);
  });

  it('ignore la casse et les options désactivées', () => {
    expect(matchTyped(options, 0, 'B')).toBe(-1);
    expect(matchTyped(options, 1, 'ALP')).toBe(0);
  });
});

describe('filterSuggestions', () => {
  const networks = [{ value: 'Kajy_Airtel' }, { value: 'NGEVA' }, { value: 'Voisin' }];

  it('propose tout quand rien n’est tapé ou que le texte est déjà une suggestion', () => {
    expect(filterSuggestions(networks, '')).toHaveLength(3);
    expect(filterSuggestions(networks, 'ngeva')).toHaveLength(3);
  });

  it('garde les suggestions qui contiennent le texte', () => {
    expect(filterSuggestions(networks, 'air').map((item) => item.value)).toEqual(['Kajy_Airtel']);
    expect(filterSuggestions(networks, 'zzz')).toEqual([]);
  });
});

describe('placeList', () => {
  const viewport = { width: 400, height: 800 };

  it('place la liste sous le champ quand elle y tient', () => {
    const anchor = { top: 100, bottom: 140, left: 20, width: 200 };
    expect(placeList(anchor, 200, viewport)).toEqual({ top: 144, left: 20, width: 200, maxHeight: 644 });
  });

  it('passe au-dessus quand la place manque en bas', () => {
    const anchor = { top: 700, bottom: 740, left: 20, width: 200 };
    const placed = placeList(anchor, 200, viewport);
    expect(placed.top).toBe(496);
    expect(placed.maxHeight).toBe(684);
  });

  it('reste dans la fenêtre et garde une largeur lisible', () => {
    const anchor = { top: 100, bottom: 140, left: 330, width: 60 };
    const placed = placeList(anchor, 100, viewport);
    expect(placed.width).toBe(176);
    expect(placed.left).toBe(212);
  });
});
