import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  validateOfficialApkUrl,
  sanitizeOfficialApkUrlForStorage,
  getPwaInstallUiMode,
} from './pwaInstallService';
import {
  getDefaultSysConfig,
  loadSysConfig,
  saveSysConfig,
  SYS_CONFIG_STORAGE_KEY,
} from './latinaApiEngine';

test('validateOfficialApkUrl rejects empty, legacy fake APK paths, and unsafe protocols', () => {
  assert.equal(validateOfficialApkUrl('').isConfigured, false);
  assert.equal(validateOfficialApkUrl('   ').isConfigured, false);
  assert.equal(validateOfficialApkUrl(null).isConfigured, false);

  const legacy = validateOfficialApkUrl('/descargas/GEOLATINA_IndustrialLatina.apk');
  assert.equal(legacy.isConfigured, false);
  assert.equal(legacy.reason, 'legacy_placeholder');

  const blobRes = validateOfficialApkUrl('blob:https://geolatina.app/fake-apk');
  assert.equal(blobRes.isConfigured, false);
  assert.equal(blobRes.reason, 'invalid_protocol');

  const dataRes = validateOfficialApkUrl('data:application/vnd.android.package-archive;base64,abc');
  assert.equal(dataRes.isConfigured, false);
  assert.equal(dataRes.reason, 'invalid_protocol');

  const invalid = validateOfficialApkUrl('not-a-valid-url');
  assert.equal(invalid.isConfigured, false);
  assert.equal(invalid.reason, 'invalid_url');
});

test('validateOfficialApkUrl accepts valid corporate HTTPS and HTTP APK URLs', () => {
  const httpsApk = validateOfficialApkUrl(
    'https://servidor.industriallatina.com/descargas/GEOLATINA_v1.apk'
  );
  assert.equal(httpsApk.isConfigured, true);
  assert.equal(
    httpsApk.validUrl,
    'https://servidor.industriallatina.com/descargas/GEOLATINA_v1.apk'
  );
  assert.equal(httpsApk.fileName, 'GEOLATINA_v1.apk');

  const httpApk = validateOfficialApkUrl(
    'http://181.78.203.134:7070/descargas/geolatina_signed.apk'
  );
  assert.equal(httpApk.isConfigured, true);
  assert.equal(httpApk.fileName, 'geolatina_signed.apk');
});

test('sanitizeOfficialApkUrlForStorage strips fake local APK placeholder', () => {
  assert.equal(sanitizeOfficialApkUrlForStorage('/descargas/GEOLATINA_IndustrialLatina.apk'), '');
  assert.equal(sanitizeOfficialApkUrlForStorage('blob:http://localhost/123'), '');
  assert.equal(
    sanitizeOfficialApkUrlForStorage(' https://cdn.industriallatina.com/GEOLATINA_v3.apk '),
    'https://cdn.industriallatina.com/GEOLATINA_v3.apk'
  );
});

test('getPwaInstallUiMode resolves standalone, native prompt, iOS, and Chrome fallback cleanly', () => {
  assert.equal(
    getPwaInstallUiMode({ isInstalled: true, hasDeferredPrompt: true, isIOS: false }),
    'ALREADY_INSTALLED'
  );
  assert.equal(
    getPwaInstallUiMode({ isInstalled: false, hasDeferredPrompt: true, isIOS: false }),
    'NATIVE_PROMPT_READY'
  );
  assert.equal(
    getPwaInstallUiMode({ isInstalled: false, hasDeferredPrompt: false, isIOS: true }),
    'IOS_SAFARI_GUIDE'
  );
  assert.equal(
    getPwaInstallUiMode({ isInstalled: false, hasDeferredPrompt: false, isIOS: false }),
    'CHROME_MANUAL_GUIDE'
  );
});

test('LatinaSysConfig defaults officialApkUrl to empty and auto-migrates legacy fake local APK path', () => {
  const defaults = getDefaultSysConfig();
  assert.equal(defaults.officialApkUrl, '');
  assert.equal(defaults.apkDownloadUrl, '');

  const store: Record<string, string> = {
    [SYS_CONFIG_STORAGE_KEY]: JSON.stringify({
      apkDownloadUrl: '/descargas/GEOLATINA_IndustrialLatina.apk',
    }),
  };
  const mockStorage = {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
  };

  const migrated = loadSysConfig(mockStorage);
  assert.equal(migrated.officialApkUrl, '');
  assert.equal(migrated.apkDownloadUrl, '');

  const updated = saveSysConfig(
    {
      ...migrated,
      officialApkUrl: 'https://servidor.industriallatina.com/descargas/GEOLATINA_v1.apk',
    },
    mockStorage
  );
  assert.equal(
    updated.officialApkUrl,
    'https://servidor.industriallatina.com/descargas/GEOLATINA_v1.apk'
  );

  const reloaded = loadSysConfig(mockStorage);
  assert.equal(
    reloaded.officialApkUrl,
    'https://servidor.industriallatina.com/descargas/GEOLATINA_v1.apk'
  );
});

test('PWA static assets exist, fake APK is deleted, and manifest.json meets Android installability spec', () => {
  const rootDir = process.cwd();
  assert.equal(
    fs.existsSync(path.join(rootDir, 'public/descargas/GEOLATINA_IndustrialLatina.apk')),
    false,
    'Fake APK file must be deleted'
  );

  assert.equal(fs.existsSync(path.join(rootDir, 'public/sw.js')), true);
  assert.equal(fs.existsSync(path.join(rootDir, 'public/pwa-192x192.png')), true);
  assert.equal(fs.existsSync(path.join(rootDir, 'public/pwa-512x512.png')), true);
  assert.equal(fs.existsSync(path.join(rootDir, 'public/apple-touch-icon.png')), true);

  const manifestRaw = fs.readFileSync(path.join(rootDir, 'public/manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw);

  assert.equal(manifest.name, 'GEO LATINA — Industrial Latina');
  assert.equal(manifest.short_name, 'GEO LATINA');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.orientation, 'portrait');
  assert.equal(manifest.background_color, '#F8FAFC');
  assert.equal(manifest.theme_color, '#0F172A');

  const icon192 = manifest.icons.find((i: any) => i.sizes === '192x192' && i.purpose === 'any');
  const icon512 = manifest.icons.find((i: any) => i.sizes === '512x512' && i.purpose === 'any');
  const iconMaskable = manifest.icons.find((i: any) => i.sizes === '512x512' && i.purpose === 'maskable');
  assert.ok(icon192, 'Must declare 192x192 PNG icon with purpose any');
  assert.ok(icon512, 'Must declare 512x512 PNG icon with purpose any');
  assert.ok(iconMaskable, 'Must declare separate 512x512 maskable PNG icon');
  assert.equal(icon192.type, 'image/png');
  assert.equal(icon512.type, 'image/png');
  assert.equal(iconMaskable.type, 'image/png');
});
