import React, { useEffect, useMemo, useState } from 'react';

import { BUILTIN_PROFILES, profileCommandAction } from '../../lib/profileCommand';

// Réplique de l'écran tactile de la couveuse (src/ui.cpp, 320 x 240) :
// mêmes écrans, mêmes positions, mêmes couleurs. Les touches envoient les
// mêmes ordres que les pages de pilotage (send(key, actuator, action)).

const C = {
  bg: '#ffffff', frame: '#96dcf4', card: '#ecf9fe', line: '#bae6f6', ink: '#283442', soft: '#606e7e',
  muted: '#aab2bc', blue: '#1479c9', blueLt: '#ddf3fc', blueBd: '#8fd6f0', teal: '#1eaadc', cyan: '#40c8f0',
  yellow: '#fde28c', amber: '#f2a805', red: '#d42c2c', redLt: '#fde6e6', green: '#1db36b', white: '#ffffff',
  egg: '#de9646',
};
const FONT = 'Arial, Helvetica, sans-serif';
// Polices de l'écran : Font2 (petit), FreeSansBold 9 / 12 / 18 / 24 pt, GLCD (minuscule).
const F = {
  tiny: { fontSize: 8, fontFamily: 'monospace' },
  small: { fontSize: 12, fontFamily: FONT },
  body: { fontSize: 13, fontFamily: FONT, fontWeight: 700 },
  med: { fontSize: 17, fontFamily: FONT, fontWeight: 700 },
  large: { fontSize: 25, fontFamily: FONT, fontWeight: 700 },
};

const INCUBATION_DAYS = 21; // programme automatique (poule) : src/control.cpp
const isNum = (value) => typeof value === 'number' && Number.isFinite(value);
const comma = (value, digits = 1) => value.toFixed(digits).replace('.', ',');
const pad2 = (value) => String(value).padStart(2, '0');

function T({ x, y, font = 'small', color = C.ink, anchor = 'start', children, size }) {
  return (
    <text x={x} y={y} dominantBaseline="central" textAnchor={anchor} fill={color}
      style={{ ...F[font], ...(size ? { fontSize: size } : null), userSelect: 'none' }}>{children}</text>
  );
}

function Box({ x, y, w, h, r = 9, fill = C.card, stroke = C.line, onPress, label, children }) {
  const clickable = Boolean(onPress);
  return (
    <g onClick={onPress} role={clickable ? 'button' : undefined} aria-label={clickable ? label : undefined}
      tabIndex={clickable ? 0 : undefined} className={clickable ? 'tft-press cursor-pointer' : undefined}
      onKeyDown={clickable ? (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onPress(); } } : undefined}>
      <rect x={x + 0.5} y={y + 0.5} width={w - 1} height={h - 1} rx={r} fill={fill} stroke={stroke} />
      {children}
    </g>
  );
}

function Btn({ x, y, w, h, label, fill = C.card, color = C.ink, onPress, font }) {
  const size = font ?? (h >= 30 ? 'med' : h >= 20 ? 'body' : 'small');
  return (
    <Box x={x} y={y} w={w} h={h} r={h < 24 ? 5 : 9} fill={fill} stroke={fill === C.card ? C.line : fill} onPress={onPress} label={label}>
      <T x={x + w / 2} y={y + h / 2} font={size} color={color} anchor="middle">{label}</T>
    </Box>
  );
}

// ---------------------------------------------------------------- Icônes
const Therm = ({ x, y, r, c }) => (
  <g fill={c}><rect x={x - 3} y={y - r} width={7} height={r * 1.5} rx={3} /><circle cx={x} cy={y + r / 2 + 1} r={r / 2 + 1} /></g>
);
const Drop = ({ x, y, r, c }) => <path d={`M${x} ${y - r} L${x - r * 0.75} ${y + r * 0.2} A${r * 0.75} ${r * 0.75} 0 1 0 ${x + r * 0.75} ${y + r * 0.2} Z`} fill={c} />;
const Egg = ({ x, y, r, c }) => <ellipse cx={x} cy={y} rx={r * 0.75} ry={r} fill={c} />;
const Gear = ({ x, y, r, c, bg }) => (
  <g fill={c}>
    {Array.from({ length: 8 }, (_, k) => <circle key={k} cx={x + Math.cos(k * 0.785) * (r - 2)} cy={y + Math.sin(k * 0.785) * (r - 2)} r={r / 4.5 + 1} />)}
    <circle cx={x} cy={y} r={r - 3} /><circle cx={x} cy={y} r={r / 3} fill={bg} />
  </g>
);
const Clock = ({ x, y, r, c }) => (
  <g stroke={c} strokeWidth={2} fill="none"><circle cx={x} cy={y} r={r - 1} /><path d={`M${x} ${y} V${y - r + 5} M${x} ${y} H${x + r - 6}`} /></g>
);
const Wifi = ({ x, y, r, c }) => (
  <g stroke={c} strokeWidth={2} fill="none" strokeLinecap="round">
    <circle cx={x} cy={y} r={1.6} fill={c} stroke="none" />
    {[1, 2, 3].map((k) => {
      const ro = 3 + (k * (r - 3)) / 3 - 1;
      const dx = ro * Math.sin(Math.PI / 4);
      return <path key={k} d={`M${x - dx} ${y - dx} A${ro} ${ro} 0 0 1 ${x + dx} ${y - dx}`} />;
    })}
  </g>
);
const Bell = ({ x, y, r, c }) => (
  <g fill={c}><path d={`M${x - r * 0.7} ${y + r * 0.35} V${y - r * 0.2} A${r * 0.7} ${r * 0.75} 0 0 1 ${x + r * 0.7} ${y - r * 0.2} V${y + r * 0.35} Z`} />
    <rect x={x - r} y={y + r * 0.33} width={2 * r} height={3} rx={1} /><circle cx={x} cy={y + r * 0.33 + 6} r={2} /></g>
);
const Tank = ({ x, y, r, c }) => (
  <g><rect x={x - r + 2.5} y={y - r + 0.5} width={2 * r - 5} height={2 * r - 1} rx={4} fill="none" stroke={c} strokeWidth={2} />
    <rect x={x - r + 6} y={y} width={2 * r - 12} height={r - 4} fill={c} /></g>
);
const Turn = ({ x, y, r, c }) => (
  <g stroke={c} strokeWidth={3} fill="none"><path d={`M${x + r * 0.7} ${y - r * 0.7} A${r - 1.5} ${r - 1.5} 0 1 0 ${x + r - 1.5} ${y + 2}`} />
    <path d={`M${x + r * 0.7 - 6} ${y - r * 0.7 - 3} L${x + r * 0.7 + 2} ${y - r * 0.7} L${x + r * 0.7 - 2} ${y - r * 0.7 + 7}`} strokeWidth={2.5} /></g>
);
const List = ({ x, y, r, c }) => (
  <g fill={c}>{[-1, 0, 1].map((i) => <g key={i}><circle cx={x - r + 2} cy={y + i * 8} r={2} /><rect x={x - r + 8} y={y + i * 8 - 1.5} width={2 * r - 8} height={3} rx={1} /></g>)}</g>
);
const Warn = ({ x, y, c, bg }) => (
  <g><path d={`M${x} ${y - 9} L${x - 10} ${y + 8} L${x + 10} ${y + 8} Z`} fill={c} />
    <rect x={x - 1} y={y - 3} width={3} height={7} fill={bg} /><rect x={x - 1} y={y + 5} width={3} height={2} fill={bg} /></g>
);

