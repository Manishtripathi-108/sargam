import type {
    LyricWord,
    LyricsFormat,
    LyricsLookupResponse,
    LyricsMetadata,
    LyricsProviderId,
    LyricsSyncLevel,
    NormalizedLyricsDocument,
} from '../../types/core/lyrics.model';
import { detectRtl, formatTimestamp } from './text';

/* ----------------------------- Document Builder --------------------------- */

/**
 * Builds the internal lyrics document used by provider adapters and serializers.
 * Optional text payloads are trimmed and empty metadata fields are omitted.
 * @param params - Provider, timed or untimed lines, sync level, and optional native payloads and metadata.
 *
 * @example
 * buildNormalizedLyrics({ provider: 'lrclib', syncLevel: 'unsynced', lines: [{ text: 'Hello' }] });
 */
export function buildNormalizedLyrics(params: {
    provider: LyricsProviderId;
    syncLevel: LyricsSyncLevel;
    lines: NormalizedLyricsDocument['lines'];
    instrumental?: boolean;
    plainText?: string | null;
    lrcText?: string | null;
    elrcText?: string | null;
    ttmlXml?: string | null;
    metadata?: Partial<Omit<LyricsMetadata, 'provider' | 'instrumental'>>;
}): NormalizedLyricsDocument {
    const instrumental = params.instrumental ?? false;
    const sampleText = params.plainText?.trim() || params.lines.map((l) => l.text).join('\n');
    const isRtl = params.metadata?.is_rtl ?? detectRtl(sampleText);

    const metadata: LyricsMetadata = {
        provider: params.provider,
        ...(params.metadata?.upstream_source ? { upstream_source: params.metadata.upstream_source } : {}),
        ...(params.metadata?.provider_id ? { provider_id: params.metadata.provider_id } : {}),
        ...(params.metadata?.title ? { title: params.metadata.title } : {}),
        ...(params.metadata?.artist ? { artist: params.metadata.artist } : {}),
        ...(params.metadata?.album ? { album: params.metadata.album } : {}),
        ...(params.metadata?.duration_ms && params.metadata.duration_ms > 0
            ? { duration_ms: params.metadata.duration_ms }
            : {}),
        ...(params.metadata?.isrc ? { isrc: params.metadata.isrc } : {}),
        ...(params.metadata?.language ? { language: params.metadata.language } : {}),
        ...(isRtl ? { is_rtl: true } : {}),
        instrumental,
        ...(params.metadata?.songwriters && params.metadata.songwriters.length > 0
            ? { songwriters: params.metadata.songwriters }
            : {}),
        ...(params.metadata?.copyright ? { copyright: params.metadata.copyright } : {}),
        ...(params.metadata?.license ? { license: params.metadata.license } : {}),
        ...(params.metadata?.agents && params.metadata.agents.length > 0 ? { agents: params.metadata.agents } : {}),
        ...(params.metadata?.sections && params.metadata.sections.length > 0
            ? { sections: params.metadata.sections }
            : {}),
        ...(params.metadata?.translations && params.metadata.translations.length > 0
            ? { translations: params.metadata.translations }
            : {}),
    };

    return {
        provider: params.provider,
        sync_level: params.syncLevel,
        instrumental,
        lines: params.lines,
        ...(params.plainText?.trim() ? { plain_text: params.plainText.trim() } : {}),
        ...(params.lrcText?.trim() ? { lrc_text: params.lrcText.trim() } : {}),
        ...(params.elrcText?.trim() ? { elrc_text: params.elrcText.trim() } : {}),
        ...(params.ttmlXml?.trim() ? { ttml_xml: params.ttmlXml.trim() } : {}),
        metadata,
    };
}

/* ----------------------------- Format Serializers ------------------------- */

function hasMultipleSingers(doc: NormalizedLyricsDocument): boolean {
    const singers = new Set<string>();
    for (const line of doc.lines) {
        if (!line.is_instrumental && line.singer) singers.add(line.singer);
        if (singers.size > 1) return true;
    }
    return false;
}

