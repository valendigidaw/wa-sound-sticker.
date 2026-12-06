import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setupBotSocket } from '../sandbox-bot/bot-setup.js';

test('receiver gagal dipasang dan semua listener dibersihkan', async () => {
  const ev = new EventEmitter();
  const expectedError = new Error('Receiver setup failed');

  await assert.rejects(
    setupBotSocket({
      sock: { ev },
      saveCreds: () => {},
      resolveClosed: () => {},
      onMessage: () => {},
      attachReceiver: async () => {
        throw expectedError;
      },
      onSoundSticker: () => {},
    }),
    expectedError,
  );

  assert.equal(ev.listenerCount('creds.update'), 0);
  assert.equal(ev.listenerCount('connection.update'), 0);
  assert.equal(ev.listenerCount('messages.upsert'), 0);
});

import { runBotLifecycle } from '../sandbox-bot/lifecycle.js';

test('setup gagal dan lifecycle berhenti tanpa reconnect', async () => {
  let connections = 0;
  let delays = 0;

  await assert.rejects(
    runBotLifecycle({
      connect: async () => {
        connections++;
        return {};
      },
      loggedOutCode: 401,
      setup: async () => {
        throw new Error('Receiver setup failed');
      },
      waitForClose: async () => 408,
      delay: async () => {
        delays++;
      },
    }),
    /Receiver setup failed/,
  );

  assert.equal(connections, 1);
  assert.equal(delays, 0);
});
