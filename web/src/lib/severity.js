// Gravité des alarmes (web/server/gateway.js : critique / élevée / moyenne).
const SEVERITIES = {
  critique: { tone: 'crit', label: 'Critique', rank: 0 },
  'élevée': { tone: 'crit', label: 'Élevée', rank: 1 },
  moyenne: { tone: 'warn', label: 'Moyenne', rank: 2 },
};

export function severityInfo(severity) {
  return SEVERITIES[severity] || { tone: 'warn', label: severity || 'Attention', rank: 3 };
}
