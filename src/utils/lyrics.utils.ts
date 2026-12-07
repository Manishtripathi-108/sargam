import type {
    LyricBackgroundLine,
    LyricLine,
    LyricSyllable,
    LyricWord,
    Lyrics,
    LyricsAgent,
    LyricsFormats,
    LyricsMetadata,
    LyricsProviderId,
    LyricsSection,
    LyricsSyncType,
    LyricsTranslationTrack,
} from '../types/core/lyrics.model';

/* ------------------------------- Constants -------------------------------- */

const MIN_INSTRUMENTAL_GAP_MS = 4_000;
const FINAL_WORD_TAIL_MS = 800;

const LRC_TIMESTAMP_REGEX = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const LRC_META_TAG_REGEX = /^\[([a-z]+):([^\]]*)\]$/i;
const ELRC_WORD_REGEX = /<(\d{1,3}):(\d{2})[.:](\d{2,3})>/g;
const RTL_SCRIPT_REGEX = /[\u0590-\u05FF\u0600-\u06FF\u0700-\u074F\u0750-\u077F\u0780-\u07BF\u08A0-\u08FF]/;
const TRACK_NOISE_REGEX =
    /\s*(?:\(|\[)(official|video|audio|lyrics?|visualizer|hd|hq|4k|remaster\w*|live|version|feat\.?|ft\.?|from\s+["']?[^)\]]*["']?)[^)\]]*(?:\)|\])/gi;
const HYPHEN_SUFFIX_NOISE_REGEX = /\s+-\s+(remaster\w*|live|radio edit|acoustic|instrumental|version.*)$/i;

/* ----------------------------- Text & Timing ------------------------------ */

/**
 * Decodes common HTML and XML character entities safely in a single pass.
 * Decodes `&amp;` last so inputs such as `&amp;#x27;` are not double-decoded.
 *
 * @example
 * decodeEntities("don&#x27;t &amp; won&#39;t") // "don't & won't"
 */
export function decodeEntities(text: string): string {
    if (!text.includes('&')) return text;

    return text
        .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
        .replace(/&apos;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&nbsp;/g, ' ')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
}

/**
 * Detects whether text contains RTL scripts (Arabic, Hebrew, Syriac, or Thaana).
 */
export function detectRtl(text: string): boolean {
    return RTL_SCRIPT_REGEX.test(text);
}

/**
 * Parses fractional sub-seconds from 1, 2, or 3 digits into milliseconds.
 */
function parseFractionalMs(fraction: string | undefined): number {
    if (!fraction) return 0;
    if (fraction.length === 1) return Number.parseInt(fraction, 10) * 100;
    if (fraction.length === 2) return Number.parseInt(fraction, 10) * 10;
    return Number.parseInt(fraction.slice(0, 3), 10);
}

/**
 * Parses an LRC timestamp body (`mm:ss`, `mm:ss.xx`, `mm:ss.xxx`) to milliseconds.
 *
 * @example
 * parseLrcTimestampMs('01:23.45') // 83450
 */
export function parseLrcTimestampMs(timestamp: string): number | null {
    const match = timestamp.trim().match(/^(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?$/);
    if (!match) return null;

    const minutes = Number.parseInt(match[1], 10);
    const seconds = Number.parseInt(match[2], 10);
    const ms = parseFractionalMs(match[3]);
    return minutes * 60_000 + seconds * 1_000 + ms;
}

/**
 * Parses TTML clock expressions (`27.395`, `1:05.20`, `1:02:03.4`, `900ms`, `12s`) to milliseconds.
 *
 * @example
 * parseTtmlTimeMs('1:05.20') // 65200
 */
export function parseTtmlTimeMs(value: string | null | undefined): number | null {
    const raw = value?.trim();
    if (!raw) return null;

    if (raw.endsWith('ms')) {
        const ms = Number(raw.slice(0, -2));
        return Number.isFinite(ms) ? Math.round(ms) : null;
    }

    const stripped = raw.endsWith('s') ? raw.slice(0, -1) : raw;
    const parts = stripped.split(':').map((part) => Number(part));
    if (parts.some((n) => !Number.isFinite(n))) return null;

    if (parts.length === 1) return Math.round(parts[0] * 1_000);
    if (parts.length === 2) return Math.round((parts[0] * 60 + parts[1]) * 1_000);
    if (parts.length === 3) return Math.round((parts[0] * 3_600 + parts[1] * 60 + parts[2]) * 1_000);
    return null;
}

/**
 * Formats milliseconds as a standard `[mm:ss.xx]` or 3-digit `<mm:ss.xxx>` timestamp.
 */
export function formatTimestamp(ms: number, kind: 'lrc' | 'elrc' = 'lrc'): string {
    const clamped = Math.max(0, Math.round(ms));
    const totalSeconds = Math.floor(clamped / 1_000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;

    if (kind === 'elrc') {
        const millis = clamped % 1_000;
        return `<${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}>`;
    }

    const centis = Math.floor((clamped % 1_000) / 10);
    return `[${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centis).padStart(2, '0')}]`;
}

/* ----------------------------- Matching Helpers --------------------------- */

/**
 * Strips common parenthetical/remaster noise tags from track titles for fallback lookups.
 *
 * @example
 * simplifyTrackName('Blinding Lights (Remastered 2020) - Radio Edit') // 'Blinding Lights'
 */
export function simplifyTrackName(name: string): string {
    return name.replace(TRACK_NOISE_REGEX, '').replace(HYPHEN_SUFFIX_NOISE_REGEX, '').trim() || name.trim();
}

/**
 * Scores a candidate track against target query metadata (`title`, optional `artist`, optional `duration_ms`).
 */
export function scoreTrackMatch(params: {
    candidateTitle: string;
    candidateArtist?: string | null;
    candidateDurationMs?: number | null;
    queryTitle: string;
    queryArtist?: string | null;
    queryDurationMs?: number | null;
}): number {
    let score = 0;
    const candTitle = params.candidateTitle.trim().toLowerCase();
    const wantTitle = params.queryTitle.trim().toLowerCase();

    if (candTitle === wantTitle) {
        score += 80;
    } else if (simplifyTrackName(candTitle) === simplifyTrackName(wantTitle)) {
        score += 65;
    } else if (candTitle.includes(wantTitle) || wantTitle.includes(candTitle)) {
        score += 40;
    }

    const candArtist = (params.candidateArtist ?? '').trim().toLowerCase();
    const wantArtist = (params.queryArtist ?? '').trim().toLowerCase();
    if (wantArtist && candArtist) {
        if (candArtist === wantArtist) {
            score += 50;
        } else if (candArtist.includes(wantArtist) || wantArtist.includes(candArtist)) {
            score += 40;
        }
    }

    if (
        params.queryDurationMs &&
        params.queryDurationMs > 0 &&
        params.candidateDurationMs &&
        params.candidateDurationMs > 0
    ) {
        const deltaSec = Math.abs(params.candidateDurationMs - params.queryDurationMs) / 1_000;
        if (deltaSec <= 2) score += 30;
        else if (deltaSec <= 5) score += 15;
        else if (deltaSec <= 10) score += 5;
        else score -= Math.min(40, deltaSec);
    }

    return score;
}

/* --------------------------- Post-Processing ------------------------------ */

function findBalancedTrailingBracketStart(text: string): number | null {
    if (!text.endsWith(')')) return null;

    let depth = 0;
    for (let i = text.length - 1; i >= 0; i--) {
        const ch = text[i];
        if (ch === ')') {
            depth++;
        } else if (ch === '(') {
            depth--;
            if (depth === 0) {
                return i > 0 ? i : null;
            }
        }
    }

    return null;
}

function indexOfWordAtOffset(words: readonly LyricWord[], offset: number): number | null {
    let cursor = 0;
    for (let i = 0; i < words.length; i++) {
        if (cursor === offset) return i;
        if (cursor > offset) return null;
        cursor += words[i].text.length + 1;
    }
    return null;
}

/**
 * Extracts trailing parenthetical backing vocals (e.g. `Hey (ooh)`) into `line.background`
 * when an explicit background vocal track is not already present.
 */
export function splitBackgroundVocals(lines: readonly LyricLine[]): LyricLine[] {
    return lines.map((line) => {
        if (line.background || line.is_instrumental || !line.text) return line;

        const open = findBalancedTrailingBracketStart(line.text);
        if (open === null) return line;

        const lead = line.text.slice(0, open).trimEnd();
        const backingText = line.text.slice(open).trim();
        if (!lead || !/[\p{L}\p{N}]/u.test(backingText)) return line;

        if (!line.words || line.words.length === 0) {
            return {
                ...line,
                text: lead,
                background: {
                    text: backingText,
                    start_ms: line.start_ms,
                    end_ms: line.end_ms,
                },
            };
        }

        const splitIdx = indexOfWordAtOffset(line.words, open);
        if (splitIdx === null || splitIdx <= 0) return line;

        const leadWords = line.words.slice(0, splitIdx);
        const backingWords = line.words.slice(splitIdx);
        return {
            ...line,
            text: lead,
            words: leadWords,
            background: {
                text: backingText,
                start_ms: backingWords[0].start_ms,
                end_ms: backingWords[backingWords.length - 1].end_ms,
                words: backingWords,
            },
        };
    });
}

function lineEffectiveEndMs(line: LyricLine): number | null {
    const bgEnd = line.background?.end_ms ?? null;
    const leadEnd = line.words && line.words.length > 0 ? line.words[line.words.length - 1].end_ms : line.end_ms;

    if (leadEnd === null) return bgEnd;
    if (bgEnd === null) return leadEnd;
    return Math.max(leadEnd, bgEnd);
}

/**
 * Inserts instrumental break markers (`is_instrumental: true`, `text: ''`) for long
 * intro lead-ins or verified silences between lines with known end timings.
 */
export function markInstrumentalGaps(lines: readonly LyricLine[], minGapMs = MIN_INSTRUMENTAL_GAP_MS): LyricLine[] {
    if (lines.length === 0) return [];

    const out: LyricLine[] = [];
    const first = lines[0];
    if (!first.is_instrumental && first.start_ms !== null && first.start_ms >= minGapMs) {
        out.push({ text: '', start_ms: 0, end_ms: first.start_ms, is_instrumental: true });
    }

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        out.push(line);

        if (i + 1 >= lines.length) continue;
        const next = lines[i + 1];
        const endMs = lineEffectiveEndMs(line);
        if (endMs === null || line.start_ms === null || next.start_ms === null) continue;

        const silence = next.start_ms - endMs;
        if (silence >= minGapMs && endMs > line.start_ms) {
            out.push({ text: '', start_ms: endMs, end_ms: next.start_ms, is_instrumental: true });
        }
    }

    return out;
}

/* ----------------------------- LRC & ELRC Parsers ------------------------- */

export type ParsedLrcResult = {
    lines: LyricLine[];
    hasWordSync: boolean;
    tags: {
        title?: string;
        artist?: string;
        album?: string;
    };
};

type WordRun = { startMs: number; text: string };

function parseWordRunsFromBody(body: string): WordRun[] {
    ELRC_WORD_REGEX.lastIndex = 0;
    const marks = Array.from(body.matchAll(ELRC_WORD_REGEX));
    if (marks.length === 0) return [];

    const runs: WordRun[] = [];
    for (let i = 0; i < marks.length; i++) {
        const m = marks[i];
        const startMs =
            Number.parseInt(m[1], 10) * 60_000 + Number.parseInt(m[2], 10) * 1_000 + parseFractionalMs(m[3]);
        const endIndex = i + 1 < marks.length ? (marks[i + 1].index ?? body.length) : body.length;
        const rawSlice = body.slice((m.index ?? 0) + m[0].length, endIndex);
        runs.push({ startMs, text: decodeEntities(rawSlice) });
    }

    return runs;
}

function finalizeWordRuns(runs: WordRun[], fallbackLineEndMs: number | null): LyricWord[] {
    if (runs.length === 0) return [];

    const words: LyricWord[] = [];
    for (let i = 0; i < runs.length; i++) {
        const token = runs[i].text.trim();
        if (!token) continue;

        const nextStart = i + 1 < runs.length ? runs[i + 1].startMs : null;
        const endMs = nextStart ?? fallbackLineEndMs ?? runs[i].startMs + FINAL_WORD_TAIL_MS;
        words.push({
            text: token,
            start_ms: runs[i].startMs,
            end_ms: Math.max(runs[i].startMs, endMs),
        });
    }

    return words;
}

function splitSingerPrefix(text: string): { singer: string | null; cleanText: string } {
    const match = text.match(/^(v\d+):\s*(.*)$/i);
    if (!match) return { singer: null, cleanText: text };
    return { singer: match[1], cleanText: match[2] };
}

/**
 * Parses standard LRC (`[mm:ss.xx]line`) and enhanced A2 LRC (`<mm:ss.xx>word`),
 * preserving multi-timestamp lines, ID tags, `[bg: ...]` sub-lines, and instrumental breaks.
 */
export function parseLrc(rawLrc: string): ParsedLrcResult {
    const tags: ParsedLrcResult['tags'] = {};
    const rawEntries: Array<{
        startMs: number;
        text: string;
        runs: WordRun[];
        singer: string | null;
        isBgLine: boolean;
    }> = [];

    for (const rawLine of rawLrc.split('\n')) {
        const trimmed = rawLine.replace(/\r$/, '').trim();
        if (!trimmed) continue;

        if (trimmed.startsWith('[bg:') && trimmed.endsWith(']')) {
            const inner = trimmed.slice(4, -1).trim();
            const runs = parseWordRunsFromBody(inner);
            const clean = decodeEntities(inner.replace(ELRC_WORD_REGEX, '')).trim();
            if (clean) {
                rawEntries.push({
                    startMs: runs[0]?.startMs ?? 0,
                    text: clean,
                    runs,
                    singer: null,
                    isBgLine: true,
                });
            }
            continue;
        }

        const metaMatch = trimmed.match(LRC_META_TAG_REGEX);
        if (metaMatch && !/^\d/.test(metaMatch[1])) {
            const tagName = metaMatch[1].toLowerCase();
            const tagVal = decodeEntities(metaMatch[2].trim());
            if (tagName === 'ti' && tagVal) tags.title = tagVal;
            else if (tagName === 'ar' && tagVal) tags.artist = tagVal;
            else if (tagName === 'al' && tagVal) tags.album = tagVal;
            continue;
        }

        LRC_TIMESTAMP_REGEX.lastIndex = 0;
        const stamps = Array.from(trimmed.matchAll(LRC_TIMESTAMP_REGEX));
        if (stamps.length === 0) continue;

        const lastStamp = stamps[stamps.length - 1];
        const body = trimmed.slice((lastStamp.index ?? 0) + lastStamp[0].length);
        const { singer, cleanText } = splitSingerPrefix(body);
        const runs = parseWordRunsFromBody(cleanText);
        const text = decodeEntities(cleanText.replace(ELRC_WORD_REGEX, '')).trim();

        for (const stamp of stamps) {
            const startMs =
                Number.parseInt(stamp[1], 10) * 60_000 +
                Number.parseInt(stamp[2], 10) * 1_000 +
                parseFractionalMs(stamp[3]);
            rawEntries.push({
                startMs,
                text,
                runs,
                singer,
                isBgLine: false,
            });
        }
    }

    const leadEntries = rawEntries.filter((e) => !e.isBgLine).sort((a, b) => a.startMs - b.startMs);

    const parsedLines: LyricLine[] = [];
    let hasWordSync = false;

    for (let i = 0; i < leadEntries.length; i++) {
        const entry = leadEntries[i];
        const nextEntry = i + 1 < leadEntries.length ? leadEntries[i + 1] : null;

        if (!entry.text) {
            const silence = nextEntry ? nextEntry.startMs - entry.startMs : MIN_INSTRUMENTAL_GAP_MS;
            if (!nextEntry || silence >= MIN_INSTRUMENTAL_GAP_MS) {
                parsedLines.push({
                    text: '',
                    start_ms: entry.startMs,
                    end_ms: nextEntry ? nextEntry.startMs : null,
                    is_instrumental: true,
                });
            }
            continue;
        }

        const words = finalizeWordRuns(entry.runs, nextEntry ? nextEntry.startMs : null);
        if (words.length > 0) hasWordSync = true;

        parsedLines.push({
            text: words.length > 0 ? words.map((w) => w.text).join(' ') : entry.text,
            start_ms: words.length > 0 ? Math.min(entry.startMs, words[0].start_ms) : entry.startMs,
            end_ms: words.length > 0 ? words[words.length - 1].end_ms : null,
            singer: entry.singer,
            ...(words.length > 0 ? { words } : {}),
        });
    }

    // Attach any standalone `[bg: ...]` lines parsed from multi-line enhanced LRC.
    const bgEntries = rawEntries.filter((e) => e.isBgLine);
    for (const bg of bgEntries) {
        const owner =
            [...parsedLines]
                .reverse()
                .find((line) => !line.is_instrumental && !line.background && (line.start_ms ?? 0) <= bg.startMs) ??
            parsedLines.find((line) => !line.is_instrumental && !line.background);
        if (!owner) continue;

        const words = finalizeWordRuns(bg.runs, null);
        owner.background = {
            text: words.length > 0 ? words.map((w) => w.text).join(' ') : bg.text,
            start_ms: words[0]?.start_ms ?? owner.start_ms,
            end_ms: words.length > 0 ? words[words.length - 1].end_ms : owner.end_ms,
            ...(words.length > 0 ? { words } : {}),
        };
    }

    const withIntro =
        parsedLines.length > 0 &&
        !parsedLines[0].is_instrumental &&
        parsedLines[0].start_ms !== null &&
        parsedLines[0].start_ms >= MIN_INSTRUMENTAL_GAP_MS
            ? [{ text: '', start_ms: 0, end_ms: parsedLines[0].start_ms, is_instrumental: true }, ...parsedLines]
            : parsedLines;

    return { lines: withIntro, hasWordSync, tags };
}

/**
 * Parses strictly Enhanced A2 LRC (`<mm:ss.xx>word`), returning `null` if no word-level timestamps exist.
 */
export function parseEnhancedLrc(rawElrc: string): ParsedLrcResult | null {
    const parsed = parseLrc(rawElrc);
    return parsed.hasWordSync && parsed.lines.length > 0 ? parsed : null;
}

/* ------------------------------- Plain Parser ----------------------------- */

/**
 * Splits plain unsynced lyrics text into normalized `LyricLine` items.
 */
export function parsePlainLyrics(plainText: string): LyricLine[] {
    const lines = decodeEntities(plainText)
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n\n')
        .replace(/<[^>]+>/g, '')
        .split('\n')
        .map((line) => line.trim());

    while (lines.length > 0 && lines[0] === '') lines.shift();
    while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();

    return lines
        .filter((line) => line.length > 0)
        .map((text) => ({
            text,
            start_ms: null,
            end_ms: null,
        }));
}

/* ------------------------------- TTML Parser ------------------------------ */

type XmlTextNode = { kind: 'text'; value: string };
type XmlElementNode = {
    kind: 'element';
    tag: string;
    attrs: Record<string, string>;
    children: XmlNode[];
};
type XmlNode = XmlTextNode | XmlElementNode;

function parseXmlAttributes(rawAttrs: string): Record<string, string> {
    const attrs: Record<string, string> = {};
    const attrRegex = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let match: RegExpExecArray | null;
    while ((match = attrRegex.exec(rawAttrs)) !== null) {
        attrs[match[1]] = decodeEntities(match[2] ?? match[3] ?? '');
    }
    return attrs;
}

function getAttrBySuffix(attrs: Record<string, string>, suffix: string): string | undefined {
    if (attrs[suffix] !== undefined) return attrs[suffix];
    for (const [key, val] of Object.entries(attrs)) {
        if (key.endsWith(`:${suffix}`)) return val;
    }
    return undefined;
}

/**
 * Strict lightweight XML tree builder for Apple Music TTML documents.
 * Returns `null` on empty input or unclosed/mismatched tags.
 */
function parseXmlTree(xml: string): XmlElementNode | null {
    const trimmed = xml.trim();
    if (!trimmed) return null;

    const root: XmlElementNode = { kind: 'element', tag: '__root__', attrs: {}, children: [] };
    const stack: XmlElementNode[] = [root];

    const tokenRegex = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<([^>]+)>|([^<]+)/g;
    let match: RegExpExecArray | null;

    while ((match = tokenRegex.exec(trimmed)) !== null) {
        const tagBody = match[1];
        const textBody = match[2];

        if (textBody !== undefined) {
            stack[stack.length - 1].children.push({ kind: 'text', value: decodeEntities(textBody) });
            continue;
        }

        if (!tagBody) continue;
        const rawTag = tagBody.trim();
        if (!rawTag) continue;

        if (rawTag.startsWith('/')) {
            const closeName = rawTag.slice(1).trim();
            const popped = stack.pop();
            if (!popped || popped.tag !== closeName) return null;
            continue;
        }

        const selfClosing = rawTag.endsWith('/');
        const cleanBody = selfClosing ? rawTag.slice(0, -1).trim() : rawTag;
        const spaceIdx = cleanBody.search(/\s/);
        const tagName = spaceIdx === -1 ? cleanBody : cleanBody.slice(0, spaceIdx);
        const attrRaw = spaceIdx === -1 ? '' : cleanBody.slice(spaceIdx + 1);

        const node: XmlElementNode = {
            kind: 'element',
            tag: tagName,
            attrs: parseXmlAttributes(attrRaw),
            children: [],
        };

        stack[stack.length - 1].children.push(node);
        if (!selfClosing) {
            stack.push(node);
        }
    }

    if (stack.length !== 1) return null;
    return root.children.find((child): child is XmlElementNode => child.kind === 'element') ?? null;
}

function collectText(node: XmlNode): string {
    if (node.kind === 'text') return node.value;
    return node.children.map(collectText).join('');
}

function findElements(node: XmlElementNode, localName: string): XmlElementNode[] {
    const out: XmlElementNode[] = [];
    const visit = (cur: XmlElementNode) => {
        const curLocal = cur.tag.includes(':') ? cur.tag.split(':')[1] : cur.tag;
        if (curLocal === localName) out.push(cur);
        for (const child of cur.children) {
            if (child.kind === 'element') visit(child);
        }
    };
    visit(node);
    return out;
}

/** Syllable or untimed whitespace/punctuation token merged into words by {@link mergeSyllablePiecesToWords}. */
export type TimedSyllablePiece = { text: string; startMs: number | null; endMs: number | null };

function hasTimedDescendant(el: XmlElementNode): boolean {
    for (const child of el.children) {
        if (child.kind !== 'element') continue;
        if (child.attrs.begin || hasTimedDescendant(child)) return true;
    }
    return false;
}

function collectParagraphPieces(
    node: XmlElementNode,
    lead: TimedSyllablePiece[],
    backing: TimedSyllablePiece[],
    extras: { translations: string[]; transliterations: string[] },
    insideBacking = false
): void {
    for (const child of node.children) {
        if (child.kind === 'text') {
            if (child.value) {
                (insideBacking ? backing : lead).push({ text: child.value, startMs: null, endMs: null });
            }
            continue;
        }

        const role = getAttrBySuffix(child.attrs, 'role') ?? '';
        if (role === 'x-translation') {
            const t = collectText(child).trim();
            if (t) extras.translations.push(t);
            continue;
        }
        if (role === 'x-roman') {
            const t = collectText(child).trim();
            if (t) extras.transliterations.push(t);
            continue;
        }

        const isBacking = insideBacking || role === 'x-bg';
        const begin = parseTtmlTimeMs(child.attrs.begin);
        const end = parseTtmlTimeMs(child.attrs.end);

        if (begin !== null && end !== null && !hasTimedDescendant(child)) {
            (isBacking ? backing : lead).push({
                text: collectText(child),
                startMs: begin,
                endMs: Math.max(begin, end),
            });
        } else {
            collectParagraphPieces(child, lead, backing, extras, isBacking);
        }
    }
}

/**
 * Merges timed syllable spans into whole words at whitespace boundaries while
 * keeping sub-word syllable spans attached on `word.syllables`.
 */
export function mergeSyllablePiecesToWords(pieces: TimedSyllablePiece[]): LyricWord[] {
    const words: LyricWord[] = [];
    let currentSyllables: LyricSyllable[] = [];
    let buffer = '';
    let wordStart = 0;
    let wordEnd = 0;
    let timed = false;

    const flush = () => {
        const text = buffer.trim();
        buffer = '';
        if (text && timed) {
            words.push({
                text,
                start_ms: wordStart,
                end_ms: Math.max(wordStart, wordEnd),
                ...(currentSyllables.length > 1 ? { syllables: currentSyllables } : {}),
            });
        }
        currentSyllables = [];
        timed = false;
    };

    for (const piece of pieces) {
        if (piece.startMs === null || piece.endMs === null) {
            if (piece.text.trim() === '') {
                flush();
            } else if (timed) {
                buffer += piece.text;
            }
            continue;
        }

        const cleanPiece = piece.text.trim();
        if (!cleanPiece) continue;

        if (/^\s/.test(piece.text)) flush();
        if (!buffer) wordStart = piece.startMs;

        buffer += cleanPiece;
        wordEnd = piece.endMs;
        timed = true;
        currentSyllables.push({
            text: cleanPiece,
            start_ms: piece.startMs,
            end_ms: piece.endMs,
        });

        if (/\s$/.test(piece.text)) flush();
    }

    flush();
    return words;
}

export type ParsedTtmlResult = {
    lines: LyricLine[];
    syncType: LyricsSyncType;
    language: string | null;
    durationMs: number | null;
    songwriters: string[];
    agents: LyricsAgent[];
    sections: LyricsSection[];
    translations: LyricsTranslationTrack[];
    hasTransliteration: boolean;
};

/**
 * Parses an Apple Music TTML XML payload into structured {@link LyricLine} items and rich metadata.
 * Returns `null` if XML is invalid or yields no lines.
 */
export function parseTtml(ttmlXml: string): ParsedTtmlResult | null {
    const root = parseXmlTree(ttmlXml);
    if (!root) return null;

    const rootLocal = root.tag.includes(':') ? root.tag.split(':')[1] : root.tag;
    if (rootLocal !== 'tt') return null;

    const language = getAttrBySuffix(root.attrs, 'lang') ?? null;
    const timingAttr = (getAttrBySuffix(root.attrs, 'timing') ?? '').toLowerCase();

    const bodyEl = findElements(root, 'body')[0];
    const durationMs = bodyEl ? parseTtmlTimeMs(bodyEl.attrs.dur) : null;

    const agents: LyricsAgent[] = findElements(root, 'agent').map((agentEl) => {
        const nameEl = findElements(agentEl, 'name')[0];
        const id = getAttrBySuffix(agentEl.attrs, 'id') ?? '';
        return {
            id,
            type: agentEl.attrs.type ?? 'person',
            name: nameEl ? collectText(nameEl).trim() || null : null,
        };
    });

    const songwriters = findElements(root, 'songwriter')
        .map((el) => collectText(el).trim())
        .filter(Boolean);

    const translationMap = new Map<string, string>();
    const translations: LyricsTranslationTrack[] = [];
    for (const trEl of findElements(root, 'translation')) {
        const lang = getAttrBySuffix(trEl.attrs, 'lang') ?? language ?? 'unknown';
        const trLines: LyricsTranslationTrack['lines'] = [];
        const textNodes = findElements(trEl, 'text');
        textNodes.forEach((txtEl, idx) => {
            const text = collectText(txtEl).trim();
            const key = txtEl.attrs.for ?? null;
            if (!text) return;
            trLines.push({ key, line_index: idx, text });
            if (key && !translationMap.has(key)) {
                translationMap.set(key, text);
            }
        });
        if (trLines.length > 0) {
            translations.push({ language: lang, type: trEl.attrs.type ?? null, lines: trLines });
        }
    }

    const translitMap = new Map<string, string>();
    for (const trEl of findElements(root, 'transliteration')) {
        for (const txtEl of findElements(trEl, 'text')) {
            const key = txtEl.attrs.for;
            const text = collectText(txtEl).trim();
            if (key && text && !translitMap.has(key)) {
                translitMap.set(key, text);
            }
        }
    }

    const sections: LyricsSection[] = [];
    const lines: LyricLine[] = [];
    let anyWordSync = false;
    let anySyllableSplit = false;
    let anyInlineTranslit = false;

    const parseParagraph = (pEl: XmlElementNode, sectionName: string | null) => {
        const leadPieces: TimedSyllablePiece[] = [];
        const backingPieces: TimedSyllablePiece[] = [];
        const extras = { translations: [] as string[], transliterations: [] as string[] };

        collectParagraphPieces(pEl, leadPieces, backingPieces, extras);

        const words = mergeSyllablePiecesToWords(leadPieces);
        const backingWords = mergeSyllablePiecesToWords(backingPieces);
        const lineKey = getAttrBySuffix(pEl.attrs, 'key') ?? null;
        const singer = getAttrBySuffix(pEl.attrs, 'agent') ?? null;

        const translation =
            (lineKey ? translationMap.get(lineKey) : undefined) ?? (extras.translations.join(' ') || null);
        const transliteration =
            (lineKey ? translitMap.get(lineKey) : undefined) ?? (extras.transliterations.join(' ') || null);
        if (transliteration) anyInlineTranslit = true;

        const pBegin = parseTtmlTimeMs(pEl.attrs.begin);
        const pEnd = parseTtmlTimeMs(pEl.attrs.end);

        if (words.length === 0) {
            const rawText = leadPieces
                .map((p) => p.text)
                .join('')
                .replace(/\s+/g, ' ')
                .trim();
            if (pBegin === null || !rawText) return;
            lines.push({
                text: rawText,
                start_ms: pBegin,
                end_ms: pEnd !== null && pEnd > pBegin ? pEnd : null,
                singer,
                section: sectionName,
                translation,
                transliteration,
            });
            return;
        }

        anyWordSync = true;
        if (words.some((w) => (w.syllables?.length ?? 0) > 1)) {
            anySyllableSplit = true;
        }

        const startMs = pBegin !== null && pBegin < words[0].start_ms ? pBegin : words[0].start_ms;
        const endMs = words[words.length - 1].end_ms;
        const background: LyricBackgroundLine | null =
            backingWords.length > 0
                ? {
                      text: backingWords.map((w) => w.text).join(' '),
                      start_ms: backingWords[0].start_ms,
                      end_ms: backingWords[backingWords.length - 1].end_ms,
                      words: backingWords,
                  }
                : null;

        lines.push({
            text: words.map((w) => w.text).join(' '),
            start_ms: startMs,
            end_ms: pEnd !== null && pEnd > endMs ? pEnd : endMs,
            singer,
            section: sectionName,
            words,
            background,
            translation,
            transliteration,
        });
    };

    const divs = bodyEl ? findElements(bodyEl, 'div') : findElements(root, 'div');
    if (divs.length > 0) {
        for (const divEl of divs) {
            const sectionName = getAttrBySuffix(divEl.attrs, 'songPart') ?? null;
            const divStart = parseTtmlTimeMs(divEl.attrs.begin);
            const divEnd = parseTtmlTimeMs(divEl.attrs.end);
            if (sectionName && divStart !== null && divEnd !== null) {
                sections.push({ name: sectionName, start_ms: divStart, end_ms: divEnd });
            }
            for (const pEl of findElements(divEl, 'p')) {
                parseParagraph(pEl, sectionName);
            }
        }
    } else {
        for (const pEl of findElements(root, 'p')) {
            parseParagraph(pEl, null);
        }
    }

    if (lines.length === 0) return null;

    lines.sort((a, b) => (a.start_ms ?? 0) - (b.start_ms ?? 0));
    const withGaps = markInstrumentalGaps(lines);

    const syncType: LyricsSyncType =
        anySyllableSplit || (anyWordSync && timingAttr === 'word') ? 'syllable' : anyWordSync ? 'word' : 'line';

    return {
        lines: withGaps,
        syncType,
        language,
        durationMs,
        songwriters,
        agents,
        sections,
        translations,
        hasTransliteration: anyInlineTranslit || translitMap.size > 0,
    };
}

/* ------------------------- LRCLIB v1 YAML Parser -------------------------- */

function unquoteYamlScalar(raw: string): string {
    const trimmed = raw.trim();
    if (trimmed.length >= 2) {
        const quote = trimmed[0];
        if ((quote === '"' || quote === "'") && trimmed[trimmed.length - 1] === quote) {
            return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\'/g, "'").replace(/\\\\/g, '\\');
        }
    }
    return trimmed;
}

type RawLrcLibFileWord = { text: string; startMs: number; endMs: number };
type RawLrcLibFileLine = { text: string; startMs: number; endMs: number; words: RawLrcLibFileWord[] };

/**
 * Parses LRCLIB's `version: "1.0"` YAML `lyricsfile` word/syllable payload into {@link LyricLine}s.
 */
export function parseLrcLibFile(lyricsfile: string): {
    lines: LyricLine[];
    durationMs: number | null;
    syllableSynced: boolean;
} | null {
    if (!lyricsfile || !lyricsfile.includes('lines:')) return null;

    let durationMs: number | null = null;
    const rawLines: RawLrcLibFileLine[] = [];
    let currentLine: RawLrcLibFileLine | null = null;
    let currentWord: RawLrcLibFileWord | null = null;
    let inLines = false;
    let inWords = false;

    const flushWord = () => {
        if (currentWord && currentLine && currentWord.text) {
            currentLine.words.push(currentWord);
        }
        currentWord = null;
    };

    const flushLine = () => {
        flushWord();
        if (currentLine) {
            rawLines.push(currentLine);
        }
        currentLine = null;
    };

    for (const rawRow of lyricsfile.split('\n')) {
        const line = rawRow.replace(/\r$/, '');
        const trimmed = line.trim();
        if (!trimmed) continue;

        if (trimmed === 'lines:') {
            inLines = true;
            inWords = false;
            continue;
        }

        if (!inLines) {
            if (trimmed.startsWith('duration_ms:')) {
                const dur = Number(trimmed.slice('duration_ms:'.length).trim());
                if (Number.isFinite(dur) && dur > 0) durationMs = Math.round(dur);
            }
            continue;
        }

        if (line.startsWith('- text:')) {
            flushLine();
            inWords = false;
            currentLine = {
                text: unquoteYamlScalar(line.slice('- text:'.length)),
                startMs: 0,
                endMs: 0,
                words: [],
            };
            continue;
        }

        if (!currentLine) continue;

        if (trimmed === 'words:') {
            inWords = true;
            continue;
        }

        if (inWords) {
            if (trimmed.startsWith('- text:')) {
                flushWord();
                currentWord = {
                    text: unquoteYamlScalar(trimmed.slice('- text:'.length)),
                    startMs: 0,
                    endMs: 0,
                };
            } else if (currentWord && trimmed.startsWith('start_ms:')) {
                currentWord.startMs = Number(trimmed.slice('start_ms:'.length).trim()) || 0;
            } else if (currentWord && trimmed.startsWith('end_ms:')) {
                currentWord.endMs = Number(trimmed.slice('end_ms:'.length).trim()) || currentWord.startMs;
            }
            continue;
        }

        if (trimmed.startsWith('start_ms:')) {
            currentLine.startMs = Number(trimmed.slice('start_ms:'.length).trim()) || 0;
        } else if (trimmed.startsWith('end_ms:')) {
            currentLine.endMs = Number(trimmed.slice('end_ms:'.length).trim()) || currentLine.startMs;
        }
    }

    flushLine();
    if (rawLines.length === 0) return null;

    let syllableSynced = false;
    const lines: LyricLine[] = rawLines.map((rl) => {
        const pieces: TimedSyllablePiece[] = rl.words.map((w) => ({
            text: w.text,
            startMs: w.startMs,
            endMs: w.endMs,
        }));
        const words = mergeSyllablePiecesToWords(pieces);
        if (words.some((w) => (w.syllables?.length ?? 0) > 1)) {
            syllableSynced = true;
        }

        return {
            text: rl.text.trim() || words.map((w) => w.text).join(' '),
            start_ms: rl.startMs,
            end_ms: rl.endMs > rl.startMs ? rl.endMs : null,
            ...(words.length > 0 ? { words } : {}),
        };
    });

    return {
        lines: markInstrumentalGaps(splitBackgroundVocals(lines)),
        durationMs,
        syllableSynced,
    };
}

/* ------------------------- Cross-Format Serialization --------------------- */

function serializeWordRuns(words: readonly LyricWord[] | undefined, fallbackText: string): string {
    if (!words || words.length === 0) return fallbackText;
    return words
        .map((w, idx) => {
            const chunk = `${formatTimestamp(w.start_ms, 'elrc')}${w.text}`;
            return idx === words.length - 1 ? `${chunk}${formatTimestamp(w.end_ms, 'elrc')}` : `${chunk} `;
        })
        .join('');
}

/**
 * Serializes normalized {@link LyricLine} data into plain text, standard LRC,
 * enhanced A2 eLRC, and optional multi-person variants.
 */
export function buildLyricsFormats(
    lines: readonly LyricLine[],
    options: {
        syncType: LyricsSyncType;
        ttml?: string | null;
        plainOverride?: string | null;
        lrcOverride?: string | null;
        elrcOverride?: string | null;
    }
): LyricsFormats {
    const sungLines = lines.filter((line) => !line.is_instrumental && line.text.trim().length > 0);
    const synced = options.syncType !== 'unsynced';
    const wordSynced = options.syncType === 'word' || options.syncType === 'syllable';
    const hasAgents = sungLines.some((line) => Boolean(line.singer));

    const plain =
        options.plainOverride?.trim() ||
        (sungLines.length > 0
            ? sungLines
                  .map((line) => (line.background ? `${line.text}\n${line.background.text}` : line.text))
                  .join('\n')
            : null);

    let lrc = options.lrcOverride?.trim() || null;
    if (!lrc && synced && lines.length > 0) {
        lrc = lines
            .map((line) => {
                if (line.start_ms === null) return '';
                if (line.is_instrumental) return formatTimestamp(line.start_ms, 'lrc');
                const lead = `${formatTimestamp(line.start_ms, 'lrc')}${line.text}`;
                if (line.background?.start_ms !== null && line.background?.start_ms !== undefined) {
                    return `${lead}\n${formatTimestamp(line.background.start_ms, 'lrc')}${line.background.text}`;
                }
                return lead;
            })
            .filter(Boolean)
            .join('\n');
    }

    let elrc = options.elrcOverride?.trim() || null;
    if (!elrc && wordSynced && lines.length > 0) {
        const serialized = lines
            .map((line) => {
                if (line.start_ms === null) return '';
                if (line.is_instrumental) return formatTimestamp(line.start_ms, 'lrc');

                const lead = `${formatTimestamp(line.start_ms, 'lrc')}${serializeWordRuns(line.words, line.text)}`;
                if (line.background?.words && line.background.words.length > 0) {
                    return `${lead}\n[bg: ${serializeWordRuns(line.background.words, line.background.text)}]`;
                }
                return lead;
            })
            .filter(Boolean)
            .join('\n');

        elrc = serialized || null;
    }

    let lrcMultiPerson: string | null = null;
    if (synced && hasAgents) {
        lrcMultiPerson = lines
            .map((line) => {
                if (line.start_ms === null || line.is_instrumental) return '';
                const prefix = line.singer ? `${line.singer}: ` : '';
                return `${formatTimestamp(line.start_ms, 'lrc')}${prefix}${line.text}`;
            })
            .filter(Boolean)
            .join('\n');
    }

    let elrcMultiPerson: string | null = null;
    if (wordSynced && hasAgents) {
        elrcMultiPerson = lines
            .map((line) => {
                if (line.start_ms === null || line.is_instrumental) return '';
                const prefix = line.singer ? `${line.singer}: ` : '';
                return `${formatTimestamp(line.start_ms, 'lrc')}${prefix}${serializeWordRuns(line.words, line.text)}`;
            })
            .filter(Boolean)
            .join('\n');
    }

    return {
        plain,
        lrc,
        elrc,
        ...(lrcMultiPerson ? { lrc_multi_person: lrcMultiPerson } : {}),
        ...(elrcMultiPerson ? { elrc_multi_person: elrcMultiPerson } : {}),
        ...(options.ttml ? { ttml: options.ttml } : {}),
    };
}

/* ----------------------------- Payload Builder ---------------------------- */

/**
 * Constructs a complete unified {@link Lyrics} object with consistent flags,
 * RTL detection, and cross-serialized format strings.
 */
export function buildUnifiedLyrics(params: {
    source: LyricsProviderId;
    syncType: LyricsSyncType;
    lines: LyricLine[];
    instrumental?: boolean;
    ttml?: string | null;
    plainOverride?: string | null;
    lrcOverride?: string | null;
    elrcOverride?: string | null;
    metadata?: Partial<LyricsMetadata>;
}): Lyrics {
    const syncType = params.syncType;
    const formats = buildLyricsFormats(params.lines, {
        syncType,
        ttml: params.ttml,
        plainOverride: params.plainOverride,
        lrcOverride: params.lrcOverride,
        elrcOverride: params.elrcOverride,
    });

    const sampleText = formats.plain ?? params.lines.map((l) => l.text).join('\n');

    return {
        source: params.source,
        sync_type: syncType,
        synced: syncType !== 'unsynced',
        word_synced: syncType === 'word' || syncType === 'syllable',
        syllable_synced: syncType === 'syllable',
        instrumental: params.instrumental ?? false,
        formats,
        lines: params.lines,
        metadata: {
            provider_id: params.metadata?.provider_id ?? null,
            upstream_source: params.metadata?.upstream_source ?? null,
            track_name: params.metadata?.track_name ?? null,
            artist_name: params.metadata?.artist_name ?? null,
            album_name: params.metadata?.album_name ?? null,
            duration_ms: params.metadata?.duration_ms ?? null,
            language: params.metadata?.language ?? null,
            is_rtl: params.metadata?.is_rtl ?? detectRtl(sampleText),
            songwriters: params.metadata?.songwriters ?? [],
            agents: params.metadata?.agents ?? [],
            sections: params.metadata?.sections ?? [],
            translations: params.metadata?.translations ?? [],
            has_transliteration:
                params.metadata?.has_transliteration ?? params.lines.some((l) => Boolean(l.transliteration)),
            copyright: params.metadata?.copyright ?? null,
        },
    };
}
