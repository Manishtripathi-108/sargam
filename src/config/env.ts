import { isUtf8 } from 'node:buffer';
import { loadEnvFile } from 'node:process';
import { z } from 'zod';

// Runtime-injected variables take precedence over the local file.
try {
    loadEnvFile();
} catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
}

/* ----------------------------- Field Schemas ------------------------------ */

const blankAsUnset = <T extends z.ZodType>(schema: T) =>
    z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? undefined : value), schema);

// Preserve credentials exactly as supplied by the environment or dotenv parser.
const credential = z.preprocess((value) => (value === '' ? undefined : value), z.string().optional());

function base64Key(expectedBytes?: number) {
    return z
        .string()
        .startsWith('base64:', 'Expected a key in base64:<payload> format')
        .transform((value, ctx) => {
            const payload = value.slice('base64:'.length);
            const bytes = Buffer.from(payload, 'base64');

            // Node accepts missing padding and ignores some characters. Require canonical Base64.
            if (!bytes.length || bytes.toString('base64') !== payload) {
                ctx.addIssue({ code: 'custom', message: 'Expected a non-empty, padded Base64 payload' });
                return z.NEVER;
            }
            if (expectedBytes !== undefined && bytes.length !== expectedBytes) {
                ctx.addIssue({ code: 'custom', message: `Expected a ${expectedBytes}-byte key` });
                return z.NEVER;
            }

            return bytes;
        });
}

const qobuzSigningSecret = blankAsUnset(
    base64Key()
        .refine((bytes) => isUtf8(bytes), 'Expected a UTF-8 signing secret')
        .transform((bytes) => bytes.toString('utf8'))
        .optional()
);

const qqSignIndexes = blankAsUnset(
    z
        .string()
        .trim()
        .transform((value) => (value.startsWith('[') && value.endsWith(']') ? value.slice(1, -1).trim() : value))
        .pipe(z.string().regex(/^\d+(?:\s*,\s*\d+)*$/, 'Expected comma-separated non-negative integers'))
        .transform((value) => value.split(',').map(Number))
        .pipe(z.array(z.int().nonnegative()))
        .readonly()
        .optional()
);

const musixmatchSigningSecret = blankAsUnset(
    z
        .union([base64Key(), z.string().trim().toLowerCase().pipe(z.literal('auto'))], {
            error: 'Expected a key in base64:<payload> format or "auto"',
        })
        .optional()
);

/* --------------------------- Environment Schema --------------------------- */

export const envSchema = z.object({
    /* ---------------------------------- App ----------------------------------- */
    NODE_ENV: blankAsUnset(z.enum(['development', 'production', 'test']).default('development')),
    LOG_LEVEL: blankAsUnset(z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional()),
    PORT: blankAsUnset(z.coerce.number().int().min(1).max(65535).default(3000)),
    APP_NAME: blankAsUnset(z.string().trim().min(1).default('sargam')),
    APP_URL: blankAsUnset(z.url().default('http://localhost:3000')),
    CLIENT_URLS: z.string().trim().min(1, 'CLIENT_URLS is required'),
    HTTP_TIMEOUT_MS: blankAsUnset(z.coerce.number().int().min(1000).max(120_000).default(10_000)),

    /* -------------------------- Streaming Providers --------------------------- */
    GAANA_DECRYPTION_KEY: base64Key(16),
    SAAVN_DECRYPTION_KEY: base64Key(8),

    QOBUZ_APP_ID: credential,
    QOBUZ_APP_SECRET: qobuzSigningSecret,
    QOBUZ_PREVIEW_SECRET: qobuzSigningSecret,
    QOBUZ_EMAIL: credential,
    QOBUZ_PASSWORD: credential,
    QOBUZ_USER_AUTH_TOKEN: credential,
    QOBUZ_USER_ID: credential,

    TIDAL_CLIENT_ID: credential,
    TIDAL_CLIENT_SECRET: credential,
    TIDAL_COUNTRY_CODE: blankAsUnset(z.string().trim().length(2).toUpperCase().default('US')),

    /* ---------------------------- Lyrics Providers ---------------------------- */
    KUGOU_KRC_KEY: blankAsUnset(base64Key(16).optional()),

    QQ_3DES_KEY: blankAsUnset(base64Key(24).optional()),
    QQ_SIGN_XOR_BYTES: blankAsUnset(base64Key(20).optional()),
    QQ_SIGN_PART1_INDEXES: qqSignIndexes,
    QQ_SIGN_PART2_INDEXES: qqSignIndexes,
    QQ_QIMEI36: credential,
    QQ_COOKIE: credential,

    APPLE_MUSIC_AUTH_TOKEN: credential,
    APPLE_MUSIC_DEV_TOKEN: credential,
    APPLE_MUSIC_ANDROID_AUTH_TOKEN: credential,
    APPLE_MUSIC_ANDROID_DSID: credential,
    APPLE_MUSIC_STOREFRONT: blankAsUnset(z.string().trim().length(2).toLowerCase().optional()),

    SPOTIFY_COOKIE: credential,
    SPOTIFY_CLIENT_ID: credential,
    SPOTIFY_CLIENT_SECRET: credential,

    DEEZER_ARL: credential,
    DEEZER_REFRESH_TOKEN: credential,

    MUSIXMATCH_APP_ID: credential,
    MUSIXMATCH_SECRET: musixmatchSigningSecret,
});

/** Startup configuration with decoded provider keys and validated runtime settings. */
export type Env = z.infer<typeof envSchema>;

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

export const env = parseEnv();
export const isDev = env.NODE_ENV === 'development';
