import { env } from '../../../config/env';
import type { LyricLine, LyricsTranslationTrack, NormalizedLyricsDocument } from '../../../types/core/lyrics.model';
import type { KugouLanguageHeader } from '../../../types/lyrics';
import { decodeTextEntities } from '../../../utils/common.utils';
import {
    buildNormalizedLyrics,
    markInstrumentalGaps,
    mergeSyllablePiecesToWords,
    splitBackgroundVocals,
    type TimedSyllablePiece,
} from '../../../utils/lyrics';
import zlib from 'node:zlib';

/* ------------------------------- Constants -------------------------------- */

const KRC_MAGIC = Buffer.from('krc1');
const PURE_MUSIC_PLACEHOLDER = '纯音乐，请欣赏';

const OFFSET_REGEX = /^\[offset:\s*([+-]?\d+)\s*\]$/i;
const META_REGEX = /^\[([a-z]+):(.*)\]$/i;
const KRC_LINE_REGEX = /^\[(\d+),(\d+)\](.*)$/;
const KRC_SYLLABLE_REGEX = /<(\d+),(\d+),\d+>([^<]*)/g;
const CREDIT_PREFIX_REGEX =
    /^(?:lyrics\s*by|written\s*by|composed\s*by|produced\s*by|arranged\s*by|recorded\s*(?:at|by)|mixed\s*by|remixed\s*by|mastered\s*by|mastering|vocals?|guitar|bass|drums|keyboards|strings|作\s*词|作\s*曲|编\s*曲|制\s*作(?:人)?|演\s*唱|录\s*音|混\s*音|母\s*带|吉\s*他|贝\s*斯|鼓)\s*[:：]/i;
const HEAD_TAIL_CREDIT_COLON_REGEX = /^[^\s：:][^：:]{0,14}：.+/;
const HEAD_TAIL_CREDIT_WINDOW = 12;

/* -------------------------------- Decryption ------------------------------ */

/**
 * Decrypts and inflates a base64-encoded Kugou `.krc` lyrics payload into UTF-8 text.
 */
export function decryptKrc(base64Content: string, customKey?: Buffer | Uint8Array): string | null {
    try {
        const key = customKey ?? env.KUGOU_KRC_KEY;
        if (!key || key.length === 0) return null;

        const raw = Buffer.from(base64Content, 'base64');
        if (raw.length <= KRC_MAGIC.length || !raw.subarray(0, 4).equals(KRC_MAGIC)) {
            return null;
        }

        const encrypted = raw.subarray(4);
        const xorBuf = Buffer.allocUnsafe(encrypted.length);
        for (let i = 0; i < encrypted.length; i++) {
            xorBuf[i] = encrypted[i] ^ key[i % key.length];
        }

        return zlib.inflateSync(xorBuf).toString('utf8');
    } catch {
        return null;
    }
}

/* --------------------------------- Parsing -------------------------------- */

function isCreditLine(text: string, isFirstLine: boolean, rowIndex: number, totalRows: number): boolean {
    const trimmed = text.trim();
    if (CREDIT_PREFIX_REGEX.test(trimmed)) return true;
    if (
        (rowIndex < HEAD_TAIL_CREDIT_WINDOW || totalRows - rowIndex <= HEAD_TAIL_CREDIT_WINDOW) &&
        HEAD_TAIL_CREDIT_COLON_REGEX.test(trimmed)
    ) {
        return true;
    }
    if (isFirstLine && /(?:\s-\s|\s–\s|\s—\s)/.test(text)) return true;
    return false;
}

function parseKrcLanguageTranslations(base64Json: string): string[] {
    try {
        const decoded = JSON.parse(Buffer.from(base64Json.trim(), 'base64').toString('utf8')) as KugouLanguageHeader;
        const primary = decoded.content?.find((entry) => entry.type === 1 && Array.isArray(entry.lyricContent));
        if (!primary?.lyricContent) return [];
        return primary.lyricContent.map((pair) => pair.join(' ').trim());
    } catch {
        return [];
    }
}

/**
 * Reads decrypted KRC in two passes. The first collects headers and timed rows in file order,
 * so a translation header can appear after the lyrics it describes. The second turns each
 * row’s relative syllable times into playback times and groups syllables into words.
 */
