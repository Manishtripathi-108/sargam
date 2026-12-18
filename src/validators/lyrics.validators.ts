import { nonEmptyString, positiveInt } from './primitives.validators';
import { z } from 'zod';

/** Lyrics provider IDs accepted by request validation. */
export const lyricsProviderEnum = z.enum(['lrclib']);
const lyricsProvider = lyricsProviderEnum.describe('Lyrics provider to fetch from');

/** Supported lyrics synchronization granularity levels. */
export const lyricsSyncLevelEnum = z.enum([
    'plain', // I love you tonight (no timestamps)
    'line', // Entire line synced
    'phrase', // "I love you" | "tonight"
    'word', // "I" | "love" | "you" | "tonight"
    'syllable', // "to" | "night"
    'character', // "t" | "o" | "n" | "i" | "g" | "h" | "t"
]);

/** Inline span timing levels excluded from plain/line-level synchronization. */
export const lyricsInlineSyncLevelEnum = lyricsSyncLevelEnum.exclude(['plain', 'line']);

/** Span timing levels representable inside A2 enhanced LRC (`elrc`). */
export const elrcInlineSyncLevelEnum = lyricsSyncLevelEnum.extract(['word', 'syllable', 'character']);

/** Supported lyrics output formats. */
export const lyricsFormatEnum = z.enum(['text', 'lrc', 'elrc', 'ttml', 'structured']);

/** Synchronization levels valid for each supported output format. */
export const LYRICS_FORMAT_SYNC_LEVELS: Readonly<
    Record<z.infer<typeof lyricsFormatEnum>, readonly z.infer<typeof lyricsSyncLevelEnum>[]>
> = {
    text: ['plain'],
    lrc: ['line'],
    elrc: elrcInlineSyncLevelEnum.options,
    ttml: lyricsSyncLevelEnum.options,
    structured: lyricsSyncLevelEnum.options,
};

/** Accepts ordinary track metadata without blank or unbounded search terms. */
const lyricsText = nonEmptyString().max(200);
const lyricsDuration = z
    .preprocess(
        (value) => (typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value),
        z.int().min(1).max(86_400_000)
    )
    .describe('Track duration in integer milliseconds');
const lyricsIsrc = nonEmptyString()
    .regex(/^(?:[A-Z]{2}[A-Z0-9]{3}\d{7}|[A-Z]{2}-[A-Z0-9]{3}-\d{2}-\d{5})$/i, 'Invalid ISRC')
    .transform((value) => value.replaceAll('-', '').toUpperCase());

const lyricsOutputFields = {
    format: lyricsFormatEnum.default('lrc'),
    sync: lyricsSyncLevelEnum.optional().describe('Require a specific synchronization level'),
};

const compatibleLyricsOutput = ({
    format,
    sync,
}: {
    format: z.infer<typeof lyricsFormatEnum>;
    sync?: z.infer<typeof lyricsSyncLevelEnum>;
}) => sync === undefined || LYRICS_FORMAT_SYNC_LEVELS[format].includes(sync);

const incompatibleLyricsOutput = {
    path: ['sync'],
    message: 'Requested synchronization level is incompatible with the format',
};

const lyricsTrackFields = {
    album: lyricsText.optional(),
    duration: lyricsDuration.optional(),
    isrc: lyricsIsrc.optional(),
};

/** Lyrics lookup accepts an ISRC, a title/artist pair, or both. */
export const lyricsQuery = z
    .strictObject({
        title: lyricsText.optional(),
        artist: lyricsText.optional(),
        ...lyricsTrackFields,
        ...lyricsOutputFields,
        provider: lyricsProvider,
    })
    .refine(compatibleLyricsOutput, incompatibleLyricsOutput)
    .transform(({ title, artist, album, duration, isrc, ...query }, ctx) => {
        const details = { album, duration_ms: duration };
        if (title && artist) return { ...query, track: { ...details, title, artist, isrc } };
        if (isrc && !title && !artist) return { ...query, track: { ...details, isrc } };

        ctx.addIssue({ code: 'custom', path: ['title'], message: 'Provide title and artist together, or an ISRC' });
        return z.NEVER;
    });

/** Candidate search accepts structured track metadata and returns source-scoped identifiers. */
export const lyricsSearchQuery = z
    .strictObject({
        title: lyricsText,
        artist: lyricsText.optional(),
        ...lyricsTrackFields,
        provider: lyricsProvider,
        limit: positiveInt(1, 50).default(15),
    })
    .transform(({ duration, ...query }) => ({ ...query, duration_ms: duration }));

export const lyricsTrackParams = z.strictObject({
    id: z
        .string()
        .min(1)
        .max(256)
        .refine(
            (id) => id !== '.' && id !== '..' && id.trim() === id && !/[/\\]|\p{Cc}/u.test(id),
            'Invalid source track ID'
        ),
});

export const lyricsTrackQuery = z
    .strictObject({ provider: lyricsProvider, ...lyricsOutputFields })
    .refine(compatibleLyricsOutput, incompatibleLyricsOutput);

export const lyricsProvidersQuery = z.strictObject({});

export type LyricsFormat = z.infer<typeof lyricsFormatEnum>;
export type LyricsProviderId = z.infer<typeof lyricsProviderEnum>;
export type LyricsQueryInput = z.infer<typeof lyricsQuery>;
export type LyricsSearchQueryInput = z.infer<typeof lyricsSearchQuery>;
export type LyricsSpanLevel = z.infer<typeof lyricsInlineSyncLevelEnum>;
export type LyricsSyncLevel = z.infer<typeof lyricsSyncLevelEnum>;
