import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldReconnect } from '../sandbox-bot/reconnect.js';

test('reconnect saat koneksi terputus bukan karena logout', () => {
  assert.equal(shouldReconnect(408, 401), true);
});

test('tidak reconnect saat akun logout', () => {
  assert.equal(shouldReconnect(401, 401), false);
});
