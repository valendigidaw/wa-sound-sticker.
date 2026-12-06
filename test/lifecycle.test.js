import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { runBotLifecycle } from '../sandbox-bot/lifecycle.js';

test('reconnect setelah koneksi terputus dan membersihkan listener', async () => {
  let connections = 0;
  let delays = 0;
  let cleanups = 0;

  const result = await runBotLifecycle({
    connect: async () => ({
      id: ++connections,
      ev: new EventEmitter(),
    }),
    loggedOutCode: 401,
    setup: async (socket) => {
      socket.ev.on('test', () => {});
      return () => {
        socket.ev.removeAllListeners();
        cleanups++;
      };
    },
    waitForClose: async (socket) =>
      socket.id === 1 ? 408 : 401,
    delay: async () => { delays++; },
  });

  assert.equal(result.attempts, 2);
  assert.equal(connections, 2);
  assert.equal(delays, 1);
  assert.equal(cleanups, 2);
  assert.equal(result.stopped, true);
});

test('berhenti saat logout tanpa reconnect', async () => {
  let connections = 0;
  let delays = 0;
  let cleanups = 0;

  const result = await runBotLifecycle({
    connect: async () => ({
      id: ++connections,
      ev: new EventEmitter(),
    }),
    loggedOutCode: 401,
    setup: async () => () => { cleanups++; },
    waitForClose: async () => 401,
    delay: async () => { delays++; },
  });

  assert.equal(result.attempts, 1);
  assert.equal(connections, 1);
  assert.equal(delays, 0);
  assert.equal(cleanups, 1);
  assert.equal(result.stopped, true);
});
