import type { LyricLine, LyricsAgent, NormalizedLyricsDocument } from '../../../types/core/lyrics.model';
import { decodeTextEntities } from '../../../utils/common.utils';
import {
    buildNormalizedLyrics,
    markInstrumentalGaps,
    mergeSyllablePiecesToWords,
    parseLrc,
    splitBackgroundVocals,
    type TimedSyllablePiece,
} from '../../../utils/lyrics';

/* ------------------------------- Constants -------------------------------- */

const LYRIC_CONTENT_ATTR_REGEX = /LyricContent="([\s\S]*?)"\s*(?:\/?>|[a-zA-Z]+=)/;
const QRC_LINE_REGEX = /^\[(\d+),(\d+)\](.*)$/;
const QRC_WORD_REGEX = /\((\d+),(\d+)\)/;
const TAG_LINE_REGEX = /^\[[a-zA-Z]+:/;
const PREFIX_COLON_REGEX = /^([^:：]{1,18})[:：]\s*(.*)$/;

const CREDIT_NAMES = new Set([
    '词',
    '作词',
    '曲',
    '作曲',
    '编曲',
    '和声',
    '混音',
    '吉他',
    '制作人',
    '演唱',
    '原唱',
    '翻唱',
    '后期',
    '和音',
    '录音',
    '策划',
    '伴奏',
    '美工',
    '海报',
    '旁白',
    'writtenby',
    'producedby',
    'composedby',
    'arrangedby',
    'mixing',
    'mastering',
    'vocal',
    'vocals',
    'guitar',
    'bass',
    'drums',
    'producer',
    'lyricist',
    'composer',
    'arranger',
]);

/* -------------------------------- Helpers --------------------------------- */

function isMetadataPrefix(name: string): boolean {
    const normalized = name.replace(/\s+/g, '').toLowerCase();
    if (CREDIT_NAMES.has(normalized)) return true;
    return (
        normalized.endsWith('词') || normalized.endsWith('曲') || normalized.endsWith('声') || normalized.endsWith('音')
    );
}

function parseQrcWordPieces(body: string): TimedSyllablePiece[] {
    const pieces: TimedSyllablePiece[] = [];
    let pos = 0;

    while (pos < body.length) {
        const sub = body.slice(pos);
        const parenMatch = sub.match(QRC_WORD_REGEX);
        if (!parenMatch || parenMatch.index === undefined) break;

        const text = sub.slice(0, parenMatch.index);
        const startMs = Number.parseInt(parenMatch[1], 10);
        const durMs = Number.parseInt(parenMatch[2], 10);

        if (text) {
            if (text.trim() === '') {
                pieces.push({ text, startMs: null, endMs: null });
            } else {
                pieces.push({ text, startMs, endMs: startMs + Math.max(0, durMs) });
            }
        }

        pos += parenMatch.index + parenMatch[0].length;
    }

    return pieces;
}

/* -------------------------------- Parser ---------------------------------- */

/**
 * Parses decrypted QQ Music QRC XML (or falls back to LRC) into a normalized document
 * preserving word/syllable timings and multi-vocal singer attribution.
 */
export function parseQQMusicLyrics(
    payload: string,
    meta: {
        providerId: string;
        title?: string;
        artist?: string;
        album?: string;
        durationMs?: number;
    }
): NormalizedLyricsDocument | null {
    let content = payload.trim();
    if (!content) return null;

    if (content.includes('<QrcInfos>') || content.includes('LyricContent=')) {
        const attrMatch = content.match(LYRIC_CONTENT_ATTR_REGEX);
        if (attrMatch) {
            content = decodeTextEntities(attrMatch[1]);
        }
    }

    const qrcLines: Array<{ startMs: number; durMs: number; pieces: TimedSyllablePiece[]; rawText: string }> = [];
    for (const rawRow of content.split('\n')) {
        const trimmed = rawRow.replace(/\r$/, '').trim();
        if (!trimmed || TAG_LINE_REGEX.test(trimmed)) continue;

        const lineMatch = trimmed.match(QRC_LINE_REGEX);
        if (!lineMatch) continue;

        const startMs = Number.parseInt(lineMatch[1], 10);
        const durMs = Number.parseInt(lineMatch[2], 10);
        const pieces = parseQrcWordPieces(lineMatch[3]);
        const rawText = pieces.map((p) => p.text).join('');
        if (!rawText.trim()) continue;

        qrcLines.push({ startMs, durMs, pieces, rawText });
    }

    // Fallback to standard LRC when server returned `[mm:ss.xx]` inside QRC wrapper.
    if (qrcLines.length === 0) {
        const parsedLrc = parseLrc(content);
        if (parsedLrc.lines.length === 0) return null;

        return buildNormalizedLyrics({
            provider: 'qqmusic',
            syncLevel: parsedLrc.hasWordSync ? 'word' : 'line',
            lines: markInstrumentalGaps(splitBackgroundVocals(parsedLrc.lines)),
            lrcText: parsedLrc.hasWordSync ? undefined : content,
            metadata: {
                provider_id: meta.providerId,
                title: parsedLrc.tags.title ?? meta.title,
                artist: parsedLrc.tags.artist ?? meta.artist,
                album: parsedLrc.tags.album ?? meta.album,
                ...(meta.durationMs ? { duration_ms: meta.durationMs } : {}),
            },
        });
    }

    const agentMap = new Map<string, LyricsAgent>();
    const aliases = new Map<string, string>();
    let nextVoiceId = 1;
    let hasSyllables = false;
    const normalizedLines: LyricLine[] = [];

    for (let idx = 0; idx < qrcLines.length; idx++) {
        const entry = qrcLines[idx];
        let pieces = entry.pieces;
        let lineText = entry.rawText.trim();
        let singer: string | undefined;

        const prefixMatch = lineText.match(PREFIX_COLON_REGEX);
        if (prefixMatch) {
            const label = prefixMatch[1].trim();
            if (idx < 6 && isMetadataPrefix(label)) {
                continue;
            }
            if (label.length <= 15 && !isMetadataPrefix(label)) {
                // A singer label may span timed pieces. Trim its characters while keeping the timing of the first sung word.
                const stripLen = lineText.indexOf(prefixMatch[2]);
                let consumed = 0;
                const remaining: TimedSyllablePiece[] = [];
                for (const piece of pieces) {
                    if (consumed + piece.text.length <= stripLen) {
                        consumed += piece.text.length;
                        continue;
                    }
                    if (consumed < stripLen) {
                        const cut = piece.text.slice(stripLen - consumed);
                        consumed = stripLen;
                        if (cut) remaining.push({ ...piece, text: cut });
                        continue;
                    }
                    remaining.push(piece);
                }

                pieces = remaining;
                lineText = prefixMatch[2].trim();
                let alias = aliases.get(label);
                if (!alias) {
                    const upper = label.toUpperCase();
                    const agentType = upper === '合' || upper === 'ALL' || upper === '合唱' ? 'group' : 'person';
                    alias = `v${nextVoiceId}`;
                    nextVoiceId++;
                    aliases.set(label, alias);
                    agentMap.set(alias, { id: alias, type: agentType, name: label });
                }
                singer = alias;
            }
        }

        const words = mergeSyllablePiecesToWords(pieces);
        if (!lineText && words.length === 0) continue;

        if (words.some((w) => (w.syllables?.length ?? 0) > 1)) {
            hasSyllables = true;
        }

        const startMs = words[0]?.start_ms ?? entry.startMs;
        const endMs =
            words.length > 0
                ? Math.max(entry.startMs + entry.durMs, words[words.length - 1].end_ms)
                : entry.startMs + entry.durMs;

        normalizedLines.push({
            text: words.length > 0 ? words.map((w) => w.text).join(' ') : lineText,
            start_ms: startMs,
            ...(endMs > startMs ? { end_ms: endMs } : {}),
            ...(singer ? { singer } : {}),
            ...(words.length > 0 ? { words } : {}),
        });
    }

    if (normalizedLines.length === 0) return null;

    normalizedLines.sort((a, b) => (a.start_ms ?? 0) - (b.start_ms ?? 0));
    const hasWords = normalizedLines.some((l) => Boolean(l.words?.length));

    return buildNormalizedLyrics({
        provider: 'qqmusic',
        syncLevel: hasSyllables ? 'syllable' : hasWords ? 'word' : 'line',
        lines: markInstrumentalGaps(splitBackgroundVocals(normalizedLines)),
        metadata: {
            provider_id: meta.providerId,
            ...(meta.title ? { title: meta.title } : {}),
            ...(meta.artist ? { artist: meta.artist } : {}),
            ...(meta.album ? { album: meta.album } : {}),
            ...(meta.durationMs ? { duration_ms: meta.durationMs } : {}),
            ...(agentMap.size > 0 ? { agents: Array.from(agentMap.values()) } : {}),
        },
    });
}
