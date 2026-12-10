// Vérification du matériel d'une couveuse à partir de sa dernière mesure
// (mêmes champs en ligne et hors ligne). Chaque point : ok | warn | fail |
// unknown, avec une phrase simple et, si besoin, un conseil. Les tests actifs
// (« Tester ») sont lancés par l'interface avec l'ordre indiqué dans `test`.

const isNum = (value) => typeof value === 'number' && Number.isFinite(value);
const fr = (value, digits = 1) => value.toFixed(digits).replace('.', ',');

export const STATUS_RANK = { fail: 3, warn: 2, unknown: 1, ok: 0 };

// Force du signal Wi-Fi (dBm) -> état.
export function wifiQuality(rssi) {
  if (!isNum(rssi)) return null;
  if (rssi >= -67) return { status: 'ok', text: `Signal bon (${rssi} dBm)` };
  if (rssi >= -80) return { status: 'warn', text: `Signal faible (${rssi} dBm)`, advice: 'Rapprochez la box ou la couveuse, ou ajoutez un répéteur Wi-Fi.' };
  return { status: 'fail', text: `Signal très faible (${rssi} dBm)`, advice: 'La liaison risque de se couper : rapprochez la box ou ajoutez un répéteur.' };
}

/**
 * @param {object} p
 * @param {object|null} p.reading  dernière mesure
 * @param {string} p.link          état de la liaison (online, gateway_offline, module_offline, local_ok…)
 * @param {string} [p.role]        master | slave
 * @param {{connected?: boolean, rssi?: number}} [p.wifi] Wi-Fi connu localement (MASTER hors ligne)
 * @param {number} [p.now]
 * @param {string} [p.readingAt]   date de la mesure
 */
