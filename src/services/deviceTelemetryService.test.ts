import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectDeviceIdentity,
  readAndroidBridgeBattery,
  classifyBatteryBadge,
  formatLiveBatteryReading,
  applyTelemetrySettingsToFields,
  getDefaultDeviceTelemetrySettings,
  saveDeviceTelemetrySettings,
  loadDeviceTelemetrySettings,
  FullDeviceTelemetrySnapshot,
} from './deviceTelemetryService';

test('detectDeviceIdentity classifies Android, Tablet Android, iPhone, iPad, Windows PC and Mac accurately', () => {
  const androidApp = detectDeviceIdentity({
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36',
    isStandalone: true,
  });
  assert.equal(androidApp.tipoDispositivo, 'Android');
  assert.equal(androidApp.dispositivo, 'Android · App Instalada');

  const androidApk = detectDeviceIdentity({
    userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-A546E) AppleWebKit/537.36 Mobile Chrome/120.0.0.0',
    hasAndroidBridge: true,
  });
  assert.equal(androidApk.tipoDispositivo, 'Android');
  assert.equal(androidApk.dispositivo, 'Android · App Móvil');

  const androidChrome = detectDeviceIdentity({
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/122.0.0.0 Mobile Safari/537.36',
    isStandalone: false,
  });
  assert.equal(androidChrome.tipoDispositivo, 'Android');
  assert.equal(androidChrome.dispositivo, 'Android · Chrome');

  const androidTablet = detectDeviceIdentity({
    userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-T870) AppleWebKit/537.36 Chrome/122.0.0.0 Safari/537.36',
    userAgentData: { platform: 'Android', mobile: false },
  });
  assert.equal(androidTablet.tipoDispositivo, 'Tablet Android');
  assert.equal(androidTablet.dispositivo, 'Tablet Android · Chrome');

  const iphoneSafari = detectDeviceIdentity({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
    isStandalone: false,
  });
  assert.equal(iphoneSafari.tipoDispositivo, 'iPhone');
  assert.equal(iphoneSafari.dispositivo, 'iPhone · Safari');

  const ipadDesktopUa = detectDeviceIdentity({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 5,
    isStandalone: false,
  });
  assert.equal(ipadDesktopUa.tipoDispositivo, 'iPad');
  assert.equal(ipadDesktopUa.dispositivo, 'iPad · Safari');

  const windowsDesktopApp = detectDeviceIdentity({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/123.0.0.0 Safari/537.36',
    userAgentData: { platform: 'Windows', mobile: false },
    isStandalone: true,
  });
  assert.equal(windowsDesktopApp.tipoDispositivo, 'Windows PC');
  assert.equal(windowsDesktopApp.dispositivo, 'Windows · App Escritorio');

  const macWeb = detectDeviceIdentity({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_3) AppleWebKit/605.1.15 Version/17.3 Safari/605.1.15',
    userAgentData: { platform: 'macOS', mobile: false },
    maxTouchPoints: 0,
  });
  assert.equal(macWeb.tipoDispositivo, 'Mac');
  assert.equal(macWeb.dispositivo, 'Mac · Safari');
});

test('readAndroidBridgeBattery prioritizes native APK bridge and handles 0..1 and 0..100 scales', () => {
  const pctSnap = readAndroidBridgeBattery({
    getBatteryLevel: () => 84,
    isBatteryCharging: () => true,
  });
  assert.ok(pctSnap);
  assert.equal(pctSnap.bateria, 84);
  assert.equal(pctSnap.cargando, true);
  assert.equal(pctSnap.source, 'ANDROID_BRIDGE');

  const fractionSnap = readAndroidBridgeBattery({
    getBatteryLevel: () => 0.42,
    isBatteryCharging: () => false,
  });
  assert.ok(fractionSnap);
  assert.equal(fractionSnap.bateria, 42);
  assert.equal(fractionSnap.cargando, false);

  assert.equal(readAndroidBridgeBattery(null), null);
});

test('classifyBatteryBadge applies exact color thresholds and never fabricates 0% for iOS null', () => {
  const high = classifyBatteryBadge(84, true, 'Android');
  assert.equal(high.tone, 'green');
  assert.equal(high.charging, true);
  assert.equal(high.isLowBattery, false);
  assert.equal(high.label, '84% · Cargando');

  const mid = classifyBatteryBadge(35, false, 'Android');
  assert.equal(mid.tone, 'yellow');
  assert.equal(mid.isLowBattery, false);
  assert.equal(mid.label, '35%');

  const low = classifyBatteryBadge(18, false, 'Windows PC');
  assert.equal(low.tone, 'red');
  assert.equal(low.isLowBattery, true);
  assert.match(low.label, /Batería baja/);

  const iosNull = classifyBatteryBadge(null, null, 'iPhone', 'iPhone · Safari');
  assert.equal(iosNull.tone, 'unavailable');
  assert.equal(iosNull.percent, null);
  assert.equal(iosNull.label, 'N/D (iOS)');

  assert.equal(
    formatLiveBatteryReading({ bateria: null, cargando: null, supported: false }, 'iPhone'),
    'No disponible en Safari iOS'
  );
  assert.equal(
    formatLiveBatteryReading({ bateria: 84, cargando: true, supported: true }, 'Android'),
    '84% · Cargando'
  );
});

test('device telemetry settings default to enabled, persist in storage, and filter payload fields', () => {
  const defaults = getDefaultDeviceTelemetrySettings();
  assert.equal(defaults.syncBatteryPercent, true);
  assert.equal(defaults.identifyDeviceType, true);

  const mem: Record<string, string> = {};
  const storage = {
    getItem: (k: string) => mem[k] ?? null,
    setItem: (k: string, v: string) => {
      mem[k] = v;
    },
  };

  saveDeviceTelemetrySettings({ syncBatteryPercent: false, identifyDeviceType: true }, storage);
  const loaded = loadDeviceTelemetrySettings(storage);
  assert.equal(loaded.syncBatteryPercent, false);
  assert.equal(loaded.identifyDeviceType, true);

  const snap: FullDeviceTelemetrySnapshot = {
    bateria: 77,
    cargando: true,
    batterySupported: true,
    batterySource: 'WEB_BATTERY_API',
    estadoBateriaOrigen: 'WEB_BATTERY_API',
    tipoDispositivo: 'Android',
    dispositivo: 'Android · App Instalada',
    isStandalone: true,
    tipoRed: 'DATOS_MOVILES',
    detalleRed: '4G',
    networkOnline: true,
    networkSource: 'NETWORK_INFO_API',
    deviceId: 'test-device-1',
  };

  const disabledBattery = applyTelemetrySettingsToFields(snap, {
    syncBatteryPercent: false,
    identifyDeviceType: true,
  });
  assert.equal(disabledBattery.bateria, null);
  assert.equal(disabledBattery.cargando, null);
  assert.equal(disabledBattery.tipoDispositivo, 'Android');
  assert.equal(disabledBattery.dispositivo, 'Android · App Instalada');

  const disabledDevice = applyTelemetrySettingsToFields(snap, {
    syncBatteryPercent: true,
    identifyDeviceType: false,
  });
  assert.equal(disabledDevice.bateria, 77);
  assert.equal(disabledDevice.cargando, true);
  assert.equal(disabledDevice.tipoDispositivo, null);
});
