import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccessWindowsDesktopDownload,
  generateWindowsAppLauncherBat,
  validateWindowsInstallerUrl,
} from './windowsDesktopInstallerEngine';

test('canAccessWindowsDesktopDownload strictly restricts access to real XBRIONES Super Admin', () => {
  assert.equal(canAccessWindowsDesktopDownload({ usuario: 'XBRIONES' }, false), true);
  assert.equal(canAccessWindowsDesktopDownload({ usuario: ' xbriones ' }, false), true);
  // Hidden when impersonating another role
  assert.equal(canAccessWindowsDesktopDownload({ usuario: 'XBRIONES' }, true), false);
  // Hidden for any other user
  assert.equal(canAccessWindowsDesktopDownload({ usuario: 'ADMIN' }, false), false);
  assert.equal(canAccessWindowsDesktopDownload({ usuario: 'jefe01' }, false), false);
  assert.equal(canAccessWindowsDesktopDownload(null, false), false);
});

test('validateWindowsInstallerUrl accepts valid http(s) URLs and rejects unsafe schemes', () => {
  const valid = validateWindowsInstallerUrl('https://erp.industriallatina.com/apps/GEOLATINA_v2.exe');
  assert.equal(valid.isConfigured, true);
  assert.equal(valid.fileName, 'GEOLATINA_v2.exe');

  assert.equal(validateWindowsInstallerUrl('javascript:alert(1)').isConfigured, false);
  assert.equal(validateWindowsInstallerUrl('data:text/plain,evil').isConfigured, false);
  assert.equal(validateWindowsInstallerUrl('file:///C:/setup.exe').isConfigured, false);
  assert.equal(validateWindowsInstallerUrl('').isConfigured, false);
});

test('generateWindowsAppLauncherBat produces clean Windows --app launcher and strips unsafe injection chars', () => {
  const res = generateWindowsAppLauncherBat('https://geolatina.industriallatina.com/dashboard?x=1&calc.exe');
  assert.equal(res.ok, true);
  assert.equal(res.safeOrigin, 'https://geolatina.industriallatina.com');
  assert.equal(res.content.includes('--app="%GEOLATINA_URL%"'), true);
  assert.equal(res.content.includes('calc.exe'), false);
});