export function hardwareCheck({ reading, link, role, wifi, now = Date.now(), readingAt }) {
  const r = reading ?? {};
  const has = Boolean(reading);
  const sensors = [];
  const actuators = [];
  const network = [];

  // ---- Capteurs
  if (!has) {
    sensors.push({ key: 'dht', label: 'Sonde température / humidité', status: 'unknown', text: 'Aucune mesure reçue' });
  } else if (r.sensor_fault || !isNum(r.temperature)) {
    sensors.push({ key: 'dht', label: 'Sonde température / humidité', status: 'fail', text: 'La sonde ne répond pas',
      advice: 'Vérifiez le câble et le branchement de la sonde DHT22, puis redémarrez la couveuse.' });
  } else if (r.temperature < 5 || r.temperature > 50 || !isNum(r.humidity) || r.humidity < 1 || r.humidity > 100) {
    sensors.push({ key: 'dht', label: 'Sonde température / humidité', status: 'warn',
      text: `Valeurs anormales (${fr(r.temperature)} °C, ${isNum(r.humidity) ? Math.round(r.humidity) : '?'} %)`,
      advice: 'La sonde est peut-être abîmée ou mal placée.' });
  } else {
    sensors.push({ key: 'dht', label: 'Sonde température / humidité', status: 'ok', text: `${fr(r.temperature)} °C · ${Math.round(r.humidity)} %` });
  }

  if (has) {
    if (r.motor_endstop_left && r.motor_endstop_right) {
      sensors.push({ key: 'endstops', label: 'Fins de course du plateau', status: 'fail', text: 'Les deux contacts sont appuyés en même temps',
        advice: 'Un contact est bloqué ou mal câblé : vérifiez les deux fins de course.' });
    } else {
      const position = r.motor_endstop_left ? 'plateau à gauche' : r.motor_endstop_right ? 'plateau à droite' : 'plateau à plat (aucun contact)';
      sensors.push({ key: 'endstops', label: 'Fins de course du plateau', status: 'ok', text: position });
    }
    sensors.push(r.water_level_empty
      ? { key: 'water', label: 'Niveau d’eau', status: 'fail', text: 'Réservoir vide', advice: 'Remplissez le réservoir : l’humidificateur est coupé.' }
      : r.water_level_low
        ? { key: 'water', label: 'Niveau d’eau', status: 'warn', text: 'Niveau bas', advice: 'Pensez à remplir le réservoir.' }
        : { key: 'water', label: 'Niveau d’eau', status: 'ok', text: 'Eau détectée' });
    if (isNum(r.device_time) && readingAt) {
      const drift = Math.round(r.device_time - new Date(readingAt).getTime() / 1000);
      sensors.push(Math.abs(drift) > 120
        ? { key: 'clock', label: 'Horloge', status: 'warn', text: `Décalée de ${Math.abs(drift) > 3600 ? `${Math.round(Math.abs(drift) / 3600)} h` : `${Math.abs(drift)} s`}`,
          advice: 'Mettez-la à l’heure. Si l’écart revient à chaque démarrage, la pile de l’horloge est à changer.' }
        : { key: 'clock', label: 'Horloge', status: 'ok', text: 'À l’heure' });
    }
  }

  // ---- Appareils
  if (has) {
    let heater = { status: 'ok', text: `Commande ${isNum(r.heating_pwm) ? Math.round(r.heating_pwm) : '?'} %${r.heater_on ? ', en marche' : ''}` };
    if (r.temp_low_alarm && isNum(r.heating_pwm) && r.heating_pwm >= 90) {
      heater = { status: 'fail', text: 'Chauffe à fond sans atteindre la consigne', advice: 'Résistance, relais ou alimentation du chauffage à vérifier. Lancez le test.' };
    } else if (r.temp_high_alarm && (r.heating_pwm ?? 0) === 0) {
      heater = { status: 'warn', text: 'Trop chaud alors que le chauffage est coupé', advice: 'Relais du chauffage peut-être collé, ou pièce trop chaude.' };
    }
    actuators.push({ key: 'heater', label: 'Chauffage', ...heater, test: ['hw_test', 'heater'],
      testHint: 'Chauffe 90 s puis vérifie que la température monte.' });

    actuators.push({ key: 'fan', label: 'Ventilateur', status: 'ok', text: r.mixing_fan_on ? 'En marche' : 'À l’arrêt',
      test: ['hw_test', 'fan'], testHint: 'Tourne 15 s : écoutez-le (pas de capteur pour le vérifier).' });

    let hum = { status: 'ok', text: r.humidifier_on ? 'En marche' : 'À l’arrêt' };
    if (isNum(r.humidity) && isNum(r.target_humidity) && r.humidity < r.target_humidity - 15 && !r.water_level_empty && !r.sensor_fault) {
      hum = { status: 'warn', text: `Humidité très en dessous de la consigne (${Math.round(r.humidity)} / ${Math.round(r.target_humidity)} %)`,
        advice: 'Vérifiez l’humidificateur et l’eau. Lancez le test.' };
    }
    actuators.push({ key: 'humidifier', label: 'Humidificateur', ...hum, test: ['hw_test', 'humidifier'],
      testHint: 'Fonctionne 90 s puis vérifie que l’humidité monte.' });

    actuators.push(r.motor_fault
      ? { key: 'motor', label: 'Moteur de retournement', status: 'fail', text: 'Fin de course non atteinte au dernier retournement',
        advice: 'Vérifiez que rien ne bloque le plateau, puis le moteur et ses fins de course.', test: ['turning_motor', 'trigger'], testHint: 'Bascule le plateau une fois.' }
      : { key: 'motor', label: 'Moteur de retournement', status: 'ok', text: r.motor_running ? 'Retournement en cours' : 'Aucun défaut',
        test: ['turning_motor', 'trigger'], testHint: 'Bascule le plateau une fois ; réussi si la fin de course est atteinte.' });
  }

  // ---- Liaison et Wi-Fi
  const linkItem = {
    online: { status: 'ok', text: 'En ligne : mesures reçues' },
    local_ok: { status: 'ok', text: 'Jointe sur le réseau local' },
    gateway_offline: { status: 'fail', text: 'Le MASTER ne joint plus le serveur', advice: 'Vérifiez le Wi-Fi de la ferme et l’alimentation du MASTER.' },
    module_offline: { status: 'fail', text: 'Le MASTER ne reçoit plus cette couveuse', advice: 'Vérifiez son alimentation et sa distance au MASTER.' },
    local_unreachable: { status: 'fail', text: 'Ne répond pas sur le réseau local', advice: 'Connectez le téléphone au Wi-Fi de la couveuse ou de la ferme.' },
    no_device: { status: 'unknown', text: 'Aucune couveuse reliée' },
  }[link] ?? { status: 'unknown', text: 'État inconnu' };
  network.push({ key: 'link', label: 'Liaison', ...linkItem });

  if (role === 'slave') {
    network.push({ key: 'wifi', label: 'Wi-Fi', status: 'ok', text: 'Passe par son MASTER (liaison sans fil)' });
  } else {
    const rssi = isNum(wifi?.rssi) && wifi.rssi < 0 ? wifi.rssi : r.wifi_rssi;
    const quality = wifiQuality(rssi);
    if (wifi && wifi.connected === false) {
      network.push({ key: 'wifi', label: 'Wi-Fi', status: 'warn', text: 'Non connectée au Wi-Fi de la ferme',
        advice: 'Elle fonctionne en local. Pour la voir à distance : « Mode en ligne et Wi-Fi ».' });
    } else if (quality) {
      network.push({ key: 'wifi', label: 'Wi-Fi', status: quality.status, text: quality.text, advice: quality.advice });
    } else {
      network.push({ key: 'wifi', label: 'Wi-Fi', status: 'unknown', text: 'Force du signal inconnue (logiciel de la couveuse à mettre à jour)' });
    }
  }

  const groups = [
    { key: 'sensors', title: 'Capteurs', items: sensors },
    { key: 'actuators', title: 'Appareils', items: actuators },
    { key: 'network', title: 'Liaison et Wi-Fi', items: network },
  ];
  const all = groups.flatMap((group) => group.items);
  const worst = all.reduce((acc, item) => (STATUS_RANK[item.status] > STATUS_RANK[acc] ? item.status : acc), 'ok');
  return {
    groups,
    status: worst,
    counts: {
      fail: all.filter((item) => item.status === 'fail').length,
      warn: all.filter((item) => item.status === 'warn').length,
      ok: all.filter((item) => item.status === 'ok').length,
    },
    checkedAt: now,
  };
}
