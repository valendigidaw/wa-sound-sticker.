import {
  extractSoundStickerInfo,
  installSoundStickerCodec,
} from './wire.js';
import { downloadSoundSticker } from './sender.js';

export async function attachSoundStickerReceiver(sock, options = {}) {
  if (!sock?.ev || typeof sock.ev.on !== 'function') {
    throw new Error('A connected Baileys socket with ev.on is required');
  }
  if (typeof options.onSoundSticker !== 'function') {
    throw new Error('options.onSoundSticker callback is required');
  }

  const baileys = options.baileys || await import('@whiskeysockets/baileys');
  installSoundStickerCodec(baileys.proto);

  const acceptedTypes = new Set(options.upsertTypes || ['notify']);
  let attached = true;

  const handleUpsert = async ({ messages = [], type } = {}) => {
    if (!attached || !acceptedTypes.has(type)) return;

    for (const msg of messages) {
      if (!attached || !msg?.key || msg.key.fromMe) continue;
      if (msg.key.remoteJid === 'status@broadcast') continue;

      const info = extractSoundStickerInfo(msg);
      if (!info?.hasAudio) continue;

      try {
        const sticker = await downloadSoundSticker(
          msg,
          {
            baileys,
            downloadOptions: options.downloadOptions || {},
          },
          options.ctx,
        );

        if (!attached) return;

        await options.onSoundSticker({
          ...sticker,
          message: msg,
          chatJid: msg.key.remoteJid,
          participant: msg.key.participant || null,
        });
      } catch (error) {
        if (!attached) return;

        if (typeof options.onError === 'function') {
          await options.onError(error, msg);
        } else {
          console.error('[wa-sound-sticker] Failed to receive sound sticker:', error);
        }
      }
    }
  };

  sock.ev.on('messages.upsert', handleUpsert);

  return () => {
    if (!attached) return;
    attached = false;

    if (typeof sock.ev.off === 'function') {
      sock.ev.off('messages.upsert', handleUpsert);
    } else if (typeof sock.ev.removeListener === 'function') {
      sock.ev.removeListener('messages.upsert', handleUpsert);
    }
  };
}