function serializeWordRuns(words: readonly LyricWord[] | undefined, fallbackText: string): string {
    if (!words || words.length === 0) return fallbackText;
    return words
        .map((word, idx) => {
            const chunk = `${formatTimestamp(word.start_ms, 'elrc')}${word.text}`;
            return idx === words.length - 1 ? `${chunk}${formatTimestamp(word.end_ms, 'elrc')}` : `${chunk} `;
        })
        .join('');
}

/**
 * Uses the upstream plain text when available or joins the sung lead and backing lines.
 * @returns Plain lyrics, an empty string for instrumental tracks without sung lyrics, or `null` if text is unavailable.
 *
 * @example
 * toPlainText(buildNormalizedLyrics({ provider: 'lrclib', syncLevel: 'unsynced', lines: [{ text: 'Hello' }] }));
 * // 'Hello'
 */
export function toPlainText(doc: NormalizedLyricsDocument): string | null {
    if (doc.plain_text) return doc.plain_text;

    const sungLines = doc.lines.filter((line) => !line.is_instrumental && line.text.trim().length > 0);
    if (sungLines.length === 0) return doc.instrumental ? '' : null;

    return sungLines.map((line) => (line.background ? `${line.text}\n${line.background.text}` : line.text)).join('\n');
}

/**
 * Uses the upstream LRC when available or serializes timed lines in `[mm:ss.xx]` form.
 * @returns LRC text, an empty string for a supported instrumental marker, or `null` if line timing is unavailable.
 *
 * @example
 * toLrcText(buildNormalizedLyrics({ provider: 'lrclib', syncLevel: 'line', lines: [{ text: 'Hello', start_ms: 1000 }] }));
 * // '[00:01.00]Hello'
 */
export function toLrcText(doc: NormalizedLyricsDocument): string | null {
    if (doc.sync_level === 'unsynced' && !doc.lrc_text) {
        return doc.instrumental && doc.lines.length === 0 ? '' : null;
    }
    if (doc.lrc_text) return doc.lrc_text;

    const multiSinger = hasMultipleSingers(doc);
    const out = doc.lines
        .map((line) => {
            if (line.start_ms === undefined) return '';
            if (line.is_instrumental) return formatTimestamp(line.start_ms, 'lrc');

            const prefix = multiSinger && line.singer ? `${line.singer}: ` : '';
            const lead = `${formatTimestamp(line.start_ms, 'lrc')}${prefix}${line.text}`;
            if (line.background?.start_ms !== undefined) {
                return `${lead}\n${formatTimestamp(line.background.start_ms, 'lrc')}${line.background.text}`;
            }
            return lead;
        })
        .filter(Boolean)
        .join('\n');

    return out || (doc.instrumental ? '' : null);
}

/**
 * Serializes a word- or syllable-timed document as A2 enhanced LRC.
 * @returns Enhanced LRC text, or `null` when the sync level or available lines cannot supply it.
 *
 * @example
 * toElrcText(buildNormalizedLyrics({ provider: 'lrclib', syncLevel: 'line', lines: [{ text: 'Hello', start_ms: 1000 }] }));
 * // null
 */
export function toElrcText(doc: NormalizedLyricsDocument): string | null {
    if (doc.sync_level !== 'word' && doc.sync_level !== 'syllable') return null;
    if (doc.elrc_text) return doc.elrc_text;

    const multiSinger = hasMultipleSingers(doc);
    const out = doc.lines
        .map((line) => {
            if (line.start_ms === undefined) return '';
            if (line.is_instrumental) return formatTimestamp(line.start_ms, 'lrc');

            const prefix = multiSinger && line.singer ? `${line.singer}: ` : '';
            const lead = `${formatTimestamp(line.start_ms, 'lrc')}${prefix}${serializeWordRuns(line.words, line.text)}`;
            if (line.background?.words && line.background.words.length > 0) {
                return `${lead}\n[bg: ${serializeWordRuns(line.background.words, line.background.text)}]`;
            }
            return lead;
        })
        .filter(Boolean)
        .join('\n');

    return out || null;
}

