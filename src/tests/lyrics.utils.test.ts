import {
    buildLyricsFormats,
    buildUnifiedLyrics,
    decodeEntities,
    detectRtl,
    parseEnhancedLrc,
    parseLrc,
    parseLrcLibFile,
    parseLrcTimestampMs,
    parsePlainLyrics,
    parseTtml,
    parseTtmlTimeMs,
    simplifyTrackName,
    splitBackgroundVocals,
} from '../utils/lyrics.utils';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

const wrapTtml = (body: string, extraHead = '', attrs = 'itunes:timing="Word" xml:lang="en"'): string =>
    `<tt xmlns="http://www.w3.org/ns/ttml" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" ${attrs}>` +
    `<head><metadata>${extraHead}</metadata></head>` +
    `<body><div>${body}</div></body></tt>`;

describe('lyrics.utils - entities & timestamps', () => {
    it('decodes HTML/XML entities once without double-decoding &amp;', () => {
        assert.equal(decodeEntities('don&#x27;t &amp;#x27; &quot;stop&quot;&nbsp;now'), `don't &#x27; "stop" now`);
    });

    it('parses LRC timestamps in mm:ss, mm:ss.xx, and mm:ss.xxx', () => {
        assert.equal(parseLrcTimestampMs('00:12.34'), 12_340);
        assert.equal(parseLrcTimestampMs('01:02'), 62_000);
        assert.equal(parseLrcTimestampMs('01:02.345'), 62_345);
        assert.equal(parseLrcTimestampMs('invalid'), null);
    });

    it('parses TTML clock values across all supported units', () => {
        assert.equal(parseTtmlTimeMs('27.395'), 27_395);
        assert.equal(parseTtmlTimeMs('1:05.20'), 65_200);
        assert.equal(parseTtmlTimeMs('1:02:03.4'), 3_723_400);
        assert.equal(parseTtmlTimeMs('900ms'), 900);
        assert.equal(parseTtmlTimeMs('12s'), 12_000);
        assert.equal(parseTtmlTimeMs(''), null);
        assert.equal(parseTtmlTimeMs(null), null);
    });

    it('detects right-to-left scripts accurately', () => {
        assert.equal(detectRtl('أديني جيت'), true);
        assert.equal(detectRtl('Blinding Lights'), false);
    });

    it('simplifies noisy track suffixes while keeping clean titles intact', () => {
        assert.equal(simplifyTrackName('Blinding Lights (Remastered 2020) - Radio Edit'), 'Blinding Lights');
        assert.equal(simplifyTrackName('Kesariya (From "Brahmastra")'), 'Kesariya');
    });
});

describe('lyrics.utils - LRC & Enhanced LRC', () => {
    it('parses standard LRC, metadata tags, multiple timestamps, and instrumental gaps', () => {
        const raw = [
            '[ti:Sample Song]',
            '[ar:Sample Artist]',
            '[al:Sample Album]',
            '[00:30.00]First sung line',
            '[00:32.00][01:00.00]Chorus line',
            '[00:34.00]',
            '[00:42.00]After break',
        ].join('\n');

        const parsed = parseLrc(raw);
        assert.equal(parsed.hasWordSync, false);
        assert.equal(parsed.tags.title, 'Sample Song');
        assert.equal(parsed.tags.artist, 'Sample Artist');
        assert.equal(parsed.tags.album, 'Sample Album');
        assert.equal(parsed.lines[0].is_instrumental, true);
        assert.equal(parsed.lines[0].start_ms, 0);

        const sung = parsed.lines.filter((l) => !l.is_instrumental);
        assert.deepEqual(
            sung.map((l) => [l.start_ms, l.text]),
            [
                [30_000, 'First sung line'],
                [32_000, 'Chorus line'],
                [42_000, 'After break'],
                [60_000, 'Chorus line'],
            ]
        );
        assert.equal(parsed.lines.filter((l) => l.is_instrumental).length, 2);
    });

    it('parses A2 enhanced LRC words, trailing terminators, and [bg:] vocals', () => {
        const raw = [
            '[00:27.39]<00:27.39>I <00:27.54>been <00:27.74>tryna<00:28.10>',
            '[bg: <00:28.20>(ooh)<00:28.80>]',
            '[00:30.00]<00:30.00>don&#x27;t <00:30.40>stop',
        ].join('\n');

        const enhanced = parseEnhancedLrc(raw);
        assert.ok(enhanced);
        assert.equal(enhanced.hasWordSync, true);

        const sung = enhanced.lines.filter((l) => !l.is_instrumental);
        assert.equal(sung.length, 2);
        assert.equal(sung[0].text, 'I been tryna');
        assert.equal(sung[0].words?.length, 3);
        assert.equal(sung[0].words?.[2].end_ms, 28_100);
        assert.equal(sung[0].background?.text, '(ooh)');
        assert.equal(sung[0].background?.words?.[0].start_ms, 28_200);
        assert.equal(sung[1].text, "don't stop");
        assert.ok((sung[1].words?.[1].end_ms ?? 0) > 30_400);
    });

    it('returns null from parseEnhancedLrc when no word stamps exist', () => {
        assert.equal(parseEnhancedLrc('[00:01.00]plain synced line'), null);
    });
});

