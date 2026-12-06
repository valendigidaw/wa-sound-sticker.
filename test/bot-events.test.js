import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { attachBotEvents } from '../sandbox-bot/bot-events.js';

test('listener menerima event dan meneruskan callback', async () => {
  const ev = new EventEmitter();
  const calls = { creds: 0, messages: 0, closed: null };

  const cleanup = attachBotEvents({
    sock: { ev },
    saveCreds: () => { calls.creds++; },
    resolveClosed: (code) => { calls.closed = code; },
    onMessage: async () => { calls.messages++; },
  });

  ev.emit('creds.update');
  ev.emit('connection.update', {
    connection: 'close',
    lastDisconnect: { error: { output: { statusCode: 408 } } },
  });
  ev.emit('messages.upsert', { messages: [], type: 'notify' });

  await new Promise(resolve => setImmediate(resolve));

  assert.equal(calls.creds, 1);
  assert.equal(calls.closed, 408);
  assert.equal(calls.messages, 1);

  cleanup();
});

test('cleanup menghapus semua listener bot', () => {
  const ev = new EventEmitter();

  const cleanup = attachBotEvents({
    sock: { ev },
    saveCreds: () => {},
    resolveClosed: () => {},
    onMessage: () => {},
  });

  assert.equal(ev.listenerCount('creds.update'), 1);
  assert.equal(ev.listenerCount('connection.update'), 1);
  assert.equal(ev.listenerCount('messages.upsert'), 1);

  cleanup();

  assert.equal(ev.listenerCount('creds.update'), 0);
  assert.equal(ev.listenerCount('connection.update'), 0);
  assert.equal(ev.listenerCount('messages.upsert'), 0);
});