function topAlarm(reading) {
  if (!reading) return null;
  if (reading.temp_high_alarm) return 'Trop chaud';
  if (reading.temp_low_alarm) return 'Trop froid';
  if (reading.water_level_empty) return 'Réservoir vide';
  if (reading.motor_fault) return 'Moteur bloqué';
  if (reading.sensor_fault) return 'Sonde en panne';
  return null;
}

function nextTurnText(reading, secondsLeft) {
  if (!reading) return '--';
  if (reading.motor_fault) return 'Bloqué';
  if (reading.motor_running) return 'En cours';
  if (reading.turn_auto === false || !isNum(secondsLeft)) return 'Arrêté';
  const s = Math.max(0, Math.round(secondsLeft));
  return s >= 3600 ? `${Math.floor(s / 3600)}h${pad2(Math.floor((s % 3600) / 60))}min` : `${Math.floor(s / 60)}min${pad2(s % 60)}s`;
}

// ---------------------------------------------------------------- Écrans
// vb : zone visible ; plus large (ou plus haute) que 320 x 240 quand le
// conteneur n'est pas en 4:3 : le cadre suit les bords, le contenu reste centré.
function Frame({ vb, children }) {
  return (
    <>
      <rect x={vb.x + 0.5} y={vb.y + 0.5} width={vb.w - 1} height={vb.h - 1} rx={8} fill={C.bg} stroke={C.frame} strokeWidth={2} />
      {children}
    </>
  );
}

function Title({ text, clock }) {
  return (
    <>
      <rect x={8} y={8} width={5} height={19} rx={2} fill={C.blue} />
      <T x={20} y={17} font="med">{text}</T>
      <T x={308} y={17} font="body" color={C.soft} anchor="end">{clock}</T>
      <line x1={8} x2={312} y1={34.5} y2={34.5} stroke={C.line} />
    </>
  );
}

const Back = ({ onPress, x = 8, w = 304 }) => <Btn x={x} y={204} w={w} h={32} label="Retour" fill={C.yellow} color={C.blue} onPress={onPress} />;

