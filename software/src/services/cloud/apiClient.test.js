import { describe, expect, it } from "vitest";
import { normalizeHistoryPeriod, normalizeReading, requestUrl, waitForCommand } from "./apiClient";

describe("normalizeReading", () => {
  it("treats readings without an explicit healthy sensor flag as unavailable", () => {
    const reading = normalizeReading({ temperature: 0, humidity: 0 });

    expect(reading.sensor_fault).toBe(true);
    expect(reading.defaut_sonde).toBe(true);
    expect(reading.temperature).toBeNull();
    expect(reading.humidite).toBeNull();
  });

  it("maps every firmware field (firmware/src/net.cpp) to the interface vocabulary", () => {
    const reading = normalizeReading({
      temperature: 37.6, humidity: 54, heating_pwm: 40, sensor_fault: false,
      target_temperature: 37.8, target_humidity: 55,
      heater_on: true, mixing_fan_on: false, humidifier_on: true, pump_on: false,
      debug_led_on: true, water_level_low: true, motor_running: true,
      temp_high_alarm: true,
    });

    expect(reading).toMatchObject({
      temperature: 37.6,
      humidite: 54,
      pwm_chauffage: 40,
      consigne_temperature: 37.8,
      consigne_humidite: 55,
      etat_chauffage: "on",
      etat_ventilateur_brassage: "off",
      etat_humidificateur: "on",
      etat_pompe: "off",
      etat_led_debug: "on",
      niveau_eau: "bas",
      moteur_en_marche: true,
      alarme_temperature_haute: true,
    });
  });

  it("reports an actuator the firmware does not send as unknown, not as off", () => {
    const reading = normalizeReading({ temperature: 37, humidity: 50, sensor_fault: false });

    expect(reading.etat_ventilateur_extraction).toBeNull();
    expect(reading.etat_humidificateur).toBeNull();
  });

  it("accepts readings only when the sensor explicitly reports healthy", () => {
    const reading = normalizeReading({
      temperature: 37.5,
      humidity: 55,
      sensor_fault: false,
    });

    expect(reading.sensor_fault).toBe(false);
    expect(reading.defaut_sonde).toBe(false);
  });
});

describe("requestUrl", () => {
  it("routes production requests through the Vercel function query path", () => {
    expect(requestUrl("/auth/login", "/api", true)).toBe("/api?path=%2Fauth%2Flogin");
  });

  it("preserves route query parameters for the function router", () => {
    expect(requestUrl("/telemetry/history?period=24h", "/api", true))
      .toBe("/api?period=24h&path=%2Ftelemetry%2Fhistory");
  });

  it("keeps local development requests on the REST API paths", () => {
    expect(requestUrl("/auth/login", "http://localhost:8000", false))
      .toBe("http://localhost:8000/auth/login");
  });
});

describe("normalizeHistoryPeriod", () => {
  it("preserves valid custom date ranges for the API", () => {
    expect(normalizeHistoryPeriod("2026-12-01_2026-12-07")).toBe("2026-12-01_2026-12-07");
  });

  it("falls back to the supported default for malformed ranges", () => {
    expect(normalizeHistoryPeriod("not-a-date")).toBe("30d");
  });
});

describe("waitForCommand", () => {
  const fast = { intervalMs: 1 };

  it("resolves only once the module acknowledged the command, reporting every state", async () => {
    const states = ["delivered", "received", "executing", "acknowledged"];
    const getCommand = async () => ({ id: "c1", status: states.shift() });
    const seen = [];

    await expect(waitForCommand("inc", { id: "c1", status: "pending" },
      { ...fast, getCommand, onProgress: (command) => seen.push(command.status) }))
      .resolves.toMatchObject({ status: "acknowledged" });
    expect(seen).toEqual(["pending", "delivered", "received", "executing", "acknowledged"]);
  });

  it("rejects when the firmware reports a failure, with its reason", async () => {
    const getCommand = async () => ({ id: "c1", status: "failed", status_detail: "Phase automatique active" });

    await expect(waitForCommand("inc", { id: "c1", status: "pending" }, { ...fast, getCommand }))
      .rejects.toThrow(/n’a pas exécuté la commande : Phase automatique active/);
  });

  it("rejects expired commands", async () => {
    const getCommand = async () => ({ id: "c1", status: "expired" });

    await expect(waitForCommand("inc", { id: "c1", status: "pending" }, { ...fast, getCommand }))
      .rejects.toThrow(/expirée/);
  });

  it("gives up after the timeout when the device stays offline", async () => {
    const getCommand = async () => ({ id: "c1", status: "pending" });

    await expect(waitForCommand("inc", { id: "c1", status: "pending" }, { timeoutMs: 5, intervalMs: 2, getCommand }))
      .rejects.toThrow(/dernier état : En attente/);
  });
});
