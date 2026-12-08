#pragma once

// Liaison MQTT (EMQX) de la LED de diagnostic.
// Le reseau (DNS, TCP, TLS, MQTT) tourne dans une tache FreeRTOS dediee :
// la boucle principale, qui pilote le chauffage et le moteur, ne bloque jamais.
namespace MqttLink {
void begin();   // a appeler apres la configuration du Wi-Fi
void update();  // a appeler dans loop() : applique les commandes recues
}