function Dashboard({ reading, now, secondsLeft, apOn, online, go, cycle }) {
  const r = reading ?? {};
  // Jour compté par la couveuse ; à défaut, celui du cycle enregistré en ligne.
  const boardDay = isNum(r.incubation_day) ? r.incubation_day : 0;
  const day = boardDay > 0 ? boardDay : (cycle?.day ?? 0);
  const total = cycle?.total || INCUBATION_DAYS;
  const countdown = r.phase_auto !== false || (boardDay <= 0 && day > 0);
  const dayValue = day <= 0 ? '--' : String(countdown ? Math.max(0, total - day) : day);
  const species = cycle?.species || (countdown ? 'Poule' : 'Perso');
  const sensorOk = !r.sensor_fault && isNum(r.temperature);
  const alarm = topAlarm(reading);
  const hot = r.temp_high_alarm || r.temp_low_alarm;
  const tray = r.motor_fault ? 'Bloqué' : r.motor_running ? 'Bascule' : r.motor_endstop_left ? 'Gauche' : r.motor_endstop_right ? 'Droite' : 'A plat';
  const water = r.water_level_empty ? ['VIDE', C.red] : r.water_level_low ? ['BAS', C.amber] : ['OK', C.blue];
  const bottomBg = alarm ? C.redLt : C.card;
  const time = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  const date = `${pad2(now.getDate())}-${pad2(now.getMonth() + 1)}-${pad2(now.getFullYear() % 100)}`;

  const tile = (x, w, label, value, color, dot, target, bg = C.card) => (
    <Box x={x} y={133} w={w} h={44} fill={bg} onPress={() => go(target)} label={label}>
      <T x={x + 5} y={145} color={C.soft}>{label}</T>
      <T x={x + 5} y={164} font="body" color={color} size={dot && value.length > 5 ? 11.5 : undefined}>{value}</T>
      {dot && <circle cx={x + w - 8} cy={164} r={4} fill={dot} />}
    </Box>
  );
  const card = (x, label, Icon, value, unit, target, consigne, extra) => (
    <Box x={x} y={36} w={148} h={92} r={14} fill={C.blueLt} stroke={C.blueBd} onPress={() => go(target)} label={label}>
      <T x={x + 10} y={50} font="body">{label}</T>
      <Icon x={x + 130} y={58} r={label === 'Température' ? 11 : 10} c={C.blue} bg={C.blueLt} />
      {extra}
      <T x={x + 10} y={86} font="large" color={label === 'Température' && hot ? C.red : C.blue}>
        {value}
        <tspan style={F.med} dy={-6} dx={3}>{unit}</tspan>
      </T>
      <T x={x + 10} y={116} color={C.soft}>Consigne <tspan fill={C.ink}>{consigne}</tspan></T>
      <rect x={x + 122} y={107} width={17} height={17} rx={4} fill={C.muted} />
      <Gear x={x + 130} y={115.5} r={6} c={C.white} bg={C.muted} />
    </Box>
  );
  const tempValue = sensorOk ? comma(r.temperature) : '--,-';
  const humValue = sensorOk && isNum(r.humidity) ? String(Math.round(r.humidity)) : '--';
  const fanOn = r.mixing_fan_on;
  return (
    <>
      <T x={10} y={18} color={C.ink}>{countdown ? 'Jour restant : ' : 'Jour : '}<tspan style={F.body} fill={C.blue}>{dayValue}</tspan></T>
      <Egg x={132} y={18} r={6} c={C.egg} />
      <T x={141} y={18} color={C.blue}>{species.length > 9 ? `${species.slice(0, 8)}.` : species}</T>
      <Clock x={195} y={11} r={6} c={C.ink} />
      <T x={203} y={11}>{time}</T>
      <rect x={190} y={21} width={11} height={9} fill={C.ink} /><rect x={191} y={24} width={9} height={5} fill={C.bg} />
      <T x={203} y={26} font="tiny">{date}</T>
      <rect x={4} y={4} width={182} height={28} fill="transparent" className="cursor-pointer" role="button" aria-label="Incubation" onClick={() => go('cycle')} />
      <Btn x={260} y={5} w={52} h={26} label="Menu" fill={C.yellow} color={C.blue} font="body" onPress={() => go('menu')} />

      {card(8, 'Température', Therm, tempValue, '°C', 'temp', isNum(r.target_temperature) ? `${comma(r.target_temperature)} °C` : '--', null)}
      {card(164, 'Humidité', Drop, humValue, '%', 'hum', isNum(r.target_humidity) ? `${Math.round(r.target_humidity)} %` : '--',
        <T x={174} y={64} font="tiny" color={r.humidifier_on ? C.blue : C.soft}>{`Brumisateur : ${r.humidifier_on ? 'ON' : 'OFF'}`}</T>)}

      {tile(8, 70, 'Chauffage', isNum(r.heating_pwm) ? `${Math.round(r.heating_pwm)}%` : '--', C.blue, r.heater_on ? C.green : C.muted, 'temp')}
      {tile(82, 64, 'Brassage', fanOn === undefined ? '--' : fanOn ? 'Marche' : 'Arrêt', C.blue, fanOn ? C.green : C.muted, 'hum')}
      {tile(150, 66, 'Plateau', tray, r.motor_fault ? C.red : C.blue, r.motor_fault ? C.red : r.motor_running ? C.amber : C.green, 'turn')}
      {tile(220, 92, 'Retournement', nextTurnText(reading, secondsLeft), r.motor_fault ? C.red : C.blue, null, 'turn', C.bg)}

      <rect x={8.5} y={183.5} width={249} height={51} rx={10} fill={bottomBg} stroke={alarm ? C.red : C.line} />
      <g onClick={() => go('water')} className="tft-press cursor-pointer" role="button" aria-label="Réservoir">
        <rect x={9} y={184} width={122} height={50} fill="transparent" />
        <T x={16} y={198} color={C.soft}>{'Niveau d’eau : '}<tspan fill={water[1]}>{water[0]}</tspan></T>
        <T x={16} y={219} color={C.soft}>Pompe : <tspan fill={r.pump_on ? C.blue : C.soft}>{r.pump_on ? 'ON' : 'OFF'}</tspan></T>
      </g>
      <g onClick={() => go('alarms')} className="tft-press cursor-pointer" role="button" aria-label="Alarmes">
        <rect x={132} y={184} width={125} height={50} fill="transparent" />
        {alarm && <Warn x={142} y={198} c={C.red} bg={bottomBg} />}
        <T x={alarm ? 156 : 136} y={198} color={alarm ? C.red : C.soft}>Alarme :</T>
        <T x={136} y={219} color={alarm ? C.red : C.blue}>{alarm ?? 'Œufs en bon état'}</T>
      </g>
      <T x={288} y={190} anchor="middle" color={online ? C.green : C.soft}>Wi-Fi</T>
      <Box x={264} y={200} w={48} h={35} r={8} fill={apOn ? C.cyan : C.bg} stroke={apOn ? C.cyan : C.muted} onPress={() => go('wifi')} label="Wi-Fi">
        <Wifi x={288} y={217} r={11} c={apOn ? C.white : C.muted} />
        <T x={288} y={227} anchor="middle" color={apOn ? C.white : C.soft}>AP</T>
      </Box>
    </>
  );
}

const MENU = [
  ['temp', 'Temp.', Therm, C.blue], ['hum', 'Humid.', Drop, C.teal], ['turn', 'Retour.', Turn, C.amber], ['cycle', 'Incub.', Egg, '#e6700a'],
  ['profiles', 'Profils', List, C.blue], ['water', 'Réserv.', Tank, C.blue], ['clock', 'Heure', Clock, C.ink], ['wifi', 'Wi-Fi', Wifi, C.teal],
  ['alarms', 'Alarmes', Bell, C.red], ['system', 'Système', Gear, C.soft],
];

