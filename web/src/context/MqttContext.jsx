import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import mqtt from 'mqtt';

const statusTopic = 'esp32-devkit-v1/status';
const debugLedCommandTopic = 'esp32-devkit-v1/commands/debug-led';
const debugLedStateTopic = 'esp32-devkit-v1/state/debug-led';
const mqttUrl = import.meta.env.VITE_MQTT_URL;
const mqttUsername = import.meta.env.VITE_MQTT_USERNAME;
const mqttPassword = import.meta.env.VITE_MQTT_PASSWORD;

const MqttContext = createContext(null);

export function MqttProvider({ children }) {
  const clientRef = useRef(null);
  const [connection, setConnection] = useState('Connexion en cours');
  const [connected, setConnected] = useState(false);
  const [deviceStatus, setDeviceStatus] = useState('inconnu');
  const [debugLedState, setDebugLedState] = useState(null);
  const pendingCommandsRef = useRef(new Map());

  const publishDebugLed = useCallback((state) => new Promise((resolve, reject) => {
    const client = clientRef.current;
    if (!client?.connected) {
      reject(new Error('Connexion au broker MQTT indisponible.'));
      return;
    }

    const commandId = globalThis.crypto?.randomUUID?.()
      ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const timeoutId = setTimeout(() => {
      pendingCommandsRef.current.delete(commandId);
      reject(new Error('Aucune confirmation de l’ESP32 pour la LED de diagnostic.'));
    }, 10000);
    pendingCommandsRef.current.set(commandId, { resolve, reject, timeoutId });

    client.publish(
      debugLedCommandTopic,
      JSON.stringify({ command_id: commandId, state }),
      { qos: 1 },
      (error) => {
        if (!error) return;
        clearTimeout(timeoutId);
        pendingCommandsRef.current.delete(commandId);
        reject(error);
      },
    );
  }), []);

  useEffect(() => {
    if (!mqttUrl || !mqttUsername || !mqttPassword) {
      setConnection('Configuration MQTT manquante');
      setConnected(false);
      return undefined;
    }

    const client = mqtt.connect(mqttUrl, {
      username: mqttUsername,
      password: mqttPassword,
      clientId: `web-${Math.random().toString(16).slice(2, 10)}`,
      clean: true,
      connectTimeout: 10000,
      reconnectPeriod: 3000,
    });
    clientRef.current = client;

    client.on('connect', () => {
      client.subscribe([statusTopic, debugLedStateTopic], (error) => {
        if (error) {
          setConnection('Échec de l’abonnement MQTT');
          setConnected(false);
          return;
        }
        setConnection('Connecté au broker');
        setConnected(true);
      });
    });
    client.on('reconnect', () => {
      setConnection('Reconnexion…');
      setConnected(false);
    });
    client.on('offline', () => {
      setConnection('Hors ligne');
      setConnected(false);
    });
    client.on('close', () => {
      setConnection('Hors ligne');
      setConnected(false);
    });
    client.on('error', () => {
      setConnection('Erreur MQTT');
      setConnected(false);
    });
    client.on('message', (topic, message) => {
      const value = message.toString();
      if (topic === statusTopic) {
        setDeviceStatus(value);
        return;
      }
      if (topic === debugLedStateTopic) {
        try {
          const response = JSON.parse(value);
          if (response.state === 'on' || response.state === 'off') {
            setDebugLedState(response.state === 'on');
          }
          const pending = pendingCommandsRef.current.get(response.command_id);
          if (pending) {
            clearTimeout(pending.timeoutId);
            pendingCommandsRef.current.delete(response.command_id);
            if (response.success) pending.resolve(response);
            else pending.reject(new Error('L’ESP32 a refusé la commande de la LED.'));
          }
        } catch (error) {
          console.error('Réponse MQTT de la LED invalide :', error);
        }
      }
    });

    return () => {
      clientRef.current = null;
      for (const pending of pendingCommandsRef.current.values()) {
        clearTimeout(pending.timeoutId);
        pending.reject(new Error('Connexion MQTT fermée.'));
      }
      pendingCommandsRef.current.clear();
      client.end(true);
    };
  }, []);

  return (
    <MqttContext.Provider value={{ connection, connected, deviceStatus, debugLedState, publishDebugLed }}>
      {children}
    </MqttContext.Provider>
  );
}

export function useMqtt() {
  const context = useContext(MqttContext);
  if (!context) {
    throw new Error('useMqtt must be used within MqttProvider');
  }
  return context;
}
