import test from 'node:test';
import assert from 'node:assert/strict';
import { nativeNotificationTime } from '../lib/session.js';

test('notification wall time matches Vietnam time without changing the UTC instant', () => {
  const event = nativeNotificationTime('2026-12-12T03:57:00.000Z');
  assert.equal(event.timestamp, '2026-12-12T10:57:00');
  assert.equal(event.timestamp_utc, '2026-12-12T03:57:00.000Z');
  assert.equal(event.date, '12/12/2026');
  assert.equal(event.time, '10:57');
  assert.equal(event.time_zone, 'Asia/Ho_Chi_Minh');
});
test('Vietnam notification date rolls over at midnight and accepts explicit offsets', () => {
  const event = nativeNotificationTime('2026-12-12T17:01:00Z');
  assert.equal(event.timestamp, '2026-12-13T00:01:00');
  assert.equal(event.date, '13/12/2026');
  assert.equal(nativeNotificationTime('2026-12-13T00:01:00+07:00').timestamp, event.timestamp);
});
test('missing or invalid legacy dates never turn into a fabricated notification date', () => {
  for (const value of [null, undefined, '', 'invalid']) {
    assert.equal(nativeNotificationTime(value).timestamp, null);
    assert.equal(nativeNotificationTime(value).date, null);
  }
});
