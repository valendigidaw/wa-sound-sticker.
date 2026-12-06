import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { proto } from '@whiskeysockets/baileys';
import { downloadSoundSticker, sendSoundSticker } from '../src/sender.js';
import { extractSoundStickerInfo, scanWireFields } from '../src/wire.js';

test('sendSoundSticker works end-to-end with stock Baileys upload + relayMessage while preserving mediatype=sticker', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wass-sender-test-'));
  try {
    const pngPath = path.join(dir, 'icon.png');
    await sharp({
      create: { width: 256, height: 256, channels: 4, background: { r: 245, g: 158, b: 11, alpha: 1 } },
    }).png().toFile(pngPath);

    const wavPath = path.join(dir, 'clip.wav');
    execFileSync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'sine=frequency=600:duration=1.2',
      '-ar', '48000', '-ac', '1', wavPath,
    ], { stdio: 'pipe' });

    const uploadedTypes = [];
    const relayed = [];

    const mockSock = {
      authState: { creds: { me: { id: '6281111111111:1@s.whatsapp.net' } } },
      user: { id: '6281111111111:1@s.whatsapp.net' },
      async waUploadToServer(_encFilePath, { mediaType }) {
        uploadedTypes.push(mediaType);
        return {
          mediaUrl: `https://mmg.whatsapp.net/v/${mediaType}/item`,
          directPath: `/v/${mediaType}/item`,
        };
      },
      async relayMessage(jid, message, opts) {
        // Simulate stock Baileys getMediaType check before encoding
        assert.ok(message.stickerMessage, 'relayMessage must see stickerMessage so stock Baileys sets mediatype="sticker"');
        const wireBytes = proto.Message.encode(message).finish();
        relayed.push({ jid, message, opts, wireBytes });
      },
    };

    const result = await sendSoundSticker(mockSock, '6287860811076@s.whatsapp.net', {
      filePath: pngPath,
      audioPath: wavPath,
      packName: 'Jimmy Stickers',
      publisher: '@jimnn.as',
      emojis: ['🔊'],
    });

    assert.equal(result.hasAudio, true);
    assert.equal(result.isAnimated, true);
    assert.deepEqual(uploadedTypes, ['audio', 'sticker']);
    assert.equal(relayed.length, 1);

    // Check actual emitted protobuf wire bytes
    const topFields = scanWireFields(relayed[0].wireBytes);
    assert.equal(topFields.some(f => f.fieldNum === 26), false);
    assert.ok(topFields.some(f => f.fieldNum === 134));
    const decoded = proto.Message.decode(relayed[0].wireBytes);
    const info = extractSoundStickerInfo(decoded);
    assert.equal(info.hasAudio, true);
    assert.equal(info.emojis, '🔊');
    assert.equal(info.audioMimetype, 'audio/ogg; codecs=opus');
    assert.equal(info.audioSeconds, 1);

    // Baileys downloadMediaMessage does not accept directPath alone.
    const directPathOnlyInfo = extractSoundStickerInfo({
      stickerMessage: {
        audioMessage: { directPath: '/v/audio-only' },
      },
    });
    assert.equal(directPathOnlyInfo.hasAudio, false);
          // Test downloading sticker and audio separately
      const downloadCalls = [];
      const stickerBufferExpected = Buffer.from('sticker-test');
      const audioBufferExpected = Buffer.from('audio-test');

      const downloaded = await downloadSoundSticker(
        {
          key: { remoteJid: '6287860811076@s.whatsapp.net', id: 'TEST123' },
          message: decoded,
        },
        {
          baileys: {
            proto,
            async downloadMediaMessage(message) {
              downloadCalls.push(message.message);

              if (message.message.stickerMessage) {
                return stickerBufferExpected;
              }

              if (message.message.audioMessage) {
                return audioBufferExpected;
              }

              throw new Error('Unexpected media type');
            },
          },
        },
      );

      assert.equal(downloadCalls.length, 2);
      assert.ok(downloadCalls[0].stickerMessage);
      assert.ok(downloadCalls[1].audioMessage);
      assert.deepEqual(downloaded.stickerBuffer, stickerBufferExpected);
      assert.deepEqual(downloaded.audioBuffer, audioBufferExpected);
      assert.equal(downloaded.emojis, '🔊');
      assert.equal(downloaded.audioMimetype, 'audio/ogg; codecs=opus');
      // Test sticker without audio
      const stickerOnlyCalls = [];

      const stickerOnly = await downloadSoundSticker(
        {
          key: { remoteJid: '6287860811076@s.whatsapp.net', id: 'TEST456' },
          message: {
            stickerMessage: {
              ...decoded.stickerMessage,
              audioMessage: undefined,
            },
          },
        },
        {
          baileys: {
            proto,
            async downloadMediaMessage(message) {
              stickerOnlyCalls.push(message.message);
              return stickerBufferExpected;
            },
          },
        },
      );

      assert.equal(stickerOnlyCalls.length, 1);
      assert.ok(stickerOnlyCalls[0].stickerMessage);
      assert.equal(stickerOnly.audioBuffer, null);
      assert.deepEqual(stickerOnly.stickerBuffer, stickerBufferExpected);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test('sendSoundSticker stops when audio upload fails', async () => {
  let relayCalls = 0;

  const mockSock = {
    authState: { creds: { me: { id: '6281111111111@s.whatsapp.net' } } },
    async waUploadToServer() {
      throw new Error('audio upload failed');
    },
    async relayMessage() {
      relayCalls++;
    },
  };

  await assert.rejects(
    sendSoundSticker(mockSock, '6287860811076@s.whatsapp.net', {
      webpBuffer: Buffer.from('fake-webp'),
      audioBuffer: Buffer.from('fake-audio'),
      audioMimetype: 'audio/ogg; codecs=opus',
    }),
    /audio upload failed/,
  );

  assert.equal(relayCalls, 0);
});
test('sendSoundSticker cleans pending attachment when relayMessage fails', async () => {
  let relayCalls = 0;
  let relayedMessage = null;
  let hadPendingField = false;

  const mockSock = {
    authState: { creds: { me: { id: '6281111111111@s.whatsapp.net' } } },
    async waUploadToServer() {
      return {
        mediaUrl: 'https://mmg.whatsapp.net/v/sticker/item',
        directPath: '/v/sticker/item',
      };
    },
    async relayMessage(_jid, message) {
      relayCalls++;
      relayedMessage = message;
      hadPendingField = scanWireFields(
  proto.Message.encode(message).finish(),
).some(field => field.fieldNum === 134);
      throw new Error('relay failed');
    },
  };

  await assert.rejects(
    sendSoundSticker(mockSock, '6287860811076@s.whatsapp.net', {
      webpBuffer: Buffer.from('fake-webp'),
      audioBuffer: Buffer.from('fake-audio'),
      audioMimetype: 'audio/ogg; codecs=opus',
      isAnimated: false,
    }),
    /relay failed/,
  );

  assert.equal(relayCalls, 1);
  assert.equal(hadPendingField, true);
  assert.ok(relayedMessage?.stickerMessage);

  const wireBytes = proto.Message.encode(relayedMessage).finish();
  const fields = scanWireFields(wireBytes);

  assert.equal(
    fields.some(field => field.fieldNum === 134),
    false,
    'pending audio attachment should be cleaned after relay failure',
  );
});
