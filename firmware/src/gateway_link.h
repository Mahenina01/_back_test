#pragma once
// Role MASTER uniquement (sans effet sur un SLAVE) : synchronisation avec l'API (POST /gateway/sync).
// Tache dediee : une requete HTTPS lente ou une coupure d'Internet ne bloque
// jamais la regulation ni la liaison avec les SLAVES.
namespace GatewayLink {
void begin();
}
