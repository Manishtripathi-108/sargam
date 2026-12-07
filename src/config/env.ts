import { loadEnvFile } from 'node:process';
import { z } from 'zod';

// * Load .env eagerly before schema validation without overriding runtime-injected env vars.
try {
    loadEnvFile();
} catch {
    // Expected in container/CI deployments where env vars are injected directly.
}

/* -------------------------------- Helpers --------------------------------- */

const emptyToUndefined = <T extends z.ZodType>(schema: T) =>
    z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? undefined : value), schema);

const optionalString = emptyToUndefined(z.string().trim().min(1).optional());

/**
 * Decodes a UTF-8 or base64-encoded symmetric key of an exact byte length.
 * Throws when the value does not match `expectedBytes` in either encoding.
 */
export function decodeEncryptionKey(rawValue: string, expectedBytes: number): Buffer {
    const trimmed = rawValue.trim();
    if (trimmed) {
        const utf8Key = Buffer.from(trimmed, 'utf8');
        if (utf8Key.length === expectedBytes) {
            return utf8Key;
        }

        if (/^[A-Za-z0-9+/=]+$/.test(trimmed)) {
            const base64Key = Buffer.from(trimmed, 'base64');
            if (base64Key.length === expectedBytes) {
                return base64Key;
            }
        }
    }

    throw new Error(`Invalid encryption key: expected ${expectedBytes}-byte UTF-8 or base64 key`);
}

const isValidEncryptionKey = (rawValue: string, expectedBytes: number): boolean => {
    try {
        decodeEncryptionKey(rawValue, expectedBytes);
        return true;
    } catch {
        return false;
    }
};

const encryptionKeySchema = (envName: string, expectedBytes: number) =>
    z
        .string({ error: `${envName} is required` })
        .trim()
        .min(1, `${envName} is required`)
        .refine((val) => isValidEncryptionKey(val, expectedBytes), {
            message: `${envName} must be a valid ${expectedBytes}-byte UTF-8 or base64 key`,
        });

/* --------------------------------- Schema --------------------------------- */

export const envSchema = z.object({
    /* ---------------------------------- App ----------------------------------- */
    NODE_ENV: emptyToUndefined(z.enum(['development', 'production', 'test']).default('development')),
    LOG_LEVEL: emptyToUndefined(z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional()),

    PORT: emptyToUndefined(z.coerce.number().int().min(1).max(65535).default(3000)),
    APP_NAME: emptyToUndefined(z.string().trim().min(1).default('sargam')),
    APP_URL: emptyToUndefined(z.url().default('http://localhost:3000')),

    CLIENT_URLS: z.string().trim().min(1, 'CLIENT_URLS is required'),

    /* ------------------------------ HTTP Client ------------------------------- */
    HTTP_TIMEOUT_MS: emptyToUndefined(z.coerce.number().int().min(1000).max(120_000).default(10_000)),

    /* --------------------------------- Gaana ---------------------------------- */
    GAANA_DECRYPTION_KEY: encryptionKeySchema('GAANA_DECRYPTION_KEY', 16),

    /* -------------------------------- JioSaavn -------------------------------- */
    SAAVN_DECRYPTION_KEY: encryptionKeySchema('SAAVN_DECRYPTION_KEY', 8),

    /* --------------------------------- Qobuz ---------------------------------- */
    QOBUZ_APP_ID: z.string().trim().min(1, 'QOBUZ_APP_ID is required'),
    QOBUZ_APP_SECRET: optionalString,
    QOBUZ_EMAIL: optionalString,
    QOBUZ_PASSWORD: optionalString,
    QOBUZ_USER_AUTH_TOKEN: optionalString,
    QOBUZ_USER_ID: optionalString,

    /* --------------------------------- Tidal ---------------------------------- */
    TIDAL_CLIENT_ID: optionalString,
    TIDAL_CLIENT_SECRET: optionalString,
    TIDAL_COUNTRY_CODE: emptyToUndefined(
        z
            .string()
            .trim()
            .length(2)
            .transform((val) => val.toUpperCase())
            .default('US')
    ),

    /* --------------------------------- Lyrics --------------------------------- */
    // * Global `HTTP_TIMEOUT_MS` controls all lyrics provider requests; no per-provider timeout overrides.
    LRCLIB_BASE_URL: optionalString,
    QQ_COOKIE: optionalString,

    APPLE_MUSIC_AUTH_TOKEN: optionalString,
    APPLE_MUSIC_DEV_TOKEN: optionalString,
    APPLE_MUSIC_ANDROID_AUTH_TOKEN: optionalString,
    APPLE_MUSIC_ANDROID_DSID: optionalString,
    APPLE_MUSIC_STOREFRONT: emptyToUndefined(
        z
            .string()
            .trim()
            .length(2)
            .transform((val) => val.toLowerCase())
            .optional()
    ),

    SPOTIFY_COOKIE: optionalString,
    SPOTIFY_CLIENT_ID: optionalString,
    SPOTIFY_CLIENT_SECRET: optionalString,
    SPOTIFY_SECRETS_URL: optionalString,

    DEEZER_ARL: optionalString,
    DEEZER_REFRESH_TOKEN: optionalString,

    MUSIXMATCH_BASE_URL: optionalString,
    MUSIXMATCH_SECRET: optionalString,

    BETTER_LYRICS_BASE_URL: optionalString,
    PAXSENIX_BASE_URL: optionalString,
    LYRICS_PLUS_MIRRORS: optionalString,
    KPOE_MIRRORS: optionalString,
    SIMPMUSIC_LYRICS_BASE_URL: optionalString,
});

export type Env = z.infer<typeof envSchema>;

/* -------------------------------- Parsing --------------------------------- */

export function parseEnv(rawEnv: Record<string, string | undefined> = process.env): Env {
    const parsed = envSchema.safeParse(rawEnv);

    if (!parsed.success) {
        const formatted = parsed.error.issues
            .map((issue) => `  - ${issue.path.join('.') || 'root'}: ${issue.message}`)
            .join('\n');

        process.stderr.write(`Invalid environment configuration:\n${formatted}\n`);
        throw new Error(`Invalid environment configuration:\n${formatted}`);
    }

    return parsed.data;
}

export const env: Env = parseEnv();

/* ----------------------------- Derived Flags ------------------------------ */

export const isDev = env.NODE_ENV === 'development';
