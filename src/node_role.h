#pragma once
// Role du module, fixe a la compilation (platformio.ini) :
//   pio run -e master   -> passerelle : Wi-Fi Internet + API + relais ESP-NOW
//   pio run -e slave    -> couveuse autonome reliee au MASTER par ESP-NOW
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