describe('lyrics.utils - TTML XML parser', () => {
    it('merges adjacent syllable spans into words while keeping sub-word syllables', () => {
        const xml = wrapTtml(
            '<p begin="27.395" end="28.960" itunes:key="L1" ttm:agent="v1">' +
                '<span begin="27.395" end="27.549">I </span>' +
                '<span begin="27.549" end="27.740">been </span>' +
                '<span begin="27.740" end="28.000">e</span>' +
                '<span begin="28.000" end="28.300">nough</span>' +
                '</p>',
            '<ttm:agent type="person" xml:id="v1"><ttm:name type="full">Vocal 1</ttm:name></ttm:agent>' +
                '<iTunesMetadata><songwriters><songwriter>Abel Tesfaye</songwriter></songwriters></iTunesMetadata>'
        );

        const parsed = parseTtml(xml);
        assert.ok(parsed);
        assert.equal(parsed.syncType, 'syllable');
        assert.deepEqual(parsed.songwriters, ['Abel Tesfaye']);
        assert.equal(parsed.agents[0]?.name, 'Vocal 1');

        const sung = parsed.lines.filter((l) => !l.is_instrumental);
        assert.equal(sung.length, 1);
        assert.equal(sung[0].text, 'I been enough');
        assert.deepEqual(
            sung[0].words?.map((w) => w.text),
            ['I', 'been', 'enough']
        );
        assert.equal(sung[0].words?.[2].start_ms, 27_740);
        assert.equal(sung[0].words?.[2].end_ms, 28_300);
        assert.equal(sung[0].words?.[2].syllables?.length, 2);
    });

    it('separates x-bg backing spans, translations, transliterations, and lrc: namespace', () => {
        const xml =
            '<tt xmlns="http://www.w3.org/ns/ttml" xmlns:lrc="http://lrc.red/lyric-ttml-internal" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" lrc:timing="Word" xml:lang="ja">' +
            '<head><metadata>' +
            '<sourceMetadata xmlns="http://lrc.red/lyric-ttml-internal">' +
            '<translations><translation type="subtitle" xml:lang="en-US"><text for="L1">Hey</text></translation></translations>' +
            '<transliterations><transliteration xml:lang="ja-Latn"><text for="L1">Hei</text></transliteration></transliterations>' +
            '</sourceMetadata>' +
            '</metadata></head>' +
            '<body dur="0:20.000"><div begin="1.0" end="5.0" lrc:songPart="Chorus">' +
            '<p begin="1.0" end="3.0" lrc:key="L1" ttm:agent="v1">' +
            '<span begin="1.0" end="1.5">Hey </span>' +
            '<span ttm:role="x-bg" begin="1.6" end="2.1"><span begin="1.6" end="2.1">(ooh)</span></span>' +
            '<span ttm:role="x-translation" begin="1.0" end="1.5">Ignored duplicate</span>' +
            '</p></div></body></tt>';

        const parsed = parseTtml(xml);
        assert.ok(parsed);
        assert.equal(parsed.language, 'ja');
        assert.equal(parsed.durationMs, 20_000);
        assert.equal(parsed.sections[0]?.name, 'Chorus');
        assert.equal(parsed.hasTransliteration, true);
        assert.equal(parsed.translations[0]?.language, 'en-US');

        const line = parsed.lines[0];
        assert.equal(line.text, 'Hey');
        assert.equal(line.section, 'Chorus');
        assert.equal(line.singer, 'v1');
        assert.equal(line.background?.text, '(ooh)');
        assert.equal(line.translation, 'Hey');
        assert.equal(line.transliteration, 'Hei');
    });

    it('handles line-synced TTML and rejects malformed XML safely', () => {
        const lineSynced = parseTtml(wrapTtml('<p begin="5.0" end="9.0">Line only</p>'));
        assert.ok(lineSynced);
        const sung = lineSynced.lines.filter((l) => !l.is_instrumental);
        assert.equal(sung[0].text, 'Line only');
        assert.equal(sung[0].end_ms, 9_000);
        assert.equal(sung[0].words, undefined);

        assert.equal(parseTtml('<tt><body><p begin="1.0">unclosed'), null);
        assert.equal(parseTtml(''), null);
    });
});