/* ------------------------ Requested Format Resolution --------------------- */

/**
 * Checks whether the document can produce the requested format with the available lyrics and timing.
 * Empty text for an instrumental track can still be a supported result.
 *
 * @example
 * const lyrics = buildNormalizedLyrics({ provider: 'lrclib', syncLevel: 'unsynced', lines: [{ text: 'Hello' }] });
 * canServeLyricsFormat(lyrics, 'lrc'); // false
 */
export function canServeLyricsFormat(doc: NormalizedLyricsDocument, format: LyricsFormat): boolean {
    switch (format) {
        case 'ttml':
            return Boolean(doc.ttml_xml);
        case 'elrc':
            return toElrcText(doc) !== null;
        case 'lrc':
            return toLrcText(doc) !== null;
        case 'plain':
            return toPlainText(doc) !== null;
        case 'structured':
            return doc.instrumental || doc.lines.length > 0;
    }
}

function buildCompactMeta(doc: NormalizedLyricsDocument, includeStructuralMeta: boolean): LyricsMetadata {
    const base = doc.metadata;
    if (includeStructuralMeta) return base;

    // * Keep plain / LRC / eLRC / TTML responses lean by omitting structured-only arrays.
    const compact: LyricsMetadata = {
        provider: base.provider,
        ...(base.upstream_source ? { upstream_source: base.upstream_source } : {}),
        ...(base.provider_id ? { provider_id: base.provider_id } : {}),
        ...(base.title ? { title: base.title } : {}),
        ...(base.artist ? { artist: base.artist } : {}),
        ...(base.album ? { album: base.album } : {}),
        ...(base.duration_ms ? { duration_ms: base.duration_ms } : {}),
        ...(base.isrc ? { isrc: base.isrc } : {}),
        ...(base.language ? { language: base.language } : {}),
        ...(base.is_rtl ? { is_rtl: true } : {}),
        instrumental: base.instrumental,
        ...(base.songwriters && base.songwriters.length > 0 ? { songwriters: base.songwriters } : {}),
        ...(base.copyright ? { copyright: base.copyright } : {}),
        ...(base.license ? { license: base.license } : {}),
    };

    return compact;
}

/**
 * Builds the API payload with one requested format and a separate metadata object.
 * Call {@link canServeLyricsFormat} first to establish that the selected format is available.
 *
 * @example
 * const lyrics = buildNormalizedLyrics({ provider: 'lrclib', syncLevel: 'unsynced', lines: [{ text: 'Hello' }] });
 * serializeLyricsResponse(lyrics, 'plain').lyrics; // { format: 'plain', sync_level: 'unsynced', content: 'Hello' }
 */
export function serializeLyricsResponse(doc: NormalizedLyricsDocument, format: LyricsFormat): LyricsLookupResponse {
    const meta = buildCompactMeta(doc, format === 'structured');

    if (format === 'structured') {
        return {
            lyrics: {
                format: 'structured',
                sync_level: doc.sync_level,
                lines: doc.lines,
            },
            meta,
        };
    }

    if (format === 'ttml') {
        return {
            lyrics: {
                format: 'ttml',
                sync_level: doc.sync_level,
                content: doc.ttml_xml ?? '',
            },
            meta,
        };
    }

    if (format === 'elrc') {
        return {
            lyrics: {
                format: 'elrc',
                sync_level: doc.sync_level,
                content: toElrcText(doc) ?? '',
            },
            meta,
        };
    }

    if (format === 'lrc') {
        return {
            lyrics: {
                format: 'lrc',
                sync_level: doc.sync_level === 'unsynced' ? 'unsynced' : 'line',
                content: toLrcText(doc) ?? '',
            },
            meta,
        };
    }

    return {
        lyrics: {
            format: 'plain',
            sync_level: 'unsynced',
            content: toPlainText(doc) ?? '',
        },
        meta,
    };
}
