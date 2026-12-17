import type {
    LyricsDocument,
    LyricsLine,
    LyricsSpan,
    LyricsSyncLevel,
    LyricsTiming,
} from '../../types/core/lyrics.model';
import { lyricsInlineSyncLevelEnum } from '../../validators/lyrics.validators';
import { getLyricsSpanLayers, orderedLyricsLevels } from './timing.utils';

const INLINE_PREFERENCE = [...lyricsInlineSyncLevelEnum.options].reverse();
const XML_ESCAPE: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\r': '&#13;' };
// eslint-disable-next-line no-control-regex -- XML 1.0 permits tab, LF, and CR.
const ILLEGAL_XML_CHAR = /[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;

const escapeXml = (text: string): string =>
    text.replace(/[&<>"\r]/gu, (char) => XML_ESCAPE[char]).replace(ILLEGAL_XML_CHAR, '\uFFFD');

function offsetTime(ms: number): string {
    // Very small fractional milliseconds use exponential notation in JavaScript and decimal notation in TTML.
    const [mantissa, exponent] = String(ms).split('e-');
    return (exponent ? '0.' + '0'.repeat(Number(exponent) - 1) + mantissa.replace('.', '') : mantissa) + 'ms';
}

function timingAttributes(timing?: LyricsTiming, base = 0): string {
    if (!timing) return '';
    const begin = timing.start_ms === undefined ? '' : ' begin="' + offsetTime(timing.start_ms - base) + '"';
    const end = timing.end_ms === undefined ? '' : ' end="' + offsetTime(timing.end_ms - base) + '"';
    return begin + end;
}

function layerFits(spans: readonly LyricsSpan[], lineTiming?: LyricsTiming): boolean {
    const start = lineTiming?.start_ms ?? 0;
    const end = lineTiming?.end_ms ?? Infinity;
    let offset = 0;
    for (const span of spans) {
        const { start_ms: spanStart, end_ms: spanEnd } = span.timing;
        if (
            span.from < offset ||
            (spanStart !== undefined && (spanStart < start || spanStart > end)) ||
            (spanEnd !== undefined && (spanEnd < start || spanEnd > end))
        )
            return false;
        offset = span.to;
    }
    return true;
}

function pickLayer(line: LyricsLine, requested?: LyricsSyncLevel) {
    if (!line.spans?.length || requested === 'plain' || requested === 'line') return undefined;
    const layers = getLyricsSpanLayers(line.spans);
    for (const level of INLINE_PREFERENCE) {
        if (requested && level !== requested) continue;
        const spans = layers.get(level);
        if (spans && layerFits(spans, line.timing)) return spans;
    }
    return undefined;
}

function renderSpans(text: string, spans: readonly LyricsSpan[], base: number): string {
    let content = '';
    let offset = 0;
    for (const span of spans) {
        content += escapeXml(text.slice(offset, span.from));
        content +=
            '<span' + timingAttributes(span.timing, base) + '>' + escapeXml(text.slice(span.from, span.to)) + '</span>';
        offset = span.to;
    }
    return content + escapeXml(text.slice(offset));
}

/** Plans a TTML2 media-time document with a representable span layer per line. */
export function prepareTtml(document: LyricsDocument, requested?: LyricsSyncLevel) {
    const levels = new Set<LyricsSyncLevel>();
    const rows = document.lines.map((line) => {
        const timing = requested === 'plain' ? undefined : line.timing;
        const spans = pickLayer(line, requested);
        if (timing) levels.add('line');
        if (spans) levels.add(spans[0].level);
        return { line, timing, spans };
    });
    const outputLevels = orderedLyricsLevels(levels);
    if (requested && !outputLevels.includes(requested)) return null;

    return {
        levels: outputLevels,
        render: () => {
            const { language, direction, agents: sourceAgents = [] } = document.annotations ?? {};
            const agents = [...new Map(sourceAgents.map((agent) => [agent.id, agent])).values()];
            const lang = language && /^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/i.test(language) ? language : '';
            const agentIds = new Map(agents.map(({ id }, index) => [id, 'agent' + (index + 1)]));
            const head = agents.length
                ? '<head><metadata>' +
                  agents
                      .map(
                          ({ id, name, type = 'other' }) =>
                              '<ttm:agent xml:id="' +
                              agentIds.get(id) +
                              '" type="' +
                              type +
                              '">' +
                              (name ? '<ttm:name type="full">' + escapeXml(name) + '</ttm:name>' : '') +
                              '</ttm:agent>'
                      )
                      .join('') +
                  '</metadata></head>'
                : '';
            const body = rows
                .map(({ line, timing, spans }) => {
                    const ids = [...new Set(line.agent_ids?.flatMap((id) => agentIds.get(id) ?? []) ?? [])];
                    const agent = ids.length ? ' ttm:agent="' + ids.join(' ') + '"' : '';
                    const role =
                        line.role === 'instrumental'
                            ? 'music'
                            : line.role === 'background'
                              ? 'lyrics x-sargam-background'
                              : 'lyrics';
                    const text = spans ? renderSpans(line.text, spans, timing?.start_ms ?? 0) : escapeXml(line.text);
                    const style = direction === 'rtl' ? ' tts:direction="rtl" tts:unicodeBidi="embed"' : '';
                    return (
                        '<p' + timingAttributes(timing) + agent + style + ' ttm:role="' + role + '">' + text + '</p>'
                    );
                })
                .join('');
            const bidi = direction === 'rtl' ? ' xmlns:tts="http://www.w3.org/ns/ttml#styling"' : '';

            return (
                '<?xml version="1.0" encoding="UTF-8"?>\n' +
                '<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata"' +
                bidi +
                ' xml:space="preserve" xml:lang="' +
                lang +
                '">' +
                head +
                '<body><div>' +
                body +
                '</div></body></tt>'
            );
        },
    };
}
