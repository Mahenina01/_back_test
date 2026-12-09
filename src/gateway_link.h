#pragma once
// Role MASTER uniquement (sans effet sur un SLAVE) : synchronisation avec l'API (POST /gateway/sync).
// Tache dediee : une requete HTTPS lente ou une coupure d'Internet ne bloque
// jamais la regulation ni la liaison avec les SLAVES.
namespace GatewayLink {
// true : synchronisation demarree (la connexion HTTPS au serveur est prioritaire).
bool begin();
// Etat de la liaison avec l'espace en ligne :
//   "off"        : pas MASTER, ou serveur non configure dans le firmware ;
//   "connecting" : serveur pas encore joint (Wi-Fi absent, Internet coupe) ;
//   "no-internet": Wi-Fi connecte mais le reseau n'a plus acces a Internet
//                  (diagnostic d'une coupure, efface au premier succes) ;
//   "waiting"    : en ligne, en attente d'ajout a un compte (par son numero) ;
//   "online"     : ajoutee a un compte, mesures transmises ;
//   "refused"    : numero deja utilise par une autre carte (voir le journal serie).
const char* state();
}
