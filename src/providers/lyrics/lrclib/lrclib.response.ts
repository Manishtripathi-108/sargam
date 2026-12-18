import { z } from 'zod';

/** LRCLIB v1 records and v2 summaries use seconds for track duration. */
const track = z.object({
    id: z.int().positive(),
    trackName: z.string().trim().min(1),
    artistName: z.string().trim().min(1),
    albumName: z.string().nullish(),
    duration: z.number().nonnegative().nullish(),
    instrumental: z.boolean(),
    hasWordSync: z.boolean().optional(),
});

export const recordSchema = track.extend({
    lyricsfile: z.string().nullish(),
    syncedLyrics: z.string().nullish(),
    plainLyrics: z.string().nullish(),
});

export const searchSchema = z.array(
    track.extend({
        hasPlainLyrics: z.boolean(),
        hasSyncedLyrics: z.boolean(),
    })
);

const segment = z
    .object({
        text: z.string(),
        start_ms: z.int().nonnegative(),
        end_ms: z.int().nonnegative().nullish(),
    })
    .refine(({ start_ms, end_ms }) => end_ms == null || end_ms >= start_ms);

/** Lyricsfile 1.0 stores absolute millisecond timestamps, including on individual words. */
export const lyricsfileSchema = z.object({
    version: z.literal('1.0'),
    metadata: z.object({
        title: z.string().trim().min(1),
        artist: z.string().trim().min(1),
        album: z.string().trim().nullish(),
        duration_ms: z.int().nonnegative().nullish(),
        language: z.string().nullish(),
        instrumental: z.boolean().optional(),
    }),
    lines: z.array(segment.safeExtend({ words: z.array(segment).nullish() })).nullish(),
    plain: z.string().nullish(),
});

export type LrclibRecord = z.infer<typeof recordSchema>;
export type LrclibSummary = z.infer<typeof searchSchema>[number];
export type Lyricsfile = z.infer<typeof lyricsfileSchema>;
export type TimedLine = NonNullable<Lyricsfile['lines']>[number];