export function parseKrcDocument(
    krcText: string,
    meta: {
        providerId: string;
        title?: string;
        artist?: string;
        durationMs?: number;
        language?: string;
    }
): NormalizedLyricsDocument | null {
    let globalOffsetMs = 0;
    let tagTitle = meta.title;
    let tagArtist = meta.artist;
    let tagAlbum: string | undefined;
    let rawTranslations: string[] = [];

    // * Translation entries follow the original timed rows, including credits removed from the final lyrics.
    const rawLines: Array<{ startMs: number; endMs: number; rawContent: string }> = [];

    for (const rawRow of krcText.split('\n')) {
        const trimmed = rawRow.trim();
        if (!trimmed.startsWith('[')) continue;

        const offsetMatch = trimmed.match(OFFSET_REGEX);
        if (offsetMatch) {
            globalOffsetMs = Number(offsetMatch[1]);
            continue;
        }

        // [2000,1000] starts a one-second row at 2000 ms, before applying the file's offset.
        const lineMatch = trimmed.match(KRC_LINE_REGEX);
        if (lineMatch) {
            const startMs = Math.max(0, Number(lineMatch[1]) + globalOffsetMs);
            rawLines.push({ startMs, endMs: startMs + Number(lineMatch[2]), rawContent: lineMatch[3] });
            continue;
        }

        const metaMatch = trimmed.match(META_REGEX);
        if (metaMatch) {
            const key = metaMatch[1].toLowerCase();
            const val = metaMatch[2].trim();
            if (key === 'ti' && val && !tagTitle) tagTitle = val;
            else if (key === 'ar' && val && !tagArtist) tagArtist = val;
            else if (key === 'al' && val) tagAlbum = val;
            else if (key === 'language' && val) rawTranslations = parseKrcLanguageTranslations(val);
        }
    }

    const lines: LyricLine[] = [];
    let isFirstNonEmpty = true;
    let hasSyllables = false;

    for (const [rowIndex, entry] of rawLines.entries()) {
        KRC_SYLLABLE_REGEX.lastIndex = 0;
        const pieces: TimedSyllablePiece[] = [];
        let fallbackText = '';
        let match: RegExpExecArray | null;

        // In <300,150,0>la the syllable starts 300 ms into this row and lasts 150 ms.
        // Keep whitespace tokens as word boundaries even when they carry no singing time.
        while ((match = KRC_SYLLABLE_REGEX.exec(entry.rawContent)) !== null) {
            const relMs = Number.parseInt(match[1], 10) || 0;
            const durMs = Number.parseInt(match[2], 10) || 0;
            const sylText = decodeTextEntities(match[3]);
            fallbackText += sylText;

            if (sylText.trim() === '') {
                pieces.push({ text: sylText, startMs: null, endMs: null });
            } else {
                const startMs = entry.startMs + relMs;
                pieces.push({ text: sylText, startMs, endMs: startMs + Math.max(0, durMs) });
            }
        }

        const words = mergeSyllablePiecesToWords(pieces);
        const text = decodeTextEntities((words.length > 0 ? words.map((w) => w.text).join(' ') : fallbackText).trim());
        if (!text) continue;
        if (text.includes(PURE_MUSIC_PLACEHOLDER)) {
            return buildNormalizedLyrics({
                provider: 'kugou',
                syncLevel: 'unsynced',
                lines: [],
                instrumental: true,
                metadata: {
                    provider_id: meta.providerId,
                    ...(tagTitle ? { title: tagTitle } : {}),
                    ...(tagArtist ? { artist: tagArtist } : {}),
                    ...(tagAlbum ? { album: tagAlbum } : {}),
                    ...(meta.durationMs ? { duration_ms: meta.durationMs } : {}),
                    ...(meta.language ? { language: meta.language } : {}),
                },
            });
        }

        const credit = isCreditLine(text, isFirstNonEmpty, rowIndex, rawLines.length);
        isFirstNonEmpty = false;
        if (credit) continue;

        if (words.some((w) => (w.syllables?.length ?? 0) > 1)) {
            hasSyllables = true;
        }

        // Read the translation by its source row, then attach it to the surviving lyric after credit filtering.
        const translation = rawTranslations[rowIndex] || undefined;

        const startMs = words[0]?.start_ms ?? entry.startMs;
        const endMs = words.length > 0 ? Math.max(entry.endMs, words[words.length - 1].end_ms) : entry.endMs;
        lines.push({
            text,
            start_ms: startMs,
            ...(endMs > startMs ? { end_ms: endMs } : {}),
            ...(words.length > 0 ? { words } : {}),
            ...(translation ? { translation } : {}),
        });
    }

    if (lines.length === 0) return null;

    lines.sort((a, b) => (a.start_ms ?? 0) - (b.start_ms ?? 0));
    const hasWords = lines.some((l) => Boolean(l.words?.length));
    const playbackLines = markInstrumentalGaps(splitBackgroundVocals(lines));
    // Translation metadata points into the returned timeline, where sorting and instrumental breaks can shift a line.
    const translationItems: LyricsTranslationTrack['lines'] = playbackLines.flatMap((line, index) =>
        line.translation ? [{ line_index: index, text: line.translation }] : []
    );

    return buildNormalizedLyrics({
        provider: 'kugou',
        syncLevel: hasSyllables ? 'syllable' : hasWords ? 'word' : 'line',
        lines: playbackLines,
        metadata: {
            provider_id: meta.providerId,
            ...(tagTitle ? { title: tagTitle } : {}),
            ...(tagArtist ? { artist: tagArtist } : {}),
            ...(tagAlbum ? { album: tagAlbum } : {}),
            ...(meta.durationMs ? { duration_ms: meta.durationMs } : {}),
            ...(meta.language ? { language: meta.language } : {}),
            ...(translationItems.length > 0 ? { translations: [{ language: 'zh', lines: translationItems }] } : {}),
        },
    });
}
