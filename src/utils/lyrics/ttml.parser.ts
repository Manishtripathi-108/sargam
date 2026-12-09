import type {
    LyricBackgroundLine,
    LyricLine,
    LyricsAgent,
    LyricsMetadata,
    LyricsProviderId,
    LyricsSection,
    LyricsSyncLevel,
    LyricsTranslationTrack,
    NormalizedLyricsDocument,
} from '../../types/core/lyrics.model';
import { decodeTextEntities } from '../common.utils';
import {
    detectRtl,
    markInstrumentalGaps,
    mergeSyllablePiecesToWords,
    parseTtmlTimeMs,
    splitBackgroundVocals,
    type TimedSyllablePiece,
} from './text';

/* --------------------------------- Types ---------------------------------- */

type XmlTextNode = { kind: 'text'; value: string };
type XmlElementNode = {
    kind: 'element';
    tag: string;
    attrs: Record<string, string>;
    children: XmlNode[];
};
type XmlNode = XmlTextNode | XmlElementNode;

/** Timed lines and document metadata extracted from an Apple-style TTML document. */
export interface ParsedTtmlResult {
    lines: LyricLine[];
    sync_level: LyricsSyncLevel;
    language?: string;
    duration_ms?: number;
    songwriters: string[];
    agents: LyricsAgent[];
    sections: LyricsSection[];
    translations: LyricsTranslationTrack[];
}

/* ------------------------------- XML Helpers ------------------------------ */

