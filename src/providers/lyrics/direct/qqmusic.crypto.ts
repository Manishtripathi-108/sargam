import { env } from '../../../config/env';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

/* ---------------------------- Cryptographic Utils ------------------------- */

function pickHexChars(hex: string, indexes: readonly number[]): string {
    let out = '';
    for (const idx of indexes) {
        if (idx >= 0 && idx < hex.length) out += hex[idx];
    }
    return out;
}

function escapeXmlAttr(value: string): string {
    return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Generates QQ Music's `zzc...` request signature for `musicu.fcg` RPC payloads.
 */
export function signQQPayload(
    payload: string,
    overrides?: {
        xorBytes?: Buffer | Uint8Array;
        part1Indexes?: readonly number[];
        part2Indexes?: readonly number[];
    }
): string {
    const xorBytes = overrides?.xorBytes ?? env.QQ_SIGN_XOR_BYTES;
    const part1Indexes = overrides?.part1Indexes ?? env.QQ_SIGN_PART1_INDEXES;
    const part2Indexes = overrides?.part2Indexes ?? env.QQ_SIGN_PART2_INDEXES;

    if (!xorBytes || !part1Indexes || !part2Indexes) {
        throw new Error('[QQMusic] Missing QQ_SIGN_* cryptographic configuration');
    }

    const hashHex = crypto.createHash('sha1').update(payload, 'utf8').digest('hex').toUpperCase();
    const part1 = pickHexChars(hashHex, part1Indexes);
    const part2 = pickHexChars(hashHex, part2Indexes);

    const scrambled = Buffer.allocUnsafe(xorBytes.length);
    for (let i = 0; i < xorBytes.length; i++) {
        const pair = Number.parseInt(hashHex.slice(i * 2, i * 2 + 2), 16) || 0;
        scrambled[i] = xorBytes[i] ^ pair;
    }

    const b64 = scrambled.toString('base64').replace(/[+/=]/g, '');
    return `zzc${part1}${b64}${part2}`.toLowerCase();
}

/**
 * Decrypts QQ Music hex-encoded TripleDES + zlib QRC lyrics into raw UTF-8 XML/LRC.
 */
export function decryptQrc(hexString: string, customKey?: Buffer | Uint8Array): string | null {
    if (!hexString || hexString.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hexString)) {
        return null;
    }

    try {
        const key = customKey ?? env.QQ_3DES_KEY;
        if (!key || key.length !== 24) {
            return null;
        }

        const cipherBytes = Buffer.from(hexString, 'hex');
        if (cipherBytes.length < 8 || cipherBytes.length % 8 !== 0) {
            return null;
        }

        const decipher = crypto.createDecipheriv('des-ede3-ecb', key, null);
        decipher.setAutoPadding(false);
        const plainBytes = Buffer.concat([decipher.update(cipherBytes), decipher.final()]);

        try {
            const inflated = zlib.inflateSync(plainBytes);
            if (inflated.length > 0) return inflated.toString('utf8');
        } catch {
            const inflatedRaw = zlib.inflateRawSync(plainBytes);
            if (inflatedRaw.length > 0) return inflatedRaw.toString('utf8');
        }

        return null;
    } catch {
        return null;
    }
}

/**
 * Normalizes raw QQ Music `qrc`/`lyric` strings (either bracketed LRC, raw XML, or hex ciphertext)
 * into consistent `<QrcInfos>` XML or standard LRC content ready for parsing.
 */
export function processQQMusicLyricPayload(content: string): string | null {
    const trimmed = content.trim();
    if (!trimmed) return null;

    if (trimmed.startsWith('[')) {
        if (!trimmed.includes('<QrcInfos>')) {
            return `<?xml version="1.0" encoding="utf-8"?>\n<QrcInfos>\n<LyricInfo LyricCount="1">\n<Lyric_1 LyricType="1" LyricContent="${escapeXmlAttr(trimmed)}"/>\n</LyricInfo>\n</QrcInfos>`;
        }
        return trimmed;
    }

    const decrypted = decryptQrc(trimmed);
    return decrypted ?? trimmed;
}