describe('lyrics.utils - LRCLIB lyricsfile, background split, formats & plain', () => {
    it('parses LRCLIB v1 YAML lyricsfile with syllable gluing', () => {
        const yaml = [
            'version: "1.0"',
            'metadata:',
            '  title: Blinding Lights',
            '  duration_ms: 200040',
            'lines:',
            '- text: "long enough "',
            '  start_ms: 31498',
            '  end_ms: 32529',
            '  words:',
            '  - text: "long "',
            '    start_ms: 31498',
            '    end_ms: 31839',
            '  - text: e',
            '    start_ms: 31839',
            '    end_ms: 31996',
            '  - text: "nough "',
            '    start_ms: 31996',
            '    end_ms: 32529',
        ].join('\n');

        const parsed = parseLrcLibFile(yaml);
        assert.ok(parsed);
        assert.equal(parsed.durationMs, 200_040);
        assert.equal(parsed.syllableSynced, true);
        const sung = parsed.lines.filter((l) => !l.is_instrumental);
        assert.equal(sung[0].words?.length, 2);
        assert.equal(sung[0].words?.[1].text, 'enough');
        assert.equal(sung[0].words?.[1].syllables?.length, 2);
    });

    it('splits trailing parenthetical vocals safely without splitting mid-word or full-line parens', () => {
        const res = splitBackgroundVocals([
            {
                text: 'Hey (ooh)',
                start_ms: 0,
                end_ms: 400,
                words: [
                    { text: 'Hey', start_ms: 0, end_ms: 100 },
                    { text: '(ooh)', start_ms: 200, end_ms: 400 },
                ],
            },
            { text: '(all backing)', start_ms: 500, end_ms: 800 },
            {
                text: 'wait(ing)',
                start_ms: 900,
                end_ms: 1200,
                words: [{ text: 'wait(ing)', start_ms: 900, end_ms: 1200 }],
            },
        ]);

        assert.equal(res[0].text, 'Hey');
        assert.equal(res[0].background?.text, '(ooh)');
        assert.equal(res[0].background?.start_ms, 200);
        assert.equal(res[1].background, undefined);
        assert.equal(res[2].background, undefined);
    });

    it('serializes unified plain, lrc, elrc, and multi-person strings consistently', () => {
        const unified = buildUnifiedLyrics({
            source: 'betterlyrics',
            syncType: 'syllable',
            ttml: '<tt/>',
            lines: [
                {
                    text: 'Hello world',
                    start_ms: 1_000,
                    end_ms: 2_500,
                    singer: 'v1',
                    words: [
                        { text: 'Hello', start_ms: 1_000, end_ms: 1_500 },
                        { text: 'world', start_ms: 1_600, end_ms: 2_500 },
                    ],
                },
            ],
        });

        assert.equal(unified.synced, true);
        assert.equal(unified.word_synced, true);
        assert.equal(unified.syllable_synced, true);
        assert.equal(unified.formats.plain, 'Hello world');
        assert.equal(unified.formats.lrc, '[00:01.00]Hello world');
        assert.equal(unified.formats.elrc, '[00:01.00]<00:01.000>Hello <00:01.600>world<00:02.500>');
        assert.equal(unified.formats.lrc_multi_person, '[00:01.00]v1: Hello world');
        assert.equal(unified.formats.elrc_multi_person, '[00:01.00]v1: <00:01.000>Hello <00:01.600>world<00:02.500>');
        assert.equal(unified.formats.ttml, '<tt/>');

        const plainLines = parsePlainLyrics('<p>First line<br/>Second line</p>');
        const plainFormats = buildLyricsFormats(plainLines, { syncType: 'unsynced' });
        assert.equal(plainFormats.plain, 'First line\nSecond line');
        assert.equal(plainFormats.lrc, null);
        assert.equal(plainFormats.elrc, null);
    });
});
