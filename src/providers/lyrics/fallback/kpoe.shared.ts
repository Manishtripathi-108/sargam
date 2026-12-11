import type {
    LyricBackgroundLine,
    LyricLine,
    LyricsAgent,
    LyricsProviderId,
    LyricsSection,
    LyricsSyncLevel,
    NormalizedLyricsDocument,
} from '../../../types/core/lyrics.model';
import type { KpoeResponse } from '../../../types/lyrics';
import {
    buildNormalizedLyrics,
    markInstrumentalGaps,
    mergeSyllablePiecesToWords,
    parseTtmlTimeMs,
    splitBackgroundVocals,
    type TimedSyllablePiece,
} from '../../../utils/lyrics';
import { createLyricsClient } from '../lyrics.http';
import LYRICS_ROUTES from '../lyrics.routes';
import type { LyricsQuery } from '../lyrics.types';

/* ------------------------------- Constants -------------------------------- */

const KPOE_SOURCE_ORDER = 'apple,lyricsplus,musixmatch,spotify,musixmatch-word';

const client = createLyricsClient({
    browserHeaders: false,
    headers: { Accept: 'application/json' },
});

/* -------------------------------- Helpers --------------------------------- */

function parseKpoeResponse(
    provider: LyricsProviderId,
    data: KpoeResponse,
    query: LyricsQuery
): NormalizedLyricsDocument | null {
    if (!Array.isArray(data.lyrics) || data.lyrics.length === 0) return null;

    const sections: LyricsSection[] = (data.metadata?.songParts ?? [])
        .filter((part): part is { name: string; time: number; duration?: number } => Boolean(part.name))
        .map((part) => {
            const startMs = Math.round(part.time ?? 0);
            const durMs = Math.round(part.duration ?? 0);
            return { name: part.name, start_ms: startMs, end_ms: startMs + durMs };
        });

    const agents: LyricsAgent[] = Object.entries(data.metadata?.agents ?? {}).map(([id, agent]) => ({
        id,
        type: agent.type ?? 'person',
        ...(agent.name ? { name: agent.name } : {}),
    }));

    let hasWords = false;
    let hasSyllables = false;
    const rawLines: LyricLine[] = [];

    for (const row of data.lyrics) {
        if (typeof row.time !== 'number') continue;

        const leadPieces: TimedSyllablePiece[] = [];
        const bgPieces: TimedSyllablePiece[] = [];

        for (const syl of row.syllabus ?? []) {
            if (typeof syl.time !== 'number' || typeof syl.text !== 'string' || !syl.text.trim()) continue;
            const piece: TimedSyllablePiece = {
                text: syl.text,
                startMs: Math.round(syl.time),
                endMs: Math.round(syl.time + (syl.duration ?? 0)),
            };
            (syl.isBackground ? bgPieces : leadPieces).push(piece);
        }

        const leadWords = mergeSyllablePiecesToWords(leadPieces);
        const bgWords = mergeSyllablePiecesToWords(bgPieces);
        const transliteration = row.transliteration?.text?.trim() || undefined;
        const songPartIdx = row.element?.songPartIndex;
        const section =
            typeof songPartIdx === 'number' && songPartIdx >= 0 && songPartIdx < sections.length
                ? sections[songPartIdx].name
                : undefined;

        if (leadWords.length > 0) {
            hasWords = true;
            if (leadWords.some((w) => (w.syllables?.length ?? 0) > 1)) hasSyllables = true;

            const startMs = Math.min(Math.round(row.time), leadWords[0].start_ms);
            const rowEndMs =
                typeof row.duration === 'number' && row.duration > 0 ? Math.round(row.time + row.duration) : null;
            const lastWordEnd = leadWords[leadWords.length - 1].end_ms;
            const background: LyricBackgroundLine | undefined =
                bgWords.length > 0
                    ? {
                          text: bgWords.map((w) => w.text).join(' '),
                          start_ms: bgWords[0].start_ms,
                          end_ms: bgWords[bgWords.length - 1].end_ms,
                          words: bgWords,
                      }
                    : undefined;

            rawLines.push({
                text: leadWords.map((w) => w.text).join(' '),
                start_ms: startMs,
                end_ms: rowEndMs !== null && rowEndMs > lastWordEnd ? rowEndMs : lastWordEnd,
                ...(row.element?.singer ? { singer: row.element.singer } : {}),
                ...(section ? { section } : {}),
                words: leadWords,
                ...(background ? { background } : {}),
                ...(transliteration ? { transliteration } : {}),
            });
            continue;
        }

        const plainLineText = row.text?.trim() ?? '';
        if (!plainLineText) continue;

        const endMs =
            typeof row.duration === 'number' && row.duration > 0 ? Math.round(row.time + row.duration) : undefined;
        rawLines.push({
            text: plainLineText,
            start_ms: Math.round(row.time),
            ...(endMs ? { end_ms: endMs } : {}),
            ...(row.element?.singer ? { singer: row.element.singer } : {}),
            ...(section ? { section } : {}),
            ...(transliteration ? { transliteration } : {}),
        });
    }

    if (rawLines.length === 0) return null;

    rawLines.sort((a, b) => (a.start_ms ?? 0) - (b.start_ms ?? 0));
    const isWordMode = (data.type ?? '').toLowerCase() === 'word';
    const syncLevel: LyricsSyncLevel =
        hasSyllables || (hasWords && isWordMode) ? 'syllable' : hasWords ? 'word' : 'line';

    return buildNormalizedLyrics({
        provider,
        syncLevel,
        lines: markInstrumentalGaps(splitBackgroundVocals(rawLines)),
        metadata: {
            upstream_source: data.metadata?.source,
            title: data.metadata?.title ?? query.title,
            artist: data.metadata?.artist ?? query.artist,
            album: data.metadata?.album ?? query.album,
            duration_ms: parseTtmlTimeMs(data.metadata?.totalDuration) ?? query.durationMs,
            language: data.metadata?.language,
            songwriters: data.metadata?.songWriters,
            agents,
            sections,
        },
    });
}

/**
 * Races configured KPoe v2 mirror URLs in parallel and resolves as soon as any host
 * returns valid non-empty lyrics (cancelling remaining mirrors immediately).
 */
export async function fetchFromKpoeMirrors(
    provider: LyricsProviderId,
    hosts: readonly string[],
    query: LyricsQuery,
    signal?: AbortSignal
): Promise<NormalizedLyricsDocument | null> {
    if (hosts.length === 0 || signal?.aborted) return null;

    const raceController = new AbortController();
    const onParentAbort = () => raceController.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });

    const params: Record<string, string> = {
        title: query.title,
        artist: query.artist,
        source: KPOE_SOURCE_ORDER,
    };
    if (query.durationMs && query.durationMs > 0) params.duration = String(Math.round(query.durationMs / 1_000));
    if (query.album) params.album = query.album;

    try {
        return await Promise.any(
            hosts.map(async (host) => {
                const base = host.replace(/\/$/, '');
                const path =
                    provider === 'lyricsplus' ? LYRICS_ROUTES.LYRICS_PLUS.GET_PATH : LYRICS_ROUTES.KPOE.GET_PATH;
                const res = await client.get<KpoeResponse>(`${base}${path}`, {
                    params,
                    signal: raceController.signal,
                });
                const parsed = res.data ? parseKpoeResponse(provider, res.data, query) : null;
                if (!parsed) throw new Error('Empty KPoe response');
                raceController.abort();
                return parsed;
            })
        );
    } catch {
        return null;
    } finally {
        signal?.removeEventListener('abort', onParentAbort);
    }
}
