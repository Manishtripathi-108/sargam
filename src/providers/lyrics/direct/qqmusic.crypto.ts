import crypto from 'node:crypto';
import zlib from 'node:zlib';

/* ------------------------------- Constants -------------------------------- */

const QQ_3DES_KEY = Buffer.from('!@#)(*$%123ZXC!@!@#)(NHL', 'utf8');
const XOR_SCRAMBLE_BYTES = Buffer.from([
    89, 39, 179, 150, 218, 82, 58, 252, 177, 52, 186, 123, 120, 64, 242, 133, 143, 161, 121, 179,
]);

const PART_1_INDEXES = [23, 14, 6, 36, 16, 7, 19] as const;
const PART_2_INDEXES = [16, 1, 32, 12, 19, 27, 8, 5] as const;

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
export function signQQPayload(payload: string): string {
    const hashHex = crypto.createHash('sha1').update(payload, 'utf8').digest('hex').toUpperCase();
    const part1 = pickHexChars(hashHex, PART_1_INDEXES);
    const part2 = pickHexChars(hashHex, PART_2_INDEXES);

    const scrambled = Buffer.allocUnsafe(XOR_SCRAMBLE_BYTES.length);
    for (let i = 0; i < XOR_SCRAMBLE_BYTES.length; i++) {
        const pair = Number.parseInt(hashHex.slice(i * 2, i * 2 + 2), 16) || 0;
        scrambled[i] = XOR_SCRAMBLE_BYTES[i] ^ pair;
    }

    const b64 = scrambled.toString('base64').replace(/[+/=]/g, '');
    return `zzc${part1}${b64}${part2}`.toLowerCase();
}

/**
 * Decrypts QQ Music hex-encoded TripleDES + zlib QRC lyrics into raw UTF-8 XML/LRC.
 */
export function decryptQrc(hexString: string): string | null {
    if (!hexString || hexString.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hexString)) {
        return null;
    }

    try {
        const cipherBytes = Buffer.from(hexString, 'hex');
        if (cipherBytes.length < 8 || cipherBytes.length % 8 !== 0) {
            return null;
        }

        const decipher = crypto.createDecipheriv('des-ede3-ecb', QQ_3DES_KEY, null);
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