function Menu({ go, clock }) {
  return (
    <>
      <Title text="Menu" clock={clock} />
      {MENU.map(([target, label, Icon, accent], index) => {
        const col = index % 5;
        const x = 8 + col * 61;
        const w = col === 4 ? 60 : 57;
        const y = index < 5 ? 42 : 124;
        return (
          <Box key={target} x={x} y={y} w={w} h={76} r={12} fill={C.blueLt} stroke={C.blueBd} onPress={() => go(target)} label={label}>
            <Icon x={x + w / 2} y={y + (Icon === Wifi ? 38 : 30)} r={Icon === Wifi ? 15 : 13} c={accent} bg={C.blueLt} />
            <T x={x + w / 2} y={y + 60} font={label.length > 6 ? 'small' : 'body'} anchor="middle">{label}</T>
          </Box>
        );
      })}
      <Back onPress={() => go('dash')} />
    </>
  );
}

// Ligne de réglage : libellé | valeur | - | +
function Row({ index, y0 = 40, pitch = 32, label, value, onMinus, onPlus, disabled }) {
  const y = y0 + index * pitch;
  return (
    <g opacity={disabled ? 0.45 : 1}>
      {index > 0 && <line x1={10} x2={190} y1={y + 0.5} y2={y + 0.5} stroke={C.line} />}
      <T x={12} y={y + pitch / 2} font={pitch < 30 || label.length > 12 ? 'small' : 'body'}>{label}</T>
      <T x={190} y={y + pitch / 2} font="med" color={C.blue} anchor="end">{value}</T>
      <Btn x={198} y={y + 2} w={54} h={pitch - 4} label="-" color={C.blue} onPress={disabled ? undefined : onMinus} font="large" />
      <Btn x={258} y={y + 2} w={54} h={pitch - 4} label="+" fill={C.blueLt} color={C.blue} onPress={disabled ? undefined : onPlus} font="large" />
    </g>
  );
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function TempScreen({ reading, send, back, clock }) {
  const r = reading ?? {};
  const phaseAuto = r.phase_auto === true && (r.incubation_day ?? 0) > 0;
  const [draft, setDraft] = useState(isNum(r.target_temperature) ? r.target_temperature : 37.8);
  const changed = isNum(r.target_temperature) ? Math.abs(draft - r.target_temperature) >= 0.05 : true;
  return (
    <>
      <Title text="Température" clock={clock} />
      <Row index={0} label="Consigne (C)" value={draft.toFixed(1)} disabled={phaseAuto}
        onMinus={() => setDraft((v) => Math.round(clamp(v - 0.1, 30, 40) * 10) / 10)}
        onPlus={() => setDraft((v) => Math.round(clamp(v + 0.1, 30, 40) * 10) / 10)} />
      <T x={12} y={88} font="body" color={C.soft}>Actuelle : <tspan fill={C.blue}>{isNum(r.temperature) && !r.sensor_fault ? `${comma(r.temperature)} C` : '--'}</tspan></T>
      <T x={12} y={110} font="body" color={C.soft}>Chauffage : <tspan fill={C.blue}>{isNum(r.heating_pwm) ? `${Math.round(r.heating_pwm)} %` : '--'}</tspan></T>
      <T x={12} y={136} color={phaseAuto ? C.amber : C.soft}>
        {phaseAuto ? 'Phases automatiques : consigne fixée par le programme' : 'Réglez puis touchez Appliquer.'}
      </T>
      <Btn x={8} y={160} w={304} h={34} label="Appliquer" fill={phaseAuto || !changed ? C.card : C.green} color={phaseAuto || !changed ? C.muted : C.white}
        onPress={phaseAuto || !changed ? undefined : () => send('temp', 'temp_setpoint', draft.toFixed(1), 'Consigne de température')} />
      <Back onPress={back} />
    </>
  );
}

const FAN_MODES = [['auto', 'AUTO'], ['on', 'ON'], ['off', 'OFF']];

function HumScreen({ reading, send, back, clock }) {
  const r = reading ?? {};
  const phaseAuto = r.phase_auto === true && (r.incubation_day ?? 0) > 0;
  const [draft, setDraft] = useState(isNum(r.target_humidity) ? Math.round(r.target_humidity) : 55);
  const [fan, setFan] = useState(null);
  const changed = isNum(r.target_humidity) ? draft !== Math.round(r.target_humidity) : true;
  const cycleFan = (dir) => setFan((current) => (current === null ? (dir > 0 ? 0 : 2) : (current + dir + 3) % 3));
  return (
    <>
      <Title text="Humidité" clock={clock} />
      <Row index={0} label="Consigne (%)" value={String(draft)} disabled={phaseAuto}
        onMinus={() => setDraft((v) => clamp(v - 1, 30, 90))} onPlus={() => setDraft((v) => clamp(v + 1, 30, 90))} />
      <Row index={1} label="Ventilation" value={fan === null ? (r.mixing_fan_on ? 'ON' : 'OFF') : FAN_MODES[fan][1]}
        onMinus={() => cycleFan(-1)} onPlus={() => cycleFan(1)} />
      <T x={12} y={120} font="body" color={C.soft}>Actuelle : <tspan fill={C.blue}>{isNum(r.humidity) && !r.sensor_fault ? `${Math.round(r.humidity)} %` : '--'}</tspan>
        <tspan dx={12}>Brumisateur : </tspan><tspan fill={r.humidifier_on ? C.blue : C.soft}>{r.humidifier_on ? 'ON' : 'OFF'}</tspan></T>
      <T x={12} y={142} color={phaseAuto ? C.amber : C.soft}>{phaseAuto ? 'Phases automatiques : consigne fixée par le programme' : 'Réglez puis touchez Appliquer.'}</T>
      <Btn x={8} y={160} w={304} h={34} label="Appliquer"
        fill={(changed && !phaseAuto) || fan !== null ? C.green : C.card} color={(changed && !phaseAuto) || fan !== null ? C.white : C.muted}
        onPress={(changed && !phaseAuto) || fan !== null ? () => {
          if (changed && !phaseAuto) send('hum', 'hum_setpoint', String(draft), 'Consigne d’humidité');
          if (fan !== null) { send('fan', 'mixing_fan', FAN_MODES[fan][0], 'Ventilation'); setFan(null); }
        } : undefined} />
      <Back onPress={back} />
    </>
  );
}

function TurnScreen({ reading, send, back, clock, secondsLeft }) {
  const r = reading ?? {};
  const [draft, setDraft] = useState(isNum(r.turn_interval_h) ? r.turn_interval_h : 3);
  const [confirmUntil, setConfirmUntil] = useState(0);
  const confirming = Date.now() < confirmUntil;
  useEffect(() => {
    if (!confirming) return undefined;
    const timer = setTimeout(() => setConfirmUntil(0), confirmUntil - Date.now());
    return () => clearTimeout(timer);
  }, [confirming, confirmUntil]);
  const changed = isNum(r.turn_interval_h) ? draft !== r.turn_interval_h : true;
  const state = r.motor_running ? 'EN COURS' : r.motor_fault ? 'DÉFAUT MOTEUR' : 'Repos';
  return (
    <>
      <Title text="Retournement" clock={clock} />
      <Row index={0} pitch={34} label="Intervalle (h)" value={String(draft)}
        onMinus={() => setDraft((v) => clamp(v - 1, 1, 24))} onPlus={() => setDraft((v) => clamp(v + 1, 1, 24))} />
      <Btn x={8} y={80} w={148} h={44} label={r.turn_auto === false ? 'Mode: MANUEL' : 'Mode: AUTO'}
        onPress={() => send('turnAuto', 'turn_auto', r.turn_auto === false ? 'on' : 'off', 'Retournement automatique')} />
      <Btn x={164} y={80} w={148} h={44} label={confirming ? 'Confirmer ?' : 'Tourner'} fill={confirming ? '#e6700a' : C.green} color={C.white}
        onPress={() => {
          if (!confirming) { setConfirmUntil(Date.now() + 5000); return; }
          setConfirmUntil(0);
          send('turn', 'turning_motor', 'trigger', 'Retournement manuel');
        }} />
      <T x={12} y={142} font="body" color={r.motor_fault ? C.red : C.green}>{`État : ${state}`}</T>
      <T x={12} y={165} font="body">{`Prochain : ${nextTurnText(reading, secondsLeft)}`}</T>
      <T x={12} y={188} font="body" color={C.soft}>{`Fins de course  G : ${r.motor_endstop_left ? 'ON' : '-'}   D : ${r.motor_endstop_right ? 'ON' : '-'}`}</T>
      {changed && <Btn x={236} y={156} w={76} h={26} label="Appliquer" fill={C.green} color={C.white}
        onPress={() => send('turnInterval', 'turn_interval', String(draft), 'Intervalle de retournement')} />}
      <Back onPress={back} />
    </>
  );
}

function WaterScreen({ reading, send, back, clock }) {
  const r = reading ?? {};
  const level = r.water_level_empty ? ['VIDE', C.red] : r.water_level_low ? ['BASSE', C.amber] : ['OK', C.blue];
  return (
    <>
      <Title text="Réservoir" clock={clock} />
      <T x={12} y={58} font="large" color={level[1]}>{`Niveau : ${level[0]}`}</T>
      <T x={12} y={96} font="large" color={r.pump_on ? C.teal : C.muted}>{`Pompe : ${r.pump_on ? 'ON' : 'OFF'}`}</T>
      <T x={12} y={130} color={C.soft}>Le bouton met la pompe en marche ou l’arrête.</T>
      <Btn x={8} y={160} w={304} h={38} label={r.pump_on ? 'Arrêter la pompe' : 'Mettre la pompe en marche'} fill={C.blue} color={C.white}
        onPress={() => send('pump', 'pump', r.pump_on ? 'off' : 'on', 'Pompe à eau')} />
      <Back onPress={back} />
    </>
  );
}

function ClockScreen({ reading, now, send, back, clock }) {
  const r = reading ?? {};
  const [confirmUntil, setConfirmUntil] = useState(0);
  const confirming = Date.now() < confirmUntil;
  useEffect(() => {
    if (!confirming) return undefined;
    const timer = setTimeout(() => setConfirmUntil(0), confirmUntil - Date.now());
    return () => clearTimeout(timer);
  }, [confirming, confirmUntil]);
  const started = isNum(r.incubation_day) && r.incubation_day > 0;
  const device = isNum(r.device_time) ? new Date(r.device_time * 1000) : null;
  const fmt = (d) => `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}  ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  return (
    <>
      <Title text="Horloge" clock={clock} />
      <T x={12} y={56} font="body" color={C.soft}>Couveuse</T>
      <T x={12} y={78} font="med" color={C.blue}>{device ? fmt(device) : 'inconnue'}</T>
      <T x={12} y={102} font="body" color={C.soft}>Ce téléphone</T>
      <T x={12} y={122} font="med">{fmt(now)}</T>
      <T x={12} y={146} color={started ? C.green : C.amber}>{started ? `Incubation : jour ${r.incubation_day}` : 'Incubation non démarrée'}</T>
      <Btn x={8} y={160} w={96} h={34} label="Mettre à l’heure" fill={C.green} color={C.white} font="small"
        onPress={() => send('clock', 'set_time', String(Math.floor(Date.now() / 1000)), 'Mise à l’heure')} />
      <Btn x={108} y={160} w={100} h={34} label={r.phase_auto === false ? 'Phase PERSO' : 'Phase AUTO'} font="small"
        onPress={() => send('phase', 'phase_auto', r.phase_auto === false ? 'on' : 'off', 'Phases automatiques')} />
      <Btn x={212} y={160} w={100} h={34} label={confirming ? 'Confirmer ?' : started ? 'Redémarrer' : 'Démarrer'} font="small"
        fill={confirming ? '#e6700a' : C.card} color={confirming ? C.white : C.ink}
        onPress={() => {
          if (!confirming) { setConfirmUntil(Date.now() + 5000); return; }
          setConfirmUntil(0);
          send('cycle', 'cycle', String(Math.floor(Date.now() / 1000)), 'Début de l’incubation');
        }} />
      <Back onPress={back} />
    </>
  );
}

// Comme l'écran Wi-Fi de la couveuse : état, point d'accès, [Réseau Wi-Fi]
// [Point d'accès]. Hors ligne, les boutons ouvrent la page « Mode en ligne et
// Wi-Fi » de l'application (nom et mot de passe du point d'accès compris) ;
// en ligne, ces réglages se font sur la couveuse ou en local.
function WifiScreen({ apOn, apName, online, back, clock, onOpenNetwork }) {
  return (
    <>
      <Title text="Wi-Fi" clock={clock} />
      <T x={12} y={46} font="body">{`État : ${online ? 'connectée (en ligne)' : 'hors ligne'}`}</T>
      <T x={12} y={68} font="body" color={apOn ? C.teal : C.soft}>{`Point d’accès : ${apOn === undefined ? 'inconnu' : apOn ? 'ouvert' : 'fermé'}`}</T>
      {apName && <T x={12} y={88} color={C.soft}>{`Nom : ${apName}`}</T>}
      {onOpenNetwork ? (
        <>
          <Btn x={8} y={114} w={148} h={38} label="Réseau Wi-Fi" fill={C.blue} color={C.white} font="body" onPress={onOpenNetwork} />
          <Btn x={164} y={114} w={148} h={38} label="Point d’accès" fill={C.blue} color={C.white} font="body" onPress={onOpenNetwork} />
          <T x={12} y={170} color={C.soft}>Nom et mot de passe : dans l’application ou sur la couveuse.</T>
        </>
      ) : (
        <>
          <T x={12} y={120} color={C.soft}>Le réseau Wi-Fi et le point d’accès se règlent</T>
          <T x={12} y={136} color={C.soft}>sur l’écran de la couveuse ou dans l’application hors ligne.</T>
        </>
      )}
      <Back onPress={back} />
    </>
  );
}

function AlarmScreen({ alarms, back, clock }) {
  const list = (alarms ?? []).slice(0, 8);
  return (
    <>
      <Title text="Alarmes" clock={clock} />
      {list.length === 0 && <T x={12} y={50} font="body" color={C.soft}>Aucune alarme enregistrée</T>}
      {list.map((alarm, index) => (
        <T key={alarm.id ?? index} x={12} y={50 + index * 19} font="body" color={alarm.active ? C.red : C.ink}>
          {`${alarm.when ?? ''}    ${alarm.label}`}
        </T>
      ))}
      <Back onPress={back} />
    </>
  );
}

function useConfirm() {
  const [until, setUntil] = useState(0);
  const confirming = Date.now() < until;
  useEffect(() => {
    if (!confirming) return undefined;
    const timer = setTimeout(() => setUntil(0), until - Date.now());
    return () => clearTimeout(timer);
  }, [confirming, until]);
  // Premier appui : « Confirmer ? » pendant 5 s ; second appui : action.
  return [confirming, (action) => { if (!confirming) { setUntil(Date.now() + 5000); return; } setUntil(0); action(); }];
}

const PHASES = ['Incubation (retournement)', 'Éclosion (sans retournement)', 'Perso (consignes manuelles)'];

function CycleScreen({ reading, send, back, clock, go, cycle, profile }) {
  const r = reading ?? {};
  const [confirming, confirm] = useConfirm();
  const day = isNum(r.incubation_day) ? r.incubation_day : 0;
  const total = cycle?.total || profile?.duration_days;
  const name = cycle?.species || profile?.name || '—';
  const phase = r.phase_auto === false ? PHASES[2] : day <= 0 ? 'Auto, en attente du démarrage' : PHASES[r.phase] ?? '—';
  return (
    <>
      <Title text="Incubation" clock={clock} />
      <T x={12} y={50} font="body" color={C.blue}>{`Profil : ${name}`}</T>
      <T x={12} y={72} font="body" color={day > 0 ? C.green : C.amber}>
        {day > 0 ? `Jour ${day}${total ? ` / ${total}   (reste ${Math.max(0, total - day)} j)` : ''}` : 'Incubation non démarrée'}
      </T>
      <T x={12} y={94}>{`Phase : ${phase}`}</T>
      <T x={12} y={114} color={C.soft}>{`Consignes : ${isNum(r.target_temperature) ? `${comma(r.target_temperature)} °C` : '--'}  ${isNum(r.target_humidity) ? `${Math.round(r.target_humidity)} %` : '--'}`}</T>
      <T x={12} y={134} color={C.soft}>{`Retournement : ${r.turn_auto === false ? 'arrêté' : isNum(r.turn_interval_h) ? `toutes les ${r.turn_interval_h} h` : '--'}`}</T>
      <Btn x={8} y={152} w={96} h={44} label="Profils" font="body" onPress={() => go('profiles')} />
      <Btn x={108} y={152} w={100} h={44} label={r.phase_auto === false ? 'Phase PERSO' : 'Phase AUTO'} font="body"
        onPress={() => send('phase', 'phase_auto', r.phase_auto === false ? 'on' : 'off', 'Phases automatiques')} />
      <Btn x={212} y={152} w={100} h={44} label={confirming ? 'Confirmer ?' : day > 0 ? 'Arrêter' : 'Démarrer'} font="body"
        fill={confirming ? '#e6700a' : day > 0 ? C.card : C.green} color={confirming || day <= 0 ? C.white : C.red}
        onPress={() => confirm(() => send('cycle', 'cycle', day > 0 ? 'stop' : String(Math.floor(Date.now() / 1000)),
          day > 0 ? 'Arrêt de l’incubation' : 'Début de l’incubation'))} />
      <Back onPress={back} />
    </>
  );
}

const hatchTemp = (p) => Number(p.temp_min);
const incubTemp = (p) => Math.round(((Number(p.temp_min) + Number(p.temp_max)) / 2) * 10) / 10;
const midHum = (a, b) => Math.round((Number(a) + Number(b)) / 2);

function ProfilesScreen({ send, back, clock, profiles, profile, onChoose, go }) {
  const list = (profiles?.length ? profiles : BUILTIN_PROFILES).slice(0, 8);
  const [sel, setSel] = useState(() => Math.max(0, list.findIndex((p) => p.name === profile?.name)));
  const p = list[sel] ?? list[0];
  const choose = () => {
    const action = profileCommandAction(p);
    if (!action) return;
    send('profile', 'profile', action, 'Profil d’incubation');
    const name = String(p.name).trim().slice(0, 24).trim();
    if (name.length >= 2 && !/["\\]/.test(name)) send('profileName', 'profile_name', name, 'Nom du profil');
    onChoose?.(p);
  };
  return (
    <>
      <Title text="Profils" clock={clock} />
      {list.map((item, index) => {
        const y = 38 + index * 20;
        const active = item.name === profile?.name;
        return (
          <g key={item.id ?? item.name} onClick={() => setSel(index)} className="tft-press cursor-pointer" role="button" aria-label={item.name}>
            <rect x={8} y={y + 1} width={146} height={18} rx={5} fill={index === sel ? C.blueLt : C.bg} stroke={index === sel ? C.blueBd : 'none'} />
            <T x={14} y={y + 10} color={active ? C.blue : C.ink}>{item.name.length > 18 ? `${item.name.slice(0, 17)}.` : item.name}</T>
            {active && <circle cx={146} cy={y + 10} r={3} fill={C.green} />}
          </g>
        );
      })}
      <line x1={156.5} x2={156.5} y1={40} y2={196} stroke={C.line} />
      {p && (
        <>
          <T x={164} y={48}>{`Durée : ${p.duration_days} jours`}</T>
          <T x={164} y={66}>{`Temp. : ${comma(incubTemp(p))} °C`}</T>
          <T x={164} y={84}>{`Éclosion : ${comma(hatchTemp(p))} °C`}</T>
          <T x={164} y={102}>{`Humidité : ${midHum(p.humidity_phase1_min, p.humidity_phase1_max)} / ${midHum(p.humidity_phase2_min, p.humidity_phase2_max)} %`}</T>
          <T x={164} y={120}>{`Arrêt retourn. : J${p.turning_stop_day}`}</T>
          <T x={164} y={138}>{`Retourn. : ${p.turn_interval_h ?? 1} h`}</T>
        </>
      )}
      <Btn x={160} y={160} w={152} h={36} label="Choisir" fill={C.green} color={C.white} onPress={choose} />
      <Btn x={8} y={204} w={148} h={32} label="Modifier" onPress={() => go('profEdit', p)} />
      <Btn x={164} y={204} w={148} h={32} label="Retour" fill={C.yellow} color={C.blue} onPress={back} />
    </>
  );
}

// Modifier un profil (tous ses paramètres) puis l'envoyer à la couveuse.
function ProfileEditScreen({ send, back, clock, base }) {
  const start = base ?? BUILTIN_PROFILES[0];
  const [d, setD] = useState(() => ({
    days: Number(start.duration_days), temp: incubTemp(start), hatch: hatchTemp(start),
    hum1: midHum(start.humidity_phase1_min, start.humidity_phase1_max), hum2: midHum(start.humidity_phase2_min, start.humidity_phase2_max),
    stop: Number(start.turning_stop_day), turn: Number(start.turn_interval_h ?? 1),
  }));
  const step = (key, delta, min, max, decimals = 0) => setD((cur) => {
    const value = Math.round(clamp(cur[key] + delta, min, max) * 10 ** decimals) / 10 ** decimals;
    const next = { ...cur, [key]: value };
    if (next.stop > next.days) next.stop = next.days;
    return next;
  });
  const rows = [
    ['Durée (jours)', 'days', 1, 1, 60, 0], ['Température (C)', 'temp', 0.1, 30, 40, 1], ['Éclosion (C)', 'hatch', 0.1, 30, 40, 1],
    ['Humidité incub. %', 'hum1', 1, 30, 90, 0], ['Humidité éclos. %', 'hum2', 1, 30, 90, 0],
    ['Arrêt retourn. (j)', 'stop', 1, 1, 60, 0], ['Retournement (h)', 'turn', 1, 1, 24, 0],
  ];
  const apply = () => {
    const action = [d.days, Math.round(d.temp * 10), Math.round(d.hatch * 10), d.hum1, d.hum2, Math.min(d.stop, d.days), d.turn].join(',');
    send('profile', 'profile', action, 'Profil d’incubation modifié');
  };
  return (
    <>
      <Title text="Modifier le profil" clock={clock} />
      {rows.map(([label, key, delta, min, max, decimals], index) => (
        <Row key={key} index={index} y0={38} pitch={23} label={label} value={decimals ? d[key].toFixed(1) : String(d[key])}
          onMinus={() => step(key, -delta, min, max, decimals)} onPlus={() => step(key, delta, min, max, decimals)} />
      ))}
      <Btn x={8} y={204} w={148} h={32} label="Envoyer" fill={C.green} color={C.white} onPress={() => { apply(); back(); }} />
      <Btn x={164} y={204} w={148} h={32} label="Retour" fill={C.yellow} color={C.blue} onPress={back} />
    </>
  );
}

function SystemScreen({ info, send, back, clock }) {
  const [rebooting, confirmReboot] = useConfirm();
  const [wiping, confirmWipe] = useConfirm();
  const token = () => String(Math.floor(Date.now() / 1000));
  return (
    <>
      <Title text="Système" clock={clock} />
      <T x={12} y={50} font="body">{`Logiciel v${info?.fw ?? '?'}`}</T>
      <T x={12} y={74} font="body" color={info?.role === 'master' ? C.green : C.ink}>{`${info?.role === 'master' ? 'MASTER' : info?.role === 'slave' ? 'SLAVE' : 'Couveuse'} ${info?.number ?? ''}`}</T>
      <T x={12} y={98} font="body" color={C.soft}>{info?.name ?? ''}</T>
      <Btn x={8} y={152} w={150} h={44} label={rebooting ? 'Confirmer ?' : 'Redémarrer'} font="body"
        fill={rebooting ? '#e6700a' : C.card} color={rebooting ? C.white : C.ink}
        onPress={() => confirmReboot(() => send('reboot', 'reboot', token(), 'Redémarrage'))} />
      <Btn x={162} y={152} w={150} h={44} label={wiping ? 'Confirmer ?' : 'État d’usine'} font="body"
        fill={wiping ? C.red : C.card} color={wiping ? C.white : C.red}
        onPress={() => confirmWipe(() => send('factory', 'factory_reset', token(), 'Remise à l’état d’usine'))} />
      <Back onPress={back} />
    </>
  );
}

// ---------------------------------------------------------------- Composant
// reading : dernière mesure (champs de l'API). readingAt : date de cette mesure.
// send(key, actuator, action, label) : envoi d'un ordre. alarms : [{ label, when, active }].
export default function TftScreen({
  reading, readingAt, send, alarms, info, apOn, online, onOpenNetwork, readOnly, initialScreen = 'dash', aspect, cycle, profiles, apName,
}) {
  const [screen, setScreen] = useState(initialScreen);
  const [backTo, setBackTo] = useState('menu');
  const [editBase, setEditBase] = useState(null);
  const [chosen, setChosen] = useState(null);  // profil choisi depuis cet écran (la couveuse ne le renvoie pas)
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(timer); }, []);

  const go = (target, data) => {
    if (target === 'dash' || target === 'menu') { setScreen(target); return; }
    if (target === 'profEdit') { setEditBase(data ?? null); setBackTo('profiles'); setScreen(target); return; }
    setBackTo(screen === 'dash' ? 'dash' : screen === 'cycle' && target === 'profiles' ? 'cycle' : 'menu');
    setScreen(target);
  };
  const back = () => {
    if (screen === 'profEdit') { setBackTo('menu'); setScreen('profiles'); return; }
    setScreen(backTo);
  };
  const profile = chosen ?? (cycle?.species ? (profiles ?? BUILTIN_PROFILES).find((p) => p.name === cycle.species) ?? { name: cycle.species } : null);
  const deviceNow = useMemo(() => {
    if (!isNum(reading?.device_time) || !readingAt) return now;
    const offset = reading.device_time * 1000 - new Date(readingAt).getTime();
    return Math.abs(offset) > 120000 ? new Date(now.getTime() + offset) : now;
  }, [reading, readingAt, now]);
  const secondsLeft = isNum(reading?.next_turn_s) && readingAt
    ? reading.next_turn_s - (now.getTime() - new Date(readingAt).getTime()) / 1000 : null;
  const clock = `${pad2(deviceNow.getHours())}:${pad2(deviceNow.getMinutes())}`;
  const act = (key, actuator, action, label) => { if (!readOnly) send(key, actuator, action, label); };
  const common = { reading, send: act, back, clock, secondsLeft, now: deviceNow };

  const vb = useMemo(() => {
    if (!aspect || Math.abs(aspect - 4 / 3) < 0.01) return { x: 0, y: 0, w: 320, h: 240 };
    if (aspect > 4 / 3) { const w = 240 * aspect; return { x: -(w - 320) / 2, y: 0, w, h: 240 }; }
    const h = 320 / aspect;
    return { x: 0, y: -(h - 240) / 2, w: 320, h };
  }, [aspect]);
  return (
    <svg viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} className="block h-full w-full select-none" role="img" aria-label="Écran de la couveuse">
      <style>{'.tft-press:active{opacity:.6}'}</style>
      <Frame vb={vb}>
        {screen === 'dash' && <Dashboard reading={reading} now={deviceNow} secondsLeft={secondsLeft} apOn={apOn} online={online} go={go} cycle={cycle} />}
        {screen === 'menu' && <Menu go={go} clock={clock} />}
        {screen === 'temp' && <TempScreen {...common} />}
        {screen === 'hum' && <HumScreen {...common} />}
        {screen === 'turn' && <TurnScreen {...common} />}
        {screen === 'water' && <WaterScreen {...common} />}
        {screen === 'clock' && <ClockScreen {...common} />}
        {screen === 'wifi' && <WifiScreen apOn={apOn} apName={apName} online={online} back={back} clock={clock} onOpenNetwork={onOpenNetwork} />}
        {screen === 'alarms' && <AlarmScreen alarms={alarms} back={back} clock={clock} />}
        {screen === 'system' && <SystemScreen info={info} send={act} back={back} clock={clock} />}
        {screen === 'cycle' && <CycleScreen {...common} go={go} cycle={cycle} profile={profile} />}
        {screen === 'profiles' && <ProfilesScreen {...common} go={go} profiles={profiles} profile={profile} onChoose={setChosen} />}
        {screen === 'profEdit' && <ProfileEditScreen {...common} base={editBase} />}
      </Frame>
    </svg>
  );
}
