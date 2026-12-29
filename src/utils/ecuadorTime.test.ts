import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ECUADOR_UTC_OFFSET,
  formatEcuadorLocalIso,
  getEcuadorTodayDateString,
  parseTimestampAsEcuadorMs,
  normalizeToEcuadorLocalIso,
  formatEcuadorTimeHHMM,
  formatEcuadorTimeHHMMSS,
  formatShortDeviceKind,
} from './ecuadorTime';

test('formatEcuadorLocalIso converts UTC instant to exact America/Guayaquil YYYY-MM-DDTHH:mm:ss-05:00', () => {
  // 2026-12-18T15:30:45Z UTC == 2026-12-18T10:30:45-05:00 in Ecuador
  const utcDate = new Date('2026-12-18T15:30:45.000Z');
  const formatted = formatEcuadorLocalIso(utcDate);
  assert.equal(formatted, `2026-12-18T10:30:45${ECUADOR_UTC_OFFSET}`);
  assert.ok(!formatted.endsWith('Z'));
});

test('getEcuadorTodayDateString keeps Ecuador calendar date even after 19:00 EC (00:00 UTC next day)', () => {
  // 2026-12-19T02:15:00Z UTC == 2026-12-18 21:15 Ecuador
  const lateNightEcuador = new Date('2026-12-19T02:15:00.000Z');
  assert.equal(getEcuadorTodayDateString(lateNightEcuador), '2026-12-18');
  assert.equal(formatEcuadorTimeHHMM(lateNightEcuador), '21:15');
  assert.equal(formatEcuadorTimeHHMMSS(lateNightEcuador), '21:15:00');
});

test('parseTimestampAsEcuadorMs interprets naive SQL Server datetime strings as Ecuador UTC-5 without +5h shift', () => {
  // Naive datetime from SQL Server in Ecuador time: 2026-12-18T10:30:00 (no Z, no offset)
  const naiveMs = parseTimestampAsEcuadorMs('2026-12-18T10:30:00');
  const explicitMs = Date.parse('2026-12-18T10:30:00-05:00');
  assert.equal(naiveMs, explicitMs);

  // Space-separated SQL Server datetime2 with 7 fractional digits
  const sqlMs = parseTimestampAsEcuadorMs('2026-12-18 10:30:00.1234567');
  assert.equal(sqlMs, Date.parse('2026-12-18T10:30:00.123-05:00'));

  // Normalizing back preserves exact Ecuador hour without +5h drift
  assert.equal(normalizeToEcuadorLocalIso('2026-12-18T10:30:00'), '2026-12-18T10:30:00-05:00');
});

test('formatShortDeviceKind maps iPhone, Android, Windows, Mac and Web labels cleanly', () => {
  assert.equal(formatShortDeviceKind('iOS', 'iOS Safari / PWA'), 'iPhone');
  assert.equal(formatShortDeviceKind('Android', 'Android Móvil'), 'Android');
  assert.equal(formatShortDeviceKind('Desktop', 'Windows Desktop'), 'Windows');
  assert.equal(formatShortDeviceKind(null, 'macOS Desktop'), 'Mac');
  assert.equal(formatShortDeviceKind(null, 'Navegador Web'), 'Web');
});
