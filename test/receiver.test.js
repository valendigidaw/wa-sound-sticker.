import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { proto } from '@whiskeysockets/baileys';
import { attachSoundStickerReceiver } from '../src/receiver.js';

function makeMessage(overrides = {}) {
  return {
    key: {
      remoteJid: '123456789@s.whatsapp.net',
      id: 'test-message',
      fromMe: false,
      ...overrides.key,
    },
    message: {
      stickerMessage: {
        url: 'https://example.test/sticker',
        audioMessage: {
          url: 'https://example.test/audio',
          mimetype: 'audio/ogg; codecs=opus',
          seconds: 1,
        },
      },
      ...overrides.message,
    },
  };
}

function makeSocket() {
  return { ev: new EventEmitter() };
}

function makeBaileys(download = async () => Buffer.from('media')) {
  return {
    proto,
    downloadMediaMessage: download,
  };
}

async function emitUpsert(sock, payload) {
  const listeners = sock.ev.listeners('messages.upsert');
  await Promise.all(listeners.map(listener => listener(payload)));
}

test('receiver downloads sound sticker and calls callback', async () => {
  const sock = makeSocket();
  const received = [];
  const downloads = [];

  const baileys = makeBaileys(async message => {
    downloads.push(message);
    return Buffer.from(`media-${downloads.length}`);
  });

  const cleanup = await attachSoundStickerReceiver(sock, {
    baileys,
    onSoundSticker: async sticker => received.push(sticker),
  });

  await emitUpsert(sock, {
    type: 'notify',
    messages: [makeMessage()],
  });

  assert.equal(received.length, 1);
  assert.equal(downloads.length, 2);
  assert.equal(received[0].chatJid, '123456789@s.whatsapp.net');
  assert.equal(received[0].message.key.id, 'test-message');
  assert.ok(Buffer.isBuffer(received[0].stickerBuffer));
  assert.ok(Buffer.isBuffer(received[0].audioBuffer));

  cleanup();
});

test('receiver ignores ordinary, self, status, and non-notify messages', async () => {
  const sock = makeSocket();
  const received = [];

  const cleanup = await attachSoundStickerReceiver(sock, {
    baileys: makeBaileys(),
    onSoundSticker: async sticker => received.push(sticker),
  });

  await emitUpsert(sock, {
    type: 'append',
    messages: [makeMessage()],
  });

  await emitUpsert(sock, {
    type: 'notify',
    messages: [
      makeMessage({ key: { fromMe: true } }),
      makeMessage({ key: { remoteJid: 'status@broadcast' } }),
      {
        key: { remoteJid: '123456789@s.whatsapp.net', fromMe: false },
        message: { conversation: 'pesan biasa' },
      },
    ],
  });

  assert.equal(received.length, 0);
  cleanup();
});

test('receiver reports download errors and cleanup removes listener', async () => {
  const sock = makeSocket();
  const expectedError = new Error('mock download failed');
  const errors = [];

  const cleanup = await attachSoundStickerReceiver(sock, {
    baileys: makeBaileys(async () => {
      throw expectedError;
    }),
    onSoundSticker: async () => {
      assert.fail('callback should not run after download failure');
    },
    onError: async error => errors.push(error),
  });

  assert.equal(sock.ev.listenerCount('messages.upsert'), 1);

  await emitUpsert(sock, {
    type: 'notify',
    messages: [makeMessage()],
  });

  assert.equal(errors.length, 1);
  assert.equal(errors[0], expectedError);

  cleanup();
  assert.equal(sock.ev.listenerCount('messages.upsert'), 0);
});

