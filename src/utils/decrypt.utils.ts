import { decodeEncryptionKey, env } from '../config/env';
import type { SongAudio } from '../types/core/song.model';
import type { Provider } from '../validators/common.validators';
import { AppError } from './error.utils';
import { upgradeToHttps } from './url.utils';
import crypto from 'node:crypto';

// ! Keys are eagerly validated at import/build time in `src/config/env.ts`.
const GAANA_KEY = decodeEncryptionKey(env.GAANA_DECRYPTION_KEY, 16);
const SAAVN_KEY = decodeEncryptionKey(env.SAAVN_DECRYPTION_KEY, 8);
// * 3DES-ECB with three identical 8-byte keys is mathematically equivalent to single DES-ECB
// * while remaining natively supported in OpenSSL 3.0+ without legacy crypto flags.
const SAAVN_3DES_KEY = Buffer.concat([SAAVN_KEY, SAAVN_KEY, SAAVN_KEY]);

type AudioQuality = readonly [string, string, string, string];

const GAANA_QUALITIES: AudioQuality = ['16.mp4', '64.mp4', '128.mp4', '320.mp4'];
const SAAVN_QUALITIES: AudioQuality = ['_12', '_96', '_160', '_320'];

const buildAudioUrls = (baseUrl: string, pattern: string | RegExp, qualities: AudioQuality): SongAudio => ({
    very_low: baseUrl.replace(pattern, qualities[0]),
    low: baseUrl.replace(pattern, qualities[1]),
    medium: baseUrl.replace(pattern, qualities[2]),
    high: baseUrl.replace(pattern, qualities[3]),
});

const GAANA_BITRATE_PATTERN = /(?:16|64|128|320|f)\.mp4/;

const decryptGaana = (encrypted: string): SongAudio => {
    const trimmed = encrypted.trim();
    const ivPosition = Number(trimmed[0]);
    if (Number.isNaN(ivPosition)) {
        throw new AppError('[Gaana] Invalid IV position in encrypted string', 400);
    }

    try {
        const iv = Buffer.from(trimmed.slice(ivPosition, ivPosition + 16), 'utf8');
        const cipherText = Buffer.from(trimmed.slice(ivPosition + 16), 'base64');

        const decipher = crypto.createDecipheriv('aes-128-cbc', GAANA_KEY, iv);
        const baseUrl = (decipher.update(cipherText, undefined, 'utf8') + decipher.final('utf8'))
            .replace(/\0+$/, '')
            .trim();

        return buildAudioUrls(baseUrl, GAANA_BITRATE_PATTERN, GAANA_QUALITIES);
    } catch {
        throw new AppError('[Gaana] Failed to decrypt audio URL', 500);
    }
};

const decryptSaavn = (encrypted: string): SongAudio => {
    try {
        const decipher = crypto.createDecipheriv('des-ede3-ecb', SAAVN_3DES_KEY, null);
        const cipherText = Buffer.from(encrypted, 'base64');
        const baseUrl = decipher.update(cipherText, undefined, 'utf8') + decipher.final('utf8');

        return buildAudioUrls(upgradeToHttps(baseUrl), '_96', SAAVN_QUALITIES);
    } catch {
        throw new AppError('[Saavn] Failed to decrypt audio URL', 500);
    }
};

/**
 * Decodes a Gaana or Saavn audio payload using the configured provider key.
 * @param provider - Provider that supplied the encrypted payload.
 * @param encrypted - Encrypted audio URL from the provider response.
 * @returns Audio URLs indexed by stream quality.
 * @throws {AppError} With status 400 for missing input, an unsupported provider, or an invalid Gaana IV position.
 * @throws {AppError} With status 500 if decryption fails.
 *
 * @example
 * const audio = decryptAudio('saavn', encryptedMediaUrl);
 */
export const decryptAudio = (provider: Provider, encrypted?: string): SongAudio => {
    if (!encrypted) {
        throw new AppError(`[${provider}] Encrypted string is required`, 400);
    }

    switch (provider) {
        case 'gaana':
            return decryptGaana(encrypted);
        case 'saavn':
            return decryptSaavn(encrypted);
        default:
            throw new AppError(`Unsupported provider: ${provider}`, 400);
    }
};