function parseXmlAttributes(rawAttrs: string): Record<string, string> {
    const attrs: Record<string, string> = {};
    const attrRegex = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let match: RegExpExecArray | null;
    while ((match = attrRegex.exec(rawAttrs)) !== null) {
        attrs[match[1]] = decodeTextEntities(match[2] ?? match[3] ?? '');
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
 * Lightweight strict XML DOM builder for Apple Music TTML payloads.
 * Returns `null` when XML is empty or contains mismatched tags.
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
            stack[stack.length - 1].children.push({ kind: 'text', value: decodeTextEntities(textBody) });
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
            const text = collectText(child).trim();
            if (text) extras.translations.push(text);
            continue;
        }
        if (role === 'x-roman') {
            const text = collectText(child).trim();
            if (text) extras.transliterations.push(text);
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

/* ------------------------------- TTML Parser ------------------------------ */

/**
 * Extracts timed lines and metadata from the supported Apple Music TTML subset.
 * @returns Parsed lyrics, or `null` if no TTML root or usable lyric lines are found.
 *
 * @example
 * parseTtml('<tt><body><p begin="1s" end="2s">Hello</p></body></tt>')?.lines[0].text; // 'Hello'
 */
export function parseTtml(ttmlXml: string): ParsedTtmlResult | null {
    const root = parseXmlTree(ttmlXml);
    if (!root) return null;

    const rootLocal = root.tag.includes(':') ? root.tag.split(':')[1] : root.tag;
    if (rootLocal !== 'tt') return null;

    const language = getAttrBySuffix(root.attrs, 'lang') || undefined;
    const timingAttr = (getAttrBySuffix(root.attrs, 'timing') ?? '').toLowerCase();

    const bodyEl = findElements(root, 'body')[0];
    const parsedDur = bodyEl ? parseTtmlTimeMs(bodyEl.attrs.dur) : null;
    const duration_ms = parsedDur !== null && parsedDur > 0 ? parsedDur : undefined;

    const agents: LyricsAgent[] = findElements(root, 'agent')
        .map((agentEl) => {
            const id = getAttrBySuffix(agentEl.attrs, 'id') ?? '';
            const nameEl = findElements(agentEl, 'name')[0];
            const name = nameEl ? collectText(nameEl).trim() || undefined : undefined;
            return { id, type: agentEl.attrs.type ?? 'person', ...(name ? { name } : {}) };
        })
        .filter((agent) => Boolean(agent.id));

    const songwriters = findElements(root, 'songwriter')
        .map((el) => collectText(el).trim())
        .filter(Boolean);

    const translationMap = new Map<string, string>();
    const translations: LyricsTranslationTrack[] = [];
    for (const trEl of findElements(root, 'translation')) {
        const lang = getAttrBySuffix(trEl.attrs, 'lang') ?? language ?? 'unknown';
        const trLines: LyricsTranslationTrack['lines'] = [];
        findElements(trEl, 'text').forEach((txtEl, idx) => {
            const text = collectText(txtEl).trim();
            const key = txtEl.attrs.for || undefined;
            if (!text) return;
            trLines.push({ ...(key ? { key } : {}), line_index: idx, text });
            if (key && !translationMap.has(key)) {
                translationMap.set(key, text);
            }
        });
        if (trLines.length > 0) {
            translations.push({
                language: lang,
                ...(trEl.attrs.type ? { type: trEl.attrs.type } : {}),
                lines: trLines,
            });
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

    const parseParagraph = (pEl: XmlElementNode, sectionName?: string) => {
        const leadPieces: TimedSyllablePiece[] = [];
        const backingPieces: TimedSyllablePiece[] = [];
        const extras = { translations: [] as string[], transliterations: [] as string[] };

        collectParagraphPieces(pEl, leadPieces, backingPieces, extras);

        const words = mergeSyllablePiecesToWords(leadPieces);
        const backingWords = mergeSyllablePiecesToWords(backingPieces);
        const lineKey = getAttrBySuffix(pEl.attrs, 'key');
        const singer = getAttrBySuffix(pEl.attrs, 'agent');

        const translation =
            (lineKey ? translationMap.get(lineKey) : undefined) ?? (extras.translations.join(' ') || undefined);
        const transliteration =
            (lineKey ? translitMap.get(lineKey) : undefined) ?? (extras.transliterations.join(' ') || undefined);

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
                ...(pEnd !== null && pEnd > pBegin ? { end_ms: pEnd } : {}),
                ...(singer ? { singer } : {}),
                ...(sectionName ? { section: sectionName } : {}),
                ...(translation ? { translation } : {}),
                ...(transliteration ? { transliteration } : {}),
            });
            return;
        }

        anyWordSync = true;
        if (words.some((w) => (w.syllables?.length ?? 0) > 1)) {
            anySyllableSplit = true;
        }

        const startMs = pBegin !== null && pBegin < words[0].start_ms ? pBegin : words[0].start_ms;
        const lastWordEnd = words[words.length - 1].end_ms;
        const background: LyricBackgroundLine | undefined =
            backingWords.length > 0
                ? {
                      text: backingWords.map((w) => w.text).join(' '),
                      start_ms: backingWords[0].start_ms,
                      end_ms: backingWords[backingWords.length - 1].end_ms,
                      words: backingWords,
                  }
                : undefined;

        lines.push({
            text: words.map((w) => w.text).join(' '),
            start_ms: startMs,
            end_ms: pEnd !== null && pEnd > lastWordEnd ? pEnd : lastWordEnd,
            ...(singer ? { singer } : {}),
            ...(sectionName ? { section: sectionName } : {}),
            words,
            ...(background ? { background } : {}),
            ...(translation ? { translation } : {}),
            ...(transliteration ? { transliteration } : {}),
        });
    };

    const divs = bodyEl ? findElements(bodyEl, 'div') : findElements(root, 'div');
    if (divs.length > 0) {
        for (const divEl of divs) {
            const sectionName = getAttrBySuffix(divEl.attrs, 'songPart') || undefined;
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
            parseParagraph(pEl);
        }
    }

    if (lines.length === 0) return null;

    lines.sort((a, b) => (a.start_ms ?? 0) - (b.start_ms ?? 0));
    const sync_level: LyricsSyncLevel =
        anySyllableSplit || (anyWordSync && timingAttr === 'word') ? 'syllable' : anyWordSync ? 'word' : 'line';

    return {
        lines: markInstrumentalGaps(lines),
        sync_level,
        ...(language ? { language } : {}),
        ...(duration_ms ? { duration_ms } : {}),
        songwriters,
        agents,
        sections,
        translations,
    };
}

/* ----------------------------- TTML Normalization ------------------------- */

/**
 * Stores the native TTML XML alongside parsed timings and metadata for API serialization.
 * @param params - Provider, raw XML, optional upstream source, and supplementary metadata.
 * @returns A normalized document, or `null` if the parser found no usable TTML lyrics.
 *
 * @example
 * normalizeTtmlResponse({ provider: 'applemusic', ttml: '<tt><body><p begin="1s">Hello</p></body></tt>' });
 */
export function normalizeTtmlResponse(params: {
    provider: LyricsProviderId;
    ttml: string;
    upstreamSource?: string;
    metadata?: Partial<Omit<LyricsMetadata, 'provider' | 'instrumental'>>;
}): NormalizedLyricsDocument | null {
    const parsed = parseTtml(params.ttml);
    if (!parsed || parsed.lines.length === 0) return null;

    const lines = splitBackgroundVocals(parsed.lines);
    const sampleText = lines.map((line) => line.text).join('\n');
    const isRtl = detectRtl(sampleText);

    const songwriters = parsed.songwriters.length > 0 ? parsed.songwriters : (params.metadata?.songwriters ?? []);
    const agents = parsed.agents.length > 0 ? parsed.agents : (params.metadata?.agents ?? []);
    const sections = parsed.sections.length > 0 ? parsed.sections : (params.metadata?.sections ?? []);
    const translations = parsed.translations.length > 0 ? parsed.translations : (params.metadata?.translations ?? []);

    return {
        provider: params.provider,
        sync_level: parsed.sync_level,
        instrumental: false,
        lines,
        ttml_xml: params.ttml.trim(),
        metadata: {
            provider: params.provider,
            ...(params.upstreamSource && params.upstreamSource.toLowerCase() !== params.provider
                ? { upstream_source: params.upstreamSource }
                : {}),
            ...(params.metadata?.provider_id ? { provider_id: params.metadata.provider_id } : {}),
            ...(params.metadata?.title ? { title: params.metadata.title } : {}),
            ...(params.metadata?.artist ? { artist: params.metadata.artist } : {}),
            ...(params.metadata?.album ? { album: params.metadata.album } : {}),
            ...((parsed.duration_ms ?? params.metadata?.duration_ms)
                ? { duration_ms: parsed.duration_ms ?? params.metadata?.duration_ms }
                : {}),
            ...(params.metadata?.isrc ? { isrc: params.metadata.isrc } : {}),
            ...((parsed.language ?? params.metadata?.language)
                ? { language: parsed.language ?? params.metadata?.language }
                : {}),
            ...(isRtl ? { is_rtl: true } : {}),
            instrumental: false,
            ...(songwriters.length > 0 ? { songwriters } : {}),
            ...(params.metadata?.copyright ? { copyright: params.metadata.copyright } : {}),
            ...(params.metadata?.licence ? { licence: params.metadata.licence } : {}),
            ...(agents.length > 0 ? { agents } : {}),
            ...(sections.length > 0 ? { sections } : {}),
            ...(translations.length > 0 ? { translations } : {}),
        },
    };
}
