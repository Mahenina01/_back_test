import { describe, expect, it } from 'vitest';

import { commandMessage, eventMessage, eventTypeLabel } from './activity';

describe('commandMessage', () => {
  it('décrit chaque commande sans nom interne', () => {
    expect(commandMessage('turning_motor', 'trigger')).toBe('Retournement des œufs lancé');
    expect(commandMessage('mixing_fan', 'off')).toBe('Ventilateur arrêté');
    expect(commandMessage('debug_led', 'on')).toBe('Voyant de la couveuse allumé');
    expect(commandMessage('temp_setpoint', '37.5')).toBe('Température réglée à 37,5 °C');
    expect(commandMessage('hum_setpoint', '55')).toBe('Humidité réglée à 55 %');
    expect(commandMessage('turn_interval', '4')).toBe('Retournement toutes les 4 h');
    expect(commandMessage('reboot', '1765000000')).toBe('Redémarrage de la couveuse demandé');
    expect(commandMessage('factory_reset', '1765000000')).toBe('Remise à l’état d’usine de la couveuse demandée');
    expect(commandMessage('set_name', 'Poussins')).toBe('Nom de la couveuse changé en « Poussins »');
    expect(commandMessage('inconnu', 'x')).toBe('Commande envoyée à la couveuse');
  });
});

describe('eventMessage', () => {
  it('traduit les anciennes entrées techniques', () => {
    expect(eventMessage({ type: 'commande', message: 'turning_motor : trigger' })).toBe('Retournement des œufs lancé');
    expect(eventMessage({ message: 'MASTER connecté au Cloud' })).toBe('MASTER connecté à votre espace en ligne');
    expect(eventMessage({ message: 'Module(s) refusé(s) : enregistré(s) dans un autre compte ou CLOUD_INCUBATOR_ID déjà utilisé (2)' }))
      .toBe('2 couveuse(s) refusée(s) : déjà enregistrée(s) dans un autre compte');
  });

  it('laisse les phrases déjà lisibles', () => {
    expect(eventMessage({ message: 'Cycle démarré : Canard de Barbarie' })).toBe('Cycle démarré : Canard de Barbarie');
  });

  it('donne un libellé à chaque type', () => {
    expect(eventTypeLabel('securite')).toBe('Sécurité');
    expect(eventTypeLabel('xyz')).toBe('Activité');
  });
});
