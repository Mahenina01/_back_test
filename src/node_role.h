#pragma once
// Role PAR DEFAUT du module (premier demarrage) ; ensuite le role est choisi
// localement (plateforme OFFLINE, portail de secours) et memorise en NVS
// (src/identity.cpp). Un seul firmware :
//   pio run -e master   -> defaut MASTER : Wi-Fi Internet + API + relais ESP-NOW
//   pio run -e slave    -> defaut SLAVE  : couveuse reliee a son MASTER par ESP-NOW
// Dans les deux cas la regulation de la couveuse est locale et ne depend
// jamais du reseau.
#ifndef NODE_ROLE_MASTER
#define NODE_ROLE_MASTER 1
#endif

#if NODE_ROLE_MASTER
#define NODE_ROLE_NAME "master"
#else
#define NODE_ROLE_NAME "slave"
#endif
